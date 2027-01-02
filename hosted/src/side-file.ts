/**
 * WHEN A STORE'S WRITE-AHEAD FILE IS CLEARED OF ERASED WORDS (`clear-file.ts` has the how). Owed after an erase
 * (`owe`), kept in the accounts database so that a restart forgets none, done on a timer of its own.
 *
 * TWO LOOKS THAT FIND ONE ROUND. Litestream may be copying the round before, and a copy cut into there is malformed
 * (it takes another by itself), so nothing is written over in a round's first seconds: a look only notes the round, and
 * the next one, 25 s later, writes if it is still the same. With somebody saving all the time Litestream begins a round
 * about every 58 s, so 25 s apart two looks in a row always fall into one. (A minute apart they never did.) The
 * round the words were written in is waited out first: all of it is in use.
 *
 * A look runs in the store's own queue and opens no store: a closed one is held shut for that moment. A process it may need
 * is started before that (`needsHelper`), so a slow start keeps nobody waiting.
 */
import { existsSync } from "node:fs";

import type { Accounts } from "./accounts.js";
import { BOUNDS, emptyBeside, isLarge, nothingOlder, roundOf, startHelper } from "./clear-file.js";
import type { Bounds, Helper } from "./clear-file.js";

export const LOOK_APART_MS = 25 * 1000;
/** Up to this much later, so that looks and rounds don't keep step. */
const LOOK_LATER_MS = 3 * 1000;
/** So many looks in a row, about a quarter of an hour; then a pause, and again as many. */
const LOOKS = 40;
const PAUSE_MS = 10 * 60 * 1000;
/** After a try that couldn't be done, longer each time: a busy machine is over in minutes, a full disk or a file too large isn't. */
export const RESTS_MS = [1, 5, 15, 60, 6 * 60].map((minutes) => minutes * 60 * 1000);
/** Words that are still there this long after their erase are said to the operator, once a day. */
export const SAY_AFTER_MS = 24 * 60 * 60 * 1000;

/** What the operator's error counts and digest know it by (`errors.ts`): the class, never a store or a word of anybody's. */
export class ErasedWordsStay extends Error {
  override readonly name = "ErasedWordsStayError";
}

export interface SideFilesOptions {
  readonly accounts: Accounts;
  readonly databaseOf: (storeId: string) => string;
  /** Runs in the store's queue, or with it held shut (`Tenants#aside`). Null: not now. */
  readonly aside: <T>(storeId: string, fn: () => Promise<T>) => Promise<T | null>;
  readonly now: () => number;
  readonly onError: (storeId: string, err: unknown) => void;
  /** The words of every erase before this are gone from the store's files. */
  readonly onClear?: (storeId: string) => void | Promise<void>;
  /** Once for each store this process looks at, in its queue and before the look says anything. A throw: not now, asked again at the next look. */
  readonly onFirstLook?: (storeId: string, database: string) => void;
  readonly bounds?: Bounds;
  /** For tests: a start that is slow. */
  readonly startHelper?: () => Promise<Helper>;
}

interface Seen {
  readonly round: string;
  readonly at: number;
}

export class SideFiles {
  private readonly o: SideFilesOptions;
  /** What the last look found, by store. In memory: after a restart it takes one look more. */
  private readonly seen = new Map<string, Seen>();
  private readonly looks = new Map<string, number>();
  /** Whose first look was had (`onFirstLook`). */
  private readonly met = new Set<string>();
  /** Tries in a row that couldn't be done. */
  private readonly faults = new Map<string, number>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running: Promise<number> | null = null;
  private serving = false;
  private stopped = false;

  constructor(opts: SideFilesOptions) {
    this.o = opts;
  }

  /** Something was erased in this store, and its rows and pages are clear. */
  owe(storeId: string): void {
    this.note(storeId, roundOf(this.o.databaseOf(storeId)) ?? "");
  }

  /**
   * The server serves. Each store is looked at once after a start: an erase by a build from before this, or one whose
   * server stopped right after it, left nothing owed. What lies behind the round in use is cleared; no round is waited out.
   */
  start(storeIds: readonly string[]): void {
    this.serving = true;
    this.stopped = false;
    for (const id of storeIds) if (this.o.accounts.sideFile(id) === null && existsSync(this.o.databaseOf(id))) this.note(id, "");
    this.arm();
  }

  async stop(): Promise<void> {
    this.serving = false;
    this.stopped = true;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    await this.running?.catch(() => undefined);
  }

  /** The looks now due, one store after the other. How many stores are clear now. */
  run(): Promise<number> {
    return (this.running ??= this.pass().finally(() => {
      this.running = null;
      this.arm();
    }));
  }

  private note(storeId: string, round: string): void {
    this.seen.delete(storeId);
    this.looks.delete(storeId);
    this.o.accounts.sideFileOwed(storeId, round, this.next());
    this.arm();
  }

  private readonly next = (): number => this.o.now() + LOOK_APART_MS + Math.floor(Math.random() * LOOK_LATER_MS);

