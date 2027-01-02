/**
 * THE NIGHTLY RUN AND THE ACCOUNT (2027-01-01, `core/sync/nights.ts`). With
 * sync on, one of a person's computers dreams each night. So before this run
 * dreams it asks for the night, in the sync's own rounds: a round reads
 * everything first, and a computer is given a night only once it has. While
 * the night goes on, a round every few minutes keeps it; one after the dream
 * sends what it did.
 *
 * An account that can't be reached means no dream here tonight, never two;
 * after three days of it, this computer dreams by itself (`goAlone`).
 * With sync off none of this runs, and the night goes as it always did.
 */
import { askNight, goAlone, hasNight, nightElsewhere, nightLost } from "../../core/sync/night-door.js";
import { accountLog, syncsHere } from "../sync/account.js";
import { syncRound } from "../sync/round.js";
import type { Counterpart } from "../../core/counterpart.js";
import type { FetchLike } from "../sync/http-log.js";
import type { RoundReport } from "../sync/round.js";

/** One round with the account, for the store as it stands. */
export type NightRound = (c: Counterpart) => Promise<RoundReport["stopped"]>;

/** `mine`: dream. `elsewhere`: another computer has it. `no-account`: nobody could say. */
export type NightClaim = "mine" | "elsewhere" | "no-account";

const TIMES = {
  /** Between two rounds while the night is being dreamed: well inside a claim (`CLAIM_MS`). */
  KEEP_MS: 10 * 60_000,
  /** Another round is going, or something came in meanwhile. */
  AGAIN_MS: 5_000,
  /** A laptop just opened may not have its network yet. */
  OFFLINE_MS: 20_000,
  TRIES: 24,
  OFFLINE_TRIES: 3,
} as const;

/** The real one. What is due to be erased is left to the worker, the one process beside the console that may. A store that can't sync from here (signed out, or an install that doesn't) answers as one that can't reach its account. */
export function nightRound(fetch: FetchLike): NightRound {
  return async ({ store }) => {
    if (!syncsHere(store)) return "signed-out";
    return (await syncRound(store, () => accountLog(store, fetch))).stopped;
  };
}

export class NightClaimed {
  private timer: ReturnType<typeof setInterval> | null = null;
  private going: Promise<unknown> = Promise.resolve();

  private readonly open: () => Counterpart;
  private readonly round: NightRound | undefined;
  private readonly date: string | undefined;
  private readonly wait: (ms: number) => Promise<void>;

  constructor(open: () => Counterpart, round: NightRound | undefined, date: string | undefined, wait: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms))) {
    this.open = open;
    this.round = round;
    this.date = date;
    this.wait = wait;
  }

  /** Ask until the account answers. */
  async claim(): Promise<NightClaim> {
    let offline = 0;
    for (let i = 0; i < TIMES.TRIES; i++) {
      const has = this.ask();
      if (has !== null) return has;
      const stopped = this.round === undefined ? "signed-out" : await this.once();
      const now = this.ask();
      if (now !== null) return now;
      const soon = stopped === null || stopped === "busy" || stopped === "out-of-time";
      if (stopped === "signed-out" || stopped === "off" || stopped === "stands-down" || (!soon && ++offline >= TIMES.OFFLINE_TRIES)) return this.alone();
      await this.wait(soon ? TIMES.AGAIN_MS : TIMES.OFFLINE_MS);
    }
    return this.alone();
  }

  /** Nobody could say. For a few nights that means no dream; after that, this computer's own. */
  private alone(): NightClaim {
    return this.read((c) => goAlone(c.store, this.date ?? c.store.today())) === true ? "mine" : "no-account";
  }

  /** Keep it while the night goes on. */
  keep(): void {
    if (this.round === undefined || !this.syncing()) return;
    this.timer = setInterval(() => void this.settle(), TIMES.KEEP_MS);
  }

  /** What the night did so far goes out, if it is whole. Never throws. */
  async settle(): Promise<void> {
    if (this.round === undefined || !this.syncing()) return;
    this.going = this.going.then(() => this.once());
    await this.going;
  }

  /** The night went to another computer while this one slept, and its dream was taken back. */
  lost(): boolean {
    return this.read((c) => nightLost(c.store, this.date ?? c.store.today())) ?? false;
  }

  stop(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  private syncing(): boolean {
    return this.read((c) => c.store.syncRead((t) => t.on()) === true) ?? false;
  }

  private ask(): NightClaim | null {
    return this.read((c) => {
      const date = this.date ?? c.store.today();
      if (hasNight(c.store, date)) return "mine";
      if (nightElsewhere(c.store, date) !== null) return "elsewhere";
      askNight(c.store, date);
      return null;
    });
  }

  private async once(): Promise<RoundReport["stopped"]> {
    try {
      const c = this.open();
      try {
        return this.round === undefined ? "signed-out" : await this.round(c);
      } finally {
        c.close();
      }
    } catch {
      return "failed";
    }
  }

  private read<T>(from: (c: Counterpart) => T): T | null {
    try {
      const c = this.open();
      try {
        return from(c);
      } finally {
        c.close();
      }
    } catch {
      return null;
    }
  }
}
