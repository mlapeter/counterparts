/**
 * A STORE'S FILES WRITTEN ANEW AFTER AN ERASE (2027-01-02), by a process of their own. An erase clears the rows, and old
 * copies of the words stay in pages no row points at; only writing the whole file anew takes all of them (the numbers are
 * in `core/store/NOTES.md`). On the server's thread that stood still for everybody: seconds, in a large memory.
 *
 * Here only the person whose store it is waits, and only if they call just then: their queue is held while the other
 * process writes (`Tenants#aside`). The database's own file goes first, at once: 0.2 s at 30,000 memories. The index's is
 * ten times that, so it waits for a minute without a call, but no longer than an hour: its words are still their words.
 * A call gets in between the two. The record says `complete` after both (`cli/removal.ts#finishFiles`).
 *
 * What is owed is in the accounts database, so a restart forgets none, and doing one twice costs only its time.
 *
 * NO SERVER CODE OPENS A STORE'S DATABASE FILE OR ITS `-shm` EXCEPT THROUGH SQLITE, not even to read. Closing it gives up
 * the locks this process holds on it; the process that writes the file anew then takes away the `-wal` the server still
 * writes to, and saves that were answered "ok" are lost. `test/store-files-through-sqlite.test.ts` looks for it.
 */
import { existsSync } from "node:fs";

import type { FilesMark } from "../../src/core/removal-hold.js";
import { filesMark } from "../../src/core/removal-hold.js";
import type { Accounts, RewriteRow } from "./accounts.js";
import { startHelper } from "./clear-file.js";
import type { Helper } from "./clear-file.js";
import { ErasedWordsStay, RESTS_MS, SAY_AFTER_MS } from "./side-file.js";

/** Nobody has called for so long: quiet enough for the index. */
export const QUIET_MS = 60 * 1000;
/** The index no later than this after the erase, quiet or not. */
export const AT_THE_LATEST_MS = 60 * 60 * 1000;
const LOOK_AGAIN_MS = 15 * 1000;
/** Somebody was writing just then. */
const BUSY_AGAIN_MS = 5 * 1000;
/**
 * Killed then. The database's own within the 5 s that a worker beside the server waits for it: room for about 500 MB. A
 * save waits for the index only half a second (`Store#hardlyWaiting`), so that one has more.
 */
const KILLED_AFTER_MS = { store: 4_000, index: 30_000 } as const;

export interface RewritesOptions {
  readonly accounts: Accounts;
  readonly fileOf: (storeId: string, file: "store" | "index") => string;
  /** Runs in the store's queue, or with it held shut (`Tenants#aside`). Null: not now. */
  readonly aside: <T>(storeId: string, fn: () => Promise<T>) => Promise<T | null>;
  readonly quietFor: (storeId: string) => number;
  readonly now: () => number;
  readonly onError: (storeId: string, err: unknown) => void;
  /** The database's own file is new, and the old words are in its `-wal` still. */
  readonly onBeside: (storeId: string) => void;
  /** Both are new, for all that these cover; `rounds`: the one each was written in, where its `-wal` could not be emptied. True: nothing is owed, and the note is gone (`Accounts#rewriteClear`). False: more is owed since. */
  readonly onDone: (storeId: string, marks: readonly FilesMark[], rounds: Readonly<Record<"store" | "index", string | null>>) => Promise<boolean>;
  /** For tests: a start that is slow. */
  readonly startHelper?: () => Promise<Helper>;
}

interface Done {
  readonly mark: FilesMark;
  readonly round: string | null;
}

export class Rewrites {
  private readonly o: RewritesOptions;
  /** Tries in a row that couldn't be done. */
  private readonly faults = new Map<string, number>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running: Promise<number> | null = null;
  private serving = false;

  constructor(opts: RewritesOptions) {
    this.o = opts;
  }

  /** An erase of this store's waits for its files. */
  owe(storeId: string): void {
    this.o.accounts.rewriteOwed(storeId);
    this.arm();
  }

  /** Another process may have noted one. */
  wake(): void {
    this.arm();
  }

  start(): void {
    this.serving = true;
    this.arm();
  }

  async stop(): Promise<void> {
    this.serving = false;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    await this.running?.catch(() => undefined);
  }