  private arm(): void {
    if (!this.serving || this.running !== null) return;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    const at = this.o.accounts.sideFileNext();
    if (at === null) return;
    this.timer = setTimeout(() => void this.run().catch(() => undefined), Math.min(Math.max(at - this.o.now(), 1_000), PAUSE_MS));
    this.timer.unref?.();
  }

  private async pass(): Promise<number> {
    let cleared = 0;
    for (const row of this.o.accounts.sideFilesDue()) {
      // Everybody's calls come between two stores, however many are due.
      await new Promise((r) => setImmediate(r));
      if (this.stopped) break;
      if (await this.look(row.storeId, row.round)) cleared += 1;
      else this.sayIfLong(row);
    }
    return cleared;
  }

  private async look(storeId: string, was: string): Promise<boolean> {
    let fault: unknown = null;
    let clear: boolean | null = null;
    let helper: Helper | null = null;
    try {
      if (this.needsHelper(storeId, was)) helper = await (this.o.startHelper ?? startHelper)();
      clear = await this.o.aside(storeId, () => this.inQueue(storeId, was, helper));
    } catch (err) {
      fault = err;
    } finally {
      helper?.end();
    }
    if (clear === true) {
      this.seen.delete(storeId);
      this.looks.delete(storeId);
      this.faults.delete(storeId);
      // Not if another erase was noted meanwhile.
      this.o.accounts.sideFileClear(storeId, was);
      try {
        if (this.o.accounts.sideFile(storeId) === null) await this.o.onClear?.(storeId);
      } catch (err) {
        this.o.onError(storeId, err);
      }
      return true;
    }
    if (fault !== null) {
      // Said, and then not tried for a while: nobody is kept waiting for nothing at every look.
      this.seen.delete(storeId);
      const before = this.faults.get(storeId) ?? 0;
      this.faults.set(storeId, before + 1);
      this.o.accounts.sideFileLater(storeId, this.o.now() + RESTS_MS[Math.min(before, RESTS_MS.length - 1)]!);
      this.o.onError(storeId, fault);
      return false;
    }
    const looks = (this.looks.get(storeId) ?? 0) + 1;
    this.looks.set(storeId, looks);
    this.o.accounts.sideFileLater(storeId, looks % LOOKS === 0 ? this.o.now() + PAUSE_MS : this.next());
    return false;
  }

  /** Found the same round twice, far enough apart, and not the one the words were written in? */
  private settled(storeId: string, was: string, round: string): boolean {
    const before = this.seen.get(storeId);
    return round !== was && before?.round === round && this.o.now() - before.at >= LOOK_APART_MS;
  }

  /** Asked before the queue, and again in it: by then the file can be another. */
  private needsHelper(storeId: string, was: string): boolean {
    const database = this.o.databaseOf(storeId);
    const round = existsSync(database) ? roundOf(database) : null;
    if (round === null) return false;
    if (round !== was && nothingOlder(database)) return false;
    return isLarge(database) || this.settled(storeId, was, round);
  }

  /** Is it clear? Every fault in here has the same rest, a process that was killed too. */
  private async inQueue(storeId: string, was: string, helper: Helper | null): Promise<boolean> {
    const database = this.o.databaseOf(storeId);
    // Gone, or waiting for a restore: no file of it is here.
    if (!existsSync(database)) return true;
    if (!this.met.has(storeId)) {
      try {
        this.o.onFirstLook?.(storeId, database);
      } catch {
        return false;
      }
      this.met.add(storeId);
    }
    const round = roundOf(database);
    // BY READING FIRST, before anything is touched. A Litestream that has just started reads nothing of the file, so it could be
    // emptied under it, and then it takes a whole new copy of the store: for every store, at every start.
    if (round !== null && round !== was && nothingOlder(database)) return true;
    if (helper === null && this.needsHelper(storeId, was)) return false;
    // EMPTYING COMES BEFORE OVERWRITING, always. With nobody reading it is all there is to do. And it folds the file into
    // the store's own first: on one that was folded and hasn't begun again, the large write would begin the round
    // itself, and spoil a copy Litestream is making just then.
    if (round === null || (await emptyBeside(database, helper))) return true;
    if (!this.settled(storeId, was, round)) {
      if (this.seen.get(storeId)?.round !== round) this.seen.set(storeId, { round, at: this.o.now() });
      return false;
    }
    if (helper === null) return false;
    const got = await helper.overwrite(database, round, this.o.bounds ?? BOUNDS);
    if (got.is === "clear") return true;
    if (got.is === "busy") return false;
    throw new ErasedWordsStay(got.is === "failed" ? got.code : "more than is done at once");
  }

  private sayIfLong(row: { readonly storeId: string; readonly since: number; readonly saidAt: number | null }): void {
    const now = this.o.now();
    if (now - row.since < SAY_AFTER_MS || (row.saidAt !== null && now - row.saidAt < SAY_AFTER_MS)) return;
    this.o.accounts.sideFileSaid(row.storeId, now);
    this.o.onError(row.storeId, new ErasedWordsStay("a day after an erase"));
  }
}
