/**
 * THE STORED BRIEFING, REFRESHED SHORTLY AFTER A WRITE (2026-12-22). An account's wake is the bundle the last worker
 * published, and only a wake starts a worker, after that wake is composed: so a second chat the same day read the
 * briefing from before the first chat's saves. Now a write is followed by a worker of its own, off the process every
 * account shares, and the next chat finds the briefing ready. A save from /try/ (`demo.ts#moveTo`) is a write too, and
 * doesn't wait for the quiet: a new account has no briefing at all, so its first chat would know nothing of what was
 * just saved (12-23).
 *
 * This file is the WHEN; `tenants.ts` says whether a store is behind and starts its worker:
 *   - `REFRESH_QUIET_MS` after the store's last write, and never later than `REFRESH_MAX_MS` after its first;
 *   - one refresh at a time over ALL stores, so of the pool's two workers one is always left for the wakes;
 *   - in memory only. What survives a restart is the mark in the store (`core/self/behind.ts`) and a file beside it
 *     (`tenants.ts#REFRESH_MARKER`), which `Tenants#resumeRefreshes` reads at start-up.
 */

/** The quiet a store must have had: a chat saves in bursts, and one refresh at the end does for all of them. */
export const REFRESH_QUIET_MS = 60_000;
/** The longest a refresh waits while a chat keeps saving. */
export const REFRESH_MAX_MS = 10 * 60_000;

export interface RefreshQueueOptions {
  /** Refresh one store; resolves when its worker is done. A rejection is swallowed: the mark stays. */
  readonly run: (storeId: string) => Promise<void>;
  readonly quietMs?: number;
  readonly maxMs?: number;
}

export class RefreshQueue {
  private readonly waiting = new Map<string, { readonly first: number; timer: ReturnType<typeof setTimeout> }>();
  /** Due, in order. A Set: a store is in it once. */
  private readonly due = new Set<string>();
  private running = false;
  stopped = false;
  private readonly opts: RefreshQueueOptions;

  constructor(opts: RefreshQueueOptions) {
    this.opts = opts;
  }

  /** This store was written to: its refresh waits for quiet from now. */
  note(storeId: string): void {
    if (this.stopped) return;
    const now = performance.now();
    const before = this.waiting.get(storeId);
    if (before !== undefined) clearTimeout(before.timer);
    const first = before?.first ?? now;
    const wait = Math.max(0, Math.min(this.opts.quietMs ?? REFRESH_QUIET_MS, first + (this.opts.maxMs ?? REFRESH_MAX_MS) - now));
    const timer = setTimeout(() => {
      this.waiting.delete(storeId);
      this.due.add(storeId);
      void this.drain();
    }, wait);
    timer.unref?.();
    this.waiting.set(storeId, { first, timer });
  }

  /** A refresh this store waits for starts now, its quiet skipped (`tenants.ts#refreshNow`). None waiting: nothing. */
  now(storeId: string): void {
    const w = this.waiting.get(storeId);
    if (w === undefined || this.stopped) return;
    clearTimeout(w.timer);
    this.waiting.delete(storeId);
    this.due.add(storeId);
    void this.drain();
  }

  /** Is a refresh of this store still to come? */
  has(storeId: string): boolean {
    return this.waiting.has(storeId) || this.due.has(storeId);
  }

  /** Forget this store (its account's delete). A refresh already running is the worker pool's to stop. */
  drop(storeId: string): void {
    const w = this.waiting.get(storeId);
    if (w !== undefined) clearTimeout(w.timer);
    this.waiting.delete(storeId);
    this.due.delete(storeId);
  }

  /** Shutdown: nothing more starts. */
  stop(): void {
    this.stopped = true;
    for (const w of this.waiting.values()) clearTimeout(w.timer);
    this.waiting.clear();
    this.due.clear();
  }

  private async drain(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      for (const storeId of this.due) {
        this.due.delete(storeId);
        try {
          await this.opts.run(storeId);
        } catch {
          /* the mark stays: the store's next wake, or its next write, sees to it */
        }
        if (this.stopped) return;
      }
    } finally {
      this.running = false;
    }
  }
}