  /** What is due now, one store after the other. How many files were written. */
  run(): Promise<number> {
    return (this.running ??= this.pass().finally(() => {
      this.running = null;
      this.arm();
    }));
  }

  private arm(): void {
    if (!this.serving || this.running !== null) return;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    const at = this.o.accounts.rewriteNext();
    if (at === null) return;
    this.timer = setTimeout(() => void this.run().catch(() => undefined), Math.min(Math.max(at - this.o.now(), 100), AT_THE_LATEST_MS));
    this.timer.unref?.();
  }

  private async pass(): Promise<number> {
    let written = 0;
    for (const row of this.o.accounts.rewritesDue()) {
      await new Promise((r) => setImmediate(r));
      if (await this.one(row)) written += 1;
      else this.sayIfLong(row);
    }
    return written;
  }

  private async one(row: RewriteRow): Promise<boolean> {
    const { storeId } = row;
    const { accounts, now } = this.o;
    const file = row.storeMark === null ? "store" : "index";
    if (row.storeMark === null || row.indexMark === null) {
      const latest = row.since + AT_THE_LATEST_MS;
      if (file === "index" && this.o.quietFor(storeId) < QUIET_MS && now() < latest) {
        accounts.rewriteLater(storeId, Math.min(now() + LOOK_AGAIN_MS, latest));
        return false;
      }
      let helper: Helper | null = null;
      let did: Done | "busy" | "gone" | null;
      try {
        // Started with nobody waiting for it.
        const its = (helper = await (this.o.startHelper ?? startHelper)());
        did = await this.o.aside(storeId, async (): Promise<Done | "busy" | "gone"> => {
          const database = this.o.fileOf(storeId, "store");
          // Waiting for a restore.
          if (!existsSync(database)) return "gone";
          // Before the writing begins: what it says then is what this covers.
          const mark = filesMark(database);
          if (!existsSync(this.o.fileOf(storeId, file))) return { mark, round: null };
          const got = await its.rewrite(this.o.fileOf(storeId, file), KILLED_AFTER_MS[file]);
          if (got.is === "failed") throw new ErasedWordsStay(got.code);
          return got.is === "busy" ? "busy" : { mark, round: got.round };
        });
      } catch (err) {
        const before = this.faults.get(storeId) ?? 0;
        this.faults.set(storeId, before + 1);
        accounts.rewriteLater(storeId, now() + RESTS_MS[Math.min(before, RESTS_MS.length - 1)]!);
        this.o.onError(storeId, err);
        return false;
      } finally {
        helper?.end();
      }
      if (did === "gone") {
        accounts.rewriteClear(storeId);
        return false;
      }
      if (did === null || did === "busy") {
        accounts.rewriteLater(storeId, now() + BUSY_AGAIN_MS);
        return false;
      }
      this.faults.delete(storeId);
      // Another erase while this waited for its turn has begun it anew: then this one is done again.
      accounts.rewriteDone(storeId, file, JSON.stringify(did));
      if (file === "store") {
        if (did.round !== null) this.o.onBeside(storeId);
        // The index's may be done already, when another erase has begun this anew meanwhile.
        if (row.indexMark === null) return true;
      }
    }
    await this.finish(storeId);
    return true;
  }

  private async finish(storeId: string): Promise<void> {
    const row = this.o.accounts.rewrite(storeId);
    if (row === null || row.storeMark === null || row.indexMark === null) return;
    const [store, index] = [JSON.parse(row.storeMark) as Done, JSON.parse(row.indexMark) as Done];
    try {
      if (!(await this.o.onDone(storeId, [store.mark, index.mark], { store: store.round, index: index.round }))) this.o.accounts.rewriteOwed(storeId);
    } catch (err) {
      this.o.accounts.rewriteLater(storeId, this.o.now() + RESTS_MS[0]!);
      this.o.onError(storeId, err);
    }
  }

  private sayIfLong(row: RewriteRow): void {
    const now = this.o.now();
    if (now - row.since < SAY_AFTER_MS || (row.saidAt !== null && now - row.saidAt < SAY_AFTER_MS)) return;
    this.o.accounts.rewriteSaid(row.storeId, now);
    this.o.onError(row.storeId, new ErasedWordsStay("a day after an erase"));
  }
}
