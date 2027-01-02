/**
 * MANY STORES IN ONE PROCESS (OL2 step 2; design: docs/hosted/DESIGN.md §2).
 *
 * A tenant is one person's store: `<root>/<storeId>/store/`, a normal
 * Counterparts store dir, with the tenant's own files beside it (never inside
 * it — the store's layout check refuses names it did not classify):
 *
 *   <root>/<storeId>/store/        the store
 *   <root>/<storeId>/config.json   synthesized here, 0600; the worker child reads it
 *   <root>/<storeId>/scopes.json   the scope registry the server writes beside its config
 *
 * THE RULES THIS FILE KEEPS:
 *
 *   - **A store id is 128 random bits, as 32 lowercase hex characters**, and
 *     nothing else is ever turned into a path. The id comes from the accounts
 *     table, never from a request; it is still checked here, shape and
 *     containment both (`isWithin`), on every open.
 *   - **One `McpServer` per store, never shared, never reused for another.**
 *     Each has its own queue (`serialQueue`), so one store's calls run one at a
 *     time and different stores' calls run side by side.
 *   - **An LRU of open handles**, with an idle timeout. A handle in use (a call
 *     inside `withTenant`) is never closed; eviction waits for its queue to
 *     drain. A request arriving while its store is closing waits for the close
 *     and reopens it.
 *   - **One embedder for the process** (the static table is ~30 MB), passed to
 *     every store.
 *   - **The worker child gets an allow-listed environment.** `spawn.ts#planSpawn`
 *     starts from the parent's whole environment — on the hosted server that
 *     would hand every child the server's secrets — so the pool here passes on
 *     only `PATH`, the locale and time zone, and the `COUNTERPARTS_*` values the
 *     plan pinned (the data dir, watchdog, session, scope, configuration).
 *   - **At most one worker per store at a time, at most `maxWorkers` in all.** A
 *     boundary that arrives while its store's worker runs is coalesced into one
 *     more run after it, never a second concurrent one.
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import type { ChildProcess } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { CLAUDE_AI_HOST } from "../../src/adapters/hosts.js";
import { openServer } from "../../src/adapters/mcp/index.js";
import type { McpServer } from "../../src/adapters/mcp/index.js";
import type { Store } from "../../src/core/store/index.js";
import { serialQueue } from "../../src/adapters/remote/http.js";
import type { McpTarget, Serial } from "../../src/adapters/remote/http.js";
import { scopesPath } from "../../src/adapters/scopes.js";
import { UPDATE_CHECK_ENV } from "../../src/adapters/update-check.js";
import { CONFIG_ENV, DATA_DIR_ENV, SCOPE_ENV, SESSION_ENV, STORE_CLOCK_OFFSET_ENV, STORE_WAL_PAGES_ENV, WATCHDOG_ENV, WORKER_RUNNER_PATH } from "../../src/adapters/spawn.js";
import type { SpawnPlan, Spawner } from "../../src/adapters/spawn.js";
import { scriptArgs } from "../../src/adapters/runtime.js";
import { TUNABLES as SPAWN_TUNABLES } from "../../src/adapters/config.js";
import type { AdapterConfig } from "../../src/adapters/config.js";
import { DATABASE_FILE, isWithin } from "../../src/core/store/paths.js";
import { ONBOARDING_MEET_KEY, beginNewInstall } from "../../src/core/onboarding.js";
import { eraseWaitsAt } from "../../src/core/removal-hold.js";
import { wakeBehind } from "../../src/core/self/index.js";
import { localDate } from "../../src/core/time.js";
import { DREAMING_SETTING_KEY } from "../../src/core/dream/index.js";
import { plantTold } from "../../src/core/told.js";
import { STATIC_WEIGHTS_ENV } from "../../src/core/embed/static.js";
import { RefreshQueue } from "./refresh.js";
import { StoreLog } from "./sync-log.js";
import { STREAMED_WAL_PAGES } from "./wal.js";

/** 128 bits as lowercase hex: the only shape a store id may have. */
export const STORE_ID = /^[0-9a-f]{32}$/;

export const DEFAULT_MAX_OPEN = 64;
export const DEFAULT_IDLE_MS = 10 * 60 * 1000;
export const DEFAULT_MAX_WORKERS = 2;
/** Beside a store whose briefing waits for its refresh (`refresh.ts`): what a restart in between goes by. */
export const REFRESH_MARKER = "wake-refresh.due";

/** What the embedder seam needs; `null` runs the stores without vectors (tests). */
export type SharedEmbedder = NonNullable<Parameters<typeof openServer>[0]>["embedder"];

export interface TenantOptions {
  /** IANA zone the person's day turns over in (`people.time_zone`). */
  readonly timeZone?: string;
  /** The server's own work, and nobody calling: a quiet time goes on (`quietFor`). */
  readonly ours?: true;
}

export interface TenantsOptions {
  /** `HOSTED_DATA_ROOT/tenants`. Must already be an absolute, named directory. */
  readonly root: string;
  readonly embedder?: SharedEmbedder;
  readonly maxOpen?: number;
  readonly idleMs?: number;
  /** The worker pool; `workerPool()` when absent. Tests pass a stub. */
  readonly spawner?: Spawner;
  /** The zone a store's day turns over in, for an open whose caller gave none (an export, a restore, an erase). */
  readonly zoneFor?: (storeId: string) => string | null;
  /** The refresh after a write (`refresh.ts`): its quiet and its longest wait. Tests shorten them. */
  readonly refresh?: { readonly quietMs?: number; readonly maxMs?: number };
  /** What starts the worker child; this runtime and `runner.ts` by default. */
  readonly worker?: { readonly command: string; readonly args: readonly string[] };
  readonly now?: () => number;
  /** Each store's clock, and its server's (tests that move time, e.g. a claim left quiet); the system clock when absent. */
  readonly storeClock?: () => number;
  /** Told when a handle opens or closes. Ids only. A throw is swallowed. */
  readonly onEvent?: (name: "tenant.open" | "tenant.close", storeId: string) => void;
  /**
   * Has this store been opened before, anywhere (accounts' `stores.opened_at`,
   * which is in the replicated control database)? A store that has, and whose
   * dir is missing, is refused (`StoreNeedsRestore`) instead of starting over
   * as a new install. Absent ⇒ never (tests of the earlier steps).
   */
  readonly openedBefore?: (storeId: string) => boolean;
  /** Told at every open that CREATED the store's dir (its first life). */
  readonly onCreated?: (storeId: string) => void;
  /**
   * Is this store locked (R6: its account's delete is pending, or erasing)?
   * Asked on every acquire, from the accounts database, so the lock holds
   * across a restart and lifts with a keep, with no call to make here. A
   * locked store is never opened (`StoreLocked`). Absent ⇒ never.
   */
  readonly locked?: (storeId: string) => boolean;
  /**
   * A chat's delete put a memory in this store on its 24-hour hold (HD1):
   * `at` is when the earliest hold waiting may be erased. The app records it
   * in the control database (`stores.removal_due_at`) for its timer. A throw
   * is swallowed by the server.
   */
  readonly onRemovalHeld?: (storeId: string, at: number) => void;
  /**
   * A store just opened has an erase waiting, from `at`: a hold, or one cut short (2027-01-01). The timer knows of most;
   * of one that a build before this left half done it was told to forget.
   */
  readonly onEraseWaiting?: (storeId: string, at: number) => void;
  /**
   * What fills a store this open CREATED, before any call (DIR1: a reviewer's
   * sample account, `sample.ts#seedSample`), or null for an ordinary new
   * store. It runs FIRST in the store's own queue, so every call waits for it,
   * through the same tools a conversation calls. A throw is told to `onSeed`
   * and the store is served as it stands.
   */
  readonly seed?: (storeId: string) => ((server: McpServer) => Promise<void>) | null;
  /** Told when a seed finished (`ok`) or threw. A throw here is swallowed. */
  readonly onSeed?: (storeId: string, ok: boolean) => void;
  /**
   * How a store this open CREATED starts (JS1, 2026-11-13), run once, at that
   * open, before `onCreated` and any seed: a product on hosted picks its own
   * starter memories and onboarding. Absent: `startNewStore` (claude.ai's).
   * A store it leaves with no starters is never given hosted's later; one it
   * plants with `plantTold(store, "local")` is switched to hosted's words at
   * the next open (`toldSurface: "hosted"`), so plant hosted's or none.
   */
  readonly newStore?: (server: McpServer, storeId: string) => void;
  /**
   * Who runs the night on a chat's `wake` (`McpServerOptions.nights`, JS1).
   * Absent: `first-chat`, the day's first claude.ai chat (HN1).
   */
  readonly nights?: "first-chat" | "host";
  /**
   * One store's night setting, asked at each open (RES1a, 2026-12-17): a value overrides `nights` for that store,
   * undefined leaves it. A resident's store is `host` (its frame runs the night after each day it lived,
   * `residents.ts`), while every claude.ai account keeps the app-wide setting.
   */
  readonly nightsFor?: (storeId: string) => "first-chat" | "host" | undefined;
  /**
   * One store's place, asked at each open (RES1a): the scope its server serves (`McpServerOptions.scope`) in place of
   * the host's (`claude-ai:`). A resident that moved in from Claude Code opens in the folder it lived in, so "here"
   * in its wake is where its handoffs and threads were left. Undefined: the host's place, as every account.
   */
  readonly placeFor?: (storeId: string) => string | undefined;
  /**
   * One store's starter notes, asked at each open (RES1a): true keeps the words the store holds (no `toldSurface`,
   * so a store moved in from Claude Code is not switched to hosted's starter words). Absent or false: hosted's, as
   * every account's.
   */
  readonly keepToldWords?: (storeId: string) => boolean;
  /**
   * The morning share (2026-11-13, an experiment, lightly held;
   * `CounterpartOptions.shares` / `sharesPerWeek`): written into each store's
   * `config.json` for the worker's night and handed to its server. Absent:
   * on, no cap (claude.ai's).
   */
  readonly shares?: "on" | "off";
  readonly sharesPerWeek?: number;
  /**
   * "Same as" links (S2, 2026-12-20; `CounterpartOptions.sameLinks`): written
   * into each store's `config.json` for the worker's night and handed to its
   * server. Hosted's default is OFF: no store's night runs the links phase and a
   * relay lays no link at birth (its provenance stays in meta). `true` turns them
   * on (`HOSTED_SAME_LINKS=1`).
   */
  readonly sameLinks?: boolean;
  /**
   * How long a chat's session stays live after its last boundary
   * (`McpServerOptions.sessionTtlMs`, 2026-11-16): a host that runs its own
   * nights hours after the evening (the living journal, ~03:00) names the
   * evening's session past the 4-hour default (`sessions.ts#SESSION_TTL_MS`).
   * Only the store's server reads it. Absent: 4 hours (claude.ai's).
   */
  readonly sessionTtlMs?: number;
  /**
   * The wake's budget, in bytes (2026-11-16, opt-in): written into each
   * store's `config.json` as `injectionBudgetBytes`, so the store's `wake`
   * reports it and every wake is assembled at session start instead of
   * delivered as the bundle the last boundary published. The worker child
   * reads the same key, so it also sizes the bundle the worker publishes (its
   * default is `config.ts#CLAUDE_CODE_BUDGET_BYTES`, 9,000). Absent: no key,
   * and claude.ai's wakes are delivered as published, as before.
   */
  readonly wakeBudgetBytes?: number;
  /**
   * One store's wake budget, asked at each open (DEMO D1, 2026-12-15): a number overrides
   * `wakeBudgetBytes` for that store, undefined leaves it. The demo's stores assemble every
   * wake at session start (a visitor's new conversation must carry what the last one kept,
   * and the demo runs no boundary that would publish a bundle); claude.ai's stay as published.
   */
  readonly wakeBudgetFor?: (storeId: string) => number | undefined;
  /** Two-way sync is on: each store's server is given the account's log. */
  readonly sync?: boolean;
  /**
   * Run at the end of every turn in a store's queue, before the next one and before the call's answer (sync:
   * `sync-copy.ts#settle`). A throw is told to `onAfterTurnFailed` and never reaches the call. Absent: nothing runs.
   */
  readonly afterTurn?: (server: McpServer, storeId: string) => Promise<void>;
  readonly onAfterTurnFailed?: (storeId: string, err: unknown) => void;
}

/** A store whose account is set to be deleted: kept as it was, and never opened (`TenantsOptions.locked`). */
export class StoreLocked extends Error {
  constructor() {
    super("this store is locked: its account is set to be deleted");
    this.name = "StoreLocked";
  }
}

/** Beside a store just restored (`backup.ts#restore`): its next open rebuilds the cache, which no backup holds. */
export const RESTORED_MARKER = "restored.marker";

/**
 * LITESTREAM'S OWN STATE, BESIDE THE STORE, NEVER INSIDE IT (11-03). Litestream
 * 0.5 keeps each database's replication position in a directory; by default a
 * hidden `.<file>-litestream` next to the database file, which put
 * `.counterparts.sqlite-litestream` in `store/`. The core layout refuses any
 * top-level name it doesn't classify (store CONTRACT §5 G11), so once the
 * sidecar had run, every later open of that store refused with
 * LAYOUT_UNCLASSIFIED: claude.ai's 500 after sign-in, 11-02. It hid because a
 * store stays open in this process, and the drill only opened stores before
 * replication began or after a restore had removed the directory.
 * `backup.ts#config` names this path as each tenant database's `meta-path`.
 */
export const LITESTREAM_META = "litestream-meta";

/** Where Litestream put its state for a tenant's database before `meta-path` was set. */
export function oldLitestreamMeta(dir: string): string {
  return join(dir, "store", `.${DATABASE_FILE}-litestream`);
}

/**
 * Move Litestream's state out of `store/` to `LITESTREAM_META`, keeping its
 * position; if Litestream has already started a new one there, the old one
 * goes. Runs before every open (here) and before the sidecar starts
 * (`backup.ts#release`). Nothing in it is memory: a lost position costs one
 * fresh snapshot to the bucket.
 */
export function settleLitestreamMeta(dir: string): void {
  const old = oldLitestreamMeta(dir);
  if (!existsSync(old)) return;
  const meta = join(dir, LITESTREAM_META);
  if (existsSync(meta)) rmSync(old, { recursive: true, force: true });
  else renameSync(old, meta);
}

/**
 * A store that was opened before and whose files are gone from this volume.
 * Opening it as new would make an empty store, which the sidecar would then
 * replicate over the store's own backup: the thing that could bring it back.
 * So it waits for a restore (`main.ts restore`, or `RESTORE_ON_BOOT=1`).
 */
export class StoreNeedsRestore extends Error {
  constructor() {
    super("this store's files are missing from the volume; it needs a restore");
    this.name = "StoreNeedsRestore";
  }
}

interface Handle {
  readonly storeId: string;
  readonly server: McpServer;
  readonly serial: Serial;
  refs: number;
  lastUsed: number;
  /** The same, the server's own work left out. */
  lastCalled: number;
  closing: Promise<void> | null;
  /** How the store was opened: its refresh opens it the same way. */
  readonly tenant: TenantOptions;
  /** The mark a refresh was last asked for (`noteBehind`): one that failed isn't asked for again by every call. */
  behind: string | null;
  /** Told once when `refs` falls to 0: what `close()` waits on (a promise, never a poll). */
  idle: (() => void)[];
}

/** A store's tag for an operator's terminal and logs: the first 16 hex of its SHA-256, never the id itself. */
export function storeTag(storeId: string): string {
  return createHash("sha256").update(storeId).digest("hex").slice(0, 16);
}

/** The tenant dir, after both checks. Throws on anything else. */
export function tenantDir(root: string, storeId: string): string {
  if (!STORE_ID.test(storeId)) throw new Error("not a store id");
  const absRoot = resolve(root);
  const dir = join(absRoot, storeId);
  if (!isWithin(absRoot, dir) || dir === absRoot) throw new Error("store id escapes the tenants root");
  return dir;
}

export class Tenants {
  readonly root: string;
  private readonly open = new Map<string, Handle>();
  /** Stores deleted in this process: never opened again (`retire`). */
  private readonly retired = new Set<string>();
  /** Stores held shut for a moment (`hold`, UP1's swap): an open waits for the hold's end. */
  private readonly holds = new Map<string, Promise<void>>();
  private readonly asides = new Set<string>();
  private readonly opts: TenantsOptions;
  private readonly spawner: Spawner;
  private readonly now: () => number;
  private sweeper: ReturnType<typeof setInterval> | null = null;
  private readonly refreshes: RefreshQueue;
  /** How each store waiting for a refresh is opened again, if it closed meanwhile. */
  private readonly refreshAs = new Map<string, TenantOptions>();

  constructor(opts: TenantsOptions) {
    this.root = resolve(opts.root);
    // A bad number here would reach every store: a config.json the worker
    // reads as unreadable, or a session that is never (or always) live.
    for (const [name, v] of [["sessionTtlMs", opts.sessionTtlMs], ["wakeBudgetBytes", opts.wakeBudgetBytes]] as const) {
      if (v !== undefined && (!Number.isFinite(v) || v <= 0)) throw new Error(`${name} must be a positive number`);
    }
    // A wake budget below a page's worth would fail every wake its budget.
    const wb = opts.wakeBudgetBytes;
    if (wb !== undefined && (!Number.isInteger(wb) || wb < 1_000)) throw new Error("wakeBudgetBytes must be a whole number of bytes, 1,000 or more");
    this.opts = opts;
    this.spawner = opts.spawner ?? workerPool({ max: DEFAULT_MAX_WORKERS });
    this.now = opts.now ?? ((): number => Date.now());
    this.refreshes = new RefreshQueue({ ...opts.refresh, run: (id) => this.refresh(id) });
    mkdirSync(this.root, { recursive: true, mode: 0o700 });
  }

  /** How many stores are open now. */
  get size(): number {
    return this.open.size;
  }

  /** Is this store locked by a pending delete (or past it)? `TenantsOptions.locked`; false when absent. */
  isLocked(storeId: string): boolean {
    return this.opts.locked?.(storeId) === true;
  }

  /** Is this store's handle open (and not closing)? */
  isOpen(storeId: string): boolean {
    const h = this.open.get(storeId);
    return h !== undefined && h.closing === null;
  }

  /** The stores open now. */
  openIds(): string[] {
    return [...this.open.keys()];
  }

  /**
   * Run `fn` with the store's target (server + its queue). The handle cannot
   * be evicted while `fn` runs; it is opened first if it is not open.
   */
  async withTenant<T>(storeId: string, tenant: TenantOptions, fn: (target: McpTarget, server: McpServer) => Promise<T>): Promise<T> {
    const h = await this.acquire(storeId, tenant);
    try {
      // Every call is checked against the lock once its turn in the queue comes
      // (#659 review): a request that held the store while its body arrived
      // slowly must not run after the store was locked meanwhile. The lock is
      // a store's state; a token revoked meanwhile (a disconnect, a delete then
      // Keep) is the door's to check, at the same turn (`server.ts`, step 6).
      const serial: Serial = (call) =>
        h.serial(async () => {
          if (this.isLocked(storeId)) throw new StoreLocked();
          if (this.opts.afterTurn === undefined) return call();
          try {
            return await call();
          } finally {
            await this.afterTurn(h);
          }
        });
      return await fn({ server: h.server, serial }, h.server);
    } finally {
      this.noteBehind(h);
      h.refs -= 1;
      h.lastUsed = this.now();
      if (tenant.ours !== true) h.lastCalled = h.lastUsed;
      if (h.refs === 0) for (const wake of h.idle.splice(0)) wake();
    }
  }

  /** Close every store idle longer than `idleMs`. Returns how many closed. */
  async sweepIdle(): Promise<number> {
    const idle = this.opts.idleMs ?? DEFAULT_IDLE_MS;
    const cutoff = this.now() - idle;
    const due = [...this.open.values()].filter((h) => h.refs === 0 && h.closing === null && h.lastUsed <= cutoff);
    await Promise.all(due.map((h) => this.evict(h)));
    return due.length;
  }

  /** Sweep on a timer (unref'd). */
  startSweeping(everyMs = 60_000): void {
    if (this.sweeper !== null) return;
    this.sweeper = setInterval(() => void this.sweepIdle(), everyMs);
    this.sweeper.unref?.();
  }

  /**
   * Account delete: this store never opens again in this process. A call that
   * was authenticated just before its grants were revoked would otherwise
   * re-open it — and re-create an empty tenant dir after the delete removed it.
   */
  retire(storeId: string): void {
    this.retired.add(storeId);
    this.forgetRefresh(storeId);
  }

  /** Was this store deleted in this process (`retire`)? */
  isRetired(storeId: string): boolean {
    return this.retired.has(storeId);
  }

  /**
   * Close one store now, for account delete: waits for its calls, closes the
   * handle, and drops its worker (an owed run is forgotten and a running child
   * is stopped), so nothing reopens the store after its directory is removed.
   */
  async close(storeId: string): Promise<void> {
    await this.release(storeId);
    this.forgetRefresh(storeId);
    const pool = this.spawner as Partial<WorkerPool>;
    if (typeof pool.drop === "function" && STORE_ID.test(storeId)) await pool.drop(join(tenantDir(this.root, storeId), "store"));
  }

  /** Close everything (shutdown). Workers already running are left to finish. */
  async closeAll(): Promise<void> {
    if (this.sweeper !== null) clearInterval(this.sweeper);
    this.sweeper = null;
    this.refreshes.stop();
    await Promise.all([...this.open.keys()].map((id) => this.release(id)));
  }

  /**
   * Start-up: the refreshes a stop cut off (`REFRESH_MARKER`), each after its quiet again. `as` says how each store is
   * opened, or null for one that mustn't be (locked). One look at the disk a store.
   */
  resumeRefreshes(storeIds: readonly string[], as: (storeId: string) => TenantOptions | null): number {
    let n = 0;
    for (const id of storeIds) {
      if (!existsSync(join(tenantDir(this.root, id), REFRESH_MARKER))) continue;
      const tenant = as(id);
      if (tenant === null) continue;
      this.refreshAs.set(id, tenant);
      this.refreshes.note(id);
      n += 1;
    }
    return n;
  }

  // ── internals ──────────────────────────────────────────────────────────────

  private async afterTurn(h: Handle): Promise<void> {
    try {
      await this.opts.afterTurn?.(h.server, h.storeId);
    } catch (err) {
      try {
        this.opts.onAfterTurnFailed?.(h.storeId, err);
      } catch {
        /* a log, not a gate */
      }
    }
  }

  /** The store's budget for a wake (`TenantsOptions`), or undefined: its wakes are the bundle the worker published. */
  private budgetOf(storeId: string): number | undefined {
    return this.opts.wakeBudgetFor?.(storeId) ?? this.opts.wakeBudgetBytes;
  }

  /**
   * After every call: has it put the stored briefing behind? Then its refresh is asked for (`refresh.ts`). A store
   * with a wake budget composes every wake and needs none. Two meta reads when nothing changed. Never throws.
   */
  private noteBehind(h: Handle): void {
    try {
      if (h.closing !== null || this.retired.has(h.storeId) || this.budgetOf(h.storeId) !== undefined) return;
      const behind = wakeBehind(h.server.counterpart.store)?.raw ?? null;
      // Off or paused, nothing is asked for: the first call once it's on again does (the one that resumed it).
      if (behind === null || behind === h.behind || !h.server.placeOn()) return;
      if (!this.refreshAs.has(h.storeId)) writeFileSync(join(tenantDir(this.root, h.storeId), REFRESH_MARKER), "", { mode: 0o600 });
      h.behind = behind;
      this.refreshAs.set(h.storeId, h.tenant);
      this.refreshes.note(h.storeId);
    } catch {
      /* a refresh, not a gate: the next wake still catches up or starts its worker */
    }
  }

  /**
   * The refresh a write just asked for (`noteBehind`), without the wait for quiet: every write there was to make has
   * landed. Not awaited, and never throws. Nothing asked for (the place is off or paused): nothing.
   */
  refreshNow(storeId: string): void {
    this.refreshes.now(storeId);
  }

  /**
   * One store's refresh: its ordinary worker, as a wake starts it, when the briefing is still behind. The marker goes
   * once the briefing has caught up; a worker that failed leaves it, for the next start.
   */
  private async refresh(storeId: string): Promise<void> {
    const as = this.refreshAs.get(storeId);
    if (as === undefined) return;
    const tenant: TenantOptions = { ...as, ours: true };
    /**
     * The mark this refresh saw, said on the handle (which may be a new one), so its own calls aren't read as a write.
     * A write since then left another, and `noteBehind` asks again. None for a place off or paused: its refresh is
     * still to be asked for.
     */
    let seen: string | null = null;
    const say = (): void => {
      const h = this.open.get(storeId);
      if (h !== undefined) h.behind = seen;
    };
    await this.withTenant(storeId, tenant, (t, server) =>
      t.serial(async () => {
        // A write from before midnight: a worker now would open a day the person hasn't come back on. The new day's
        // first wake renders for its own day (`Counterpart#catchUpWake`).
        const store = server.counterpart.store;
        const mark = wakeBehind(store);
        seen = server.placeOn() ? (mark?.raw ?? null) : null;
        say();
        if (mark !== null && localDate(mark.at, store.zone()) === store.today()) server.startWorker();
      }),
    );
    const pool = this.spawner as Partial<WorkerPool>;
    // Queued or running: the pool may hold it for a wake's.
    if (typeof pool.settled === "function") {
      // Not for ever: every other store's refresh is waiting behind this one.
      let timer: ReturnType<typeof setTimeout> | undefined;
      const enough = new Promise<void>((r) => void (timer = setTimeout(r, SPAWN_TUNABLES.WATCHDOG_MS)).unref?.());
      await Promise.race([pool.settled(join(tenantDir(this.root, storeId), "store")), enough]);
      clearTimeout(timer);
    }
    // Shut down, or the account went, meanwhile: the store isn't opened again.
    if (this.refreshes.stopped || !this.refreshAs.has(storeId)) return;
    const left = await this.withTenant(storeId, tenant, (t, server) =>
      t.serial(async () => {
        say();
        return wakeBehind(server.counterpart.store);
      }),
    );
    // Written to while the worker ran: `noteBehind` has asked again, and that refresh needs the marker.
    if (left === null && !this.refreshes.has(storeId)) this.forgetRefresh(storeId);
  }

  private forgetRefresh(storeId: string): void {
    this.refreshes.drop(storeId);
    this.refreshAs.delete(storeId);
    try {
      rmSync(join(tenantDir(this.root, storeId), REFRESH_MARKER), { force: true });
    } catch {
      /* a refresh more at the next start, never a failed call */
    }
  }

  /**
   * Wait until no call holds the store, then close it. The wait is on the
   * handle's `idle` promise, NEVER a loop over its queue: a call holds its ref
   * while its body is still arriving and until its answer has flushed, both of
   * which need the event loop, and a loop of already-settled promises never
   * yields to it (review 10-26: `close()` racing one in-flight request froze
   * the whole process, every tenant).
   */
  private async release(storeId: string): Promise<void> {
    const h = this.open.get(storeId);
    if (h === undefined) return;
    while (h.refs > 0 && h.closing === null) await new Promise<void>((r) => h.idle.push(r));
    await this.evict(h);
  }

  /**
   * HOLD ONE STORE SHUT for a moment (UP1, a memory moved in): every open of it
   * WAITS until the returned release is called, the way it waits for a handle
   * that is closing. Not the delete's lock: a lock refuses (a 401 that says the
   * account is going), a hold only delays, so a chat that calls during the swap
   * is answered by the new store a moment later. The caller closes the handle
   * after taking the hold (`close`), and must release on every path.
   */
  async hold(storeId: string): Promise<() => void> {
    for (let held = this.holds.get(storeId); held !== undefined; held = this.holds.get(storeId)) await held;
    let done!: () => void;
    this.holds.set(storeId, new Promise<void>((r) => (done = r)));
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.holds.delete(storeId);
      done();
    };
  }

  /**
   * Run `fn` while nobody else uses this store: in its queue when it is open, and held shut for that moment when it
   * isn't. Opens nothing, so no day is lived and its idle time goes on. Null, and nothing run, when it can't be now:
   * locked, deleted, closing or held.
   */
  async aside<T>(storeId: string, run: () => Promise<T>): Promise<T | null> {
    const fn = async (): Promise<T> => {
      this.asides.add(storeId);
      try {
        return await run();
      } finally {
        this.asides.delete(storeId);
      }
    };
    const h = this.open.get(storeId);
    if (this.retired.has(storeId) || this.isLocked(storeId) || this.holds.has(storeId) || (h !== undefined && h.closing !== null)) return null;
    if (h === undefined) {
      const release = await this.hold(storeId);
      try {
        return await fn();
      } finally {
        release();
      }
    }
    h.refs += 1;
    try {
      return await h.serial(fn);
    } finally {
      h.refs -= 1;
      if (h.refs === 0) for (const wake of h.idle.splice(0)) wake();
    }
  }

  /** Does everybody wait for `aside` just now? */
  isAside(storeId: string): boolean {
    return this.asides.has(storeId);
  }

  /** How long nobody has called for this store: 0 while it is used. A closed one is quiet. */
  quietFor(storeId: string): number {
    const h = this.open.get(storeId);
    return h === undefined ? Infinity : h.refs > 0 ? 0 : this.now() - h.lastCalled;
  }

  /** Is this store held shut now (`hold`)? */
  isHeld(storeId: string): boolean {
    return this.holds.has(storeId);
  }

  private async acquire(storeId: string, tenant: TenantOptions): Promise<Handle> {
    for (;;) {
      if (this.retired.has(storeId)) throw new Error("that store was deleted");
      if (this.isLocked(storeId)) throw new StoreLocked();
      const held = this.holds.get(storeId);
      if (held !== undefined) {
        await held;
        continue;
      }
      const h = this.open.get(storeId);
      if (h === undefined) break;
      if (h.closing !== null) {
        await h.closing;
        continue;
      }
      h.refs += 1;
      h.lastUsed = this.now();
      if (tenant.ours !== true) h.lastCalled = h.lastUsed;
      // LRU: most recently used last.
      this.open.delete(storeId);
      this.open.set(storeId, h);
      return h;
    }
    const h = this.openHandle(storeId, tenant);
    h.refs += 1;
    this.open.set(storeId, h);
    // Not awaited: one person's first call never waits on other stores closing.
    // `evict` marks each handle closing synchronously, so the cap holds at once.
    this.trim();
    return h;
  }

  private openHandle(storeId: string, { ours, ...given }: TenantOptions): Handle {
    const zone = given.timeZone ?? this.opts.zoneFor?.(storeId) ?? undefined;
    const tenant: TenantOptions = zone === undefined ? given : { ...given, timeZone: zone };
    const dir = tenantDir(this.root, storeId);
    const storeDir = join(dir, "store");
    // A store this open CREATES is a new person's: it starts like a new install (below).
    // The DATABASE FILE, not the directory: a restore that failed or found no
    // replica leaves `store/` behind empty, and that store must still wait for a
    // restore, never be made empty and replicated over its own backup (#OL2b review H1).
    const fresh = !existsSync(join(storeDir, DATABASE_FILE));
    if (fresh && this.opts.openedBefore?.(storeId) === true) throw new StoreNeedsRestore();
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    settleLitestreamMeta(dir);
    const configPath = join(dir, "config.json");
    const budget = this.budgetOf(storeId);
    const nights = this.opts.nightsFor?.(storeId) ?? this.opts.nights;
    const place = this.opts.placeFor?.(storeId);
    if (budget !== undefined && (!Number.isInteger(budget) || budget < 1_000)) throw new Error("a store's wake budget must be a whole number of bytes, 1,000 or more");
    // S2: hosted's "same as" links are off unless the app turned them on.
    const sameLinks = this.opts.sameLinks === true ? ("on" as const) : ("off" as const);
    const config: AdapterConfig = {
      dataDir: storeDir,
      ...(tenant.timeZone === undefined ? {} : { timeZone: tenant.timeZone }),
      // HOSTED IS ALWAYS CURRENT (U1b): its workers never ask npm for a newer
      // version. Here and in `workerEnv`, so either alone would hold.
      updateCheck: false,
      // NO DAILY COPY: Litestream is a hosted store's backup (DESIGN §2.4). A
      // copy here would be unencrypted, outside Litestream, and on this person's quota.
      snapshots: { daily: false },
      ...(this.opts.shares === undefined ? {} : { shares: this.opts.shares }),
      ...(this.opts.sharesPerWeek === undefined ? {} : { sharesPerWeek: this.opts.sharesPerWeek }),
      sameLinks,
      // No person cards on hosted (2026-12-31), for the worker too: see `openServer` below.
      personCards: "off" as const,
      ...(budget === undefined ? {} : { injectionBudgetBytes: budget }),
    };
    writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
    chmodSync(configPath, 0o600);
    const worker = this.opts.worker ?? { command: process.execPath, args: scriptArgs(WORKER_RUNNER_PATH) };
    const server: McpServer = openServer({
      dir: storeDir,
      host: CLAUDE_AI_HOST,
      // A dream asked for in a chat is claimed here, so no computer of the person's dreams the same night (`core/sync/nights.ts`).
      ...(this.opts.sync === true ? { syncLog: new StoreLog((): Store => server.counterpart.store) } : {}),
      ...(place === undefined ? {} : { scope: place }),
      // Nothing of this process's environment reaches a store's server.
      env: {},
      scopesFile: scopesPath(configPath),
      ...(this.opts.embedder === undefined ? {} : { embedder: this.opts.embedder }),
      ...(tenant.timeZone === undefined ? {} : { timeZone: tenant.timeZone }),
      manifestVersion: () => null,
      // HOSTED'S WORDS for the starter memories (EX1): a local store moved up
      // here gets them, as a hosted export opened locally gets local's. A store
      // whose `keepToldWords` says so (a resident moved in, RES1a) keeps its own.
      ...(this.opts.keepToldWords?.(storeId) === true ? {} : { toldSurface: "hosted" as const }),
      // A CHAT'S DELETE ON HOSTED (HD1): the answer promises the hosted
      // erase (the app's timer) and the backups' bound, and the hold is told
      // to the control database so the timer finds this store.
      removal: {
        erasedBy: "hosted",
        onHeld: (at: number) => this.opts.onRemovalHeld?.(storeId, at),
      },
      ...(this.opts.storeClock === undefined ? {} : { now: this.opts.storeClock, storeNow: this.opts.storeClock }),
      ...(nights === undefined ? {} : { nights }),
      ...(this.opts.sessionTtlMs === undefined ? {} : { sessionTtlMs: this.opts.sessionTtlMs }),
      ...(this.opts.shares === undefined ? {} : { shares: this.opts.shares }),
      ...(this.opts.sharesPerWeek === undefined ? {} : { sharesPerWeek: this.opts.sharesPerWeek }),
      sameLinks,
      // NO PERSON CARDS ON HOSTED (2026-12-31), whatever a store's own settings say: a store that came with its
      // switches on (a raw store file taken by the move-in before staging left them behind) reads them as unset
      // here, so no start shows a card, a save for someone's card is an ordinary memory, and no night writes one.
      // Nothing in the store is changed. The dashboard and the readable download open their own read-only
      // copy without this; neither reads a switch. Undo, when hosted has cards: drop this line and the one in `config`.
      personCards: "off",
      walPages: STREAMED_WAL_PAGES,
      // Its wakes are the published bundle, which a write must not leave behind (`refresh.ts`).
      ...(budget === undefined ? { keepsWakeFresh: true } : {}),
      // An experiment (2026-12-22, docs/CHECK-AFTER.md): its briefing names the next dated plans. Undo: drop this line.
      ...(budget === undefined ? { comingUpAhead: true } : {}),
      lifecycle: {
        config,
        configPath,
        command: worker.command,
        args: worker.args,
        spawner: this.workerSpawner(),
      },
    });
    // Restored from the bucket: the word index and vectors (box 3) were never in
    // the backup, so they are rebuilt from the rows before the first call.
    const marker = join(dir, RESTORED_MARKER);
    if (!fresh && existsSync(marker)) {
      try {
        server.counterpart.store.rebuildCache();
        // A log put back from a backup lacks what was added since, so no cursor means anything in it: a new one, which
        // every computer fills again (`sync/log.ts`, 7). Whether or not sync is switched on; only an account with a log has one.
        const log = new StoreLog(server.counterpart.store);
        if (log.started()) log.empty();
      } catch (err) {
        server.counterpart.close();
        throw err;
      }
      rmSync(marker, { force: true });
    }
    if (fresh) {
      (this.opts.newStore ?? startNewStore)(server, storeId);
      try {
        this.opts.onCreated?.(storeId);
      } catch {
        /* a marker, not a gate */
      }
    }
    this.tell("tenant.open", storeId);
    try {
      const at = eraseWaitsAt(server.counterpart.store);
      if (at !== null) this.opts.onEraseWaiting?.(storeId, at);
    } catch {
      /* the next open asks again */
    }
    const handle: Handle = { storeId, server, serial: serialQueue(), refs: 0, lastUsed: this.now(), lastCalled: ours === true ? -Infinity : this.now(), closing: null, tenant, behind: null, idle: [] };
    const seeder = fresh ? (this.opts.seed?.(storeId) ?? null) : null;
    if (seeder !== null) {
      // First in the queue: the caller that opened the store, and every call after it, waits for the seed.
      void handle.serial(() => seeder(server)).then(
        () => this.told(storeId, true),
        () => this.told(storeId, false),
      );
    }
    return handle;
  }

  /**
   * The spawner a store's worker starts through. Under a `storeClock`, the
   * plan carries that clock's offset from the system's
   * (`spawn.ts#STORE_CLOCK_OFFSET_ENV`), so the child dates the store as its
   * server does (2026-11-16: a page revised the day before had read "more
   * than 14 days" old in every bundle the worker published). The offset is
   * read when the plan is handed over; the pool may start it later.
   *
   * And always the store's `walPages`, so its worker folds the `-wal` no sooner than this server does (`wal.ts`).
   */
  private workerSpawner(): Spawner {
    const clock = this.opts.storeClock;
    return (plan) =>
      this.spawner({
        ...plan,
        env: { ...plan.env, [STORE_WAL_PAGES_ENV]: String(STREAMED_WAL_PAGES), ...(clock === undefined ? {} : { [STORE_CLOCK_OFFSET_ENV]: String(Math.round(clock() - Date.now())) }) },
      });
  }

  /** Over the cap: close the least recently used idle handles. A soft cap — in-use handles are never closed. */
  private trim(): void {
    const max = this.opts.maxOpen ?? DEFAULT_MAX_OPEN;
    const over = this.open.size - max;
    if (over <= 0) return;
    const idle = [...this.open.values()].filter((h) => h.refs === 0 && h.closing === null).slice(0, over);
    for (const h of idle) void this.evict(h);
  }

  /** Close one handle after its queue drains. Never rejects: a close that throws still leaves the map. */
  private evict(h: Handle): Promise<void> {
    if (h.closing !== null) return h.closing;
    h.closing = (async (): Promise<void> => {
      // Drain: anything already queued finishes first.
      await h.serial(async () => undefined);
      try {
        h.server.forgetLaunch();
        h.server.counterpart.close();
      } catch {
        /* the handle is gone either way; the next open starts clean */
      } finally {
        if (this.open.get(h.storeId) === h) this.open.delete(h.storeId);
        this.tell("tenant.close", h.storeId);
      }
    })();
    return h.closing;
  }

  private told(storeId: string, ok: boolean): void {
    try {
      this.opts.onSeed?.(storeId, ok);
    } catch {
      /* a listener never fails a call */
    }
  }

  private tell(name: "tenant.open" | "tenant.close", storeId: string): void {
    try {
      this.opts.onEvent?.(name, storeId);
    } catch {
      /* a listener never fails a call */
    }
  }
}

/**
 * A NEW PERSON'S STORE STARTS LIKE A NEW INSTALL (OL1b's finding, 2026-10-26):
 * only `counterparts install` writes onboarding `not_started`, so a store this
 * server creates would otherwise never offer the first meeting.
 *
 * DREAMING STARTS ON `ask` HERE (DIR2, Mike 2026-12-01, from the directory
 * policy pass's O7; it was `auto`, as every local install still starts — Mike
 * 2026-10-11, the roadmap's ruling of 2026-10-26). No setting is written, so
 * the store reads `DREAMING_DEFAULT` (`ask`), the same unset path a local
 * `start-fresh` takes. On this host no night run is spawned — no path from the
 * server or its worker starts one: the day's first claude.ai chat that owes a
 * night ASKS the person once, and only a yes runs it there (HN1,
 * `mcp/server.ts#claudeAiNight`), so the night is the person's request, not a
 * tool result's. "Just do it each day" sets `auto`, and from then on the
 * first chat runs it before answering, as before. The person's own routine
 * runs it through the `dream` tool on either setting. Only a store this
 * server CREATES comes here: an account that exists keeps its setting, `auto`
 * included, untouched. The tests pin it (`hosted/test/tenants.test.ts`,
 * `hosted/test/night-ask-default.test.ts`, `hosted/test/first-chat-night.test.ts`).
 */
export function startNewStore(server: McpServer): void {
  const store = server.counterpart.store;
  beginNewInstall(store, { dreaming: false });
  // THE STARTER MEMORIES (S1, `src/core/told.ts`), in hosted's words: this
  // host's store knows it is hosted, and Claude Code connected here reads the
  // same store, so it gets the same set. The factual ones only (DIR3b, O10):
  // how the memory works, seeing, deleting and taking it; not the four that
  // guide behaviour (`told.ts#GUIDANCE_TITLES`). An account that exists keeps its own.
  plantTold(store, "hosted", { factualOnly: true });
}

/**
 * HOW A DEMO VISITOR'S STORE STARTS (DEMO D1, 2026-12-15): a new install with no night
 * ask. Hosted's starters tell how the account page, export and delete work; a demo visitor
 * has no account, and a model that read them would offer what isn't there.
 *
 * SINCE TRY7 (2026-12-17, Mike's OK 10:16): the DEMO's starter notes, `toldSet("demo")`
 * (`src/core/told.ts`): five of hosted's and four of its own (where it is, what it can't do
 * here, who made it, a note from Étienne), so the frame no longer has to say them. Its first
 * meeting is `not_started`, as on hosted: the demo offers it (`demo.ts#woken`). And dreaming
 * is OFF, which is true here (no night ever runs on a demo store), so the meeting's close
 * promises no dream (`onboarding.ts#firstDream`).
 */
export function startDemoStore(server: McpServer): void {
  const store = server.counterpart.store;
  beginNewInstall(store, { dreaming: false });
  store.setMeta(DREAMING_SETTING_KEY, "off");
  plantTold(store, "demo");
}

/**
 * HOW A NEW RESIDENT'S STORE STARTS (RES1a, 2026-12-17): as a demo visitor's, a new install with no night ask and no
 * starter notes. Hosted's starters tell an account owner how the account page, export and delete work; a resident has
 * no account page, and its own frame (`residents.ts`) says where it lives. Its first meeting is settled (`skipped`).
 * A resident moved in from elsewhere (Reel) replaces this store whole.
 */
export function startResidentStore(server: McpServer): void {
  beginNewInstall(server.counterpart.store, { dreaming: false });
  // No first meeting: nobody installed a resident to be known, and its frame offers no `meet` tool. Left
  // `not_started`, its first wake told it to offer "the person" a meeting through a tool it doesn't have.
  server.counterpart.store.setMeta(ONBOARDING_MEET_KEY, "skipped");
}

/** The environment keys a worker child may inherit, beyond the `COUNTERPARTS_*` the plan pinned. */
export const WORKER_ENV_ALLOW = ["PATH", "LANG", "LC_ALL", "TZ", "TMPDIR"] as const;

/**
 * The `COUNTERPARTS_*` values a worker may carry, BY NAME (review 10-26): the
 * ones `planSpawn` pins, plus where the static weights live. A prefix match
 * would hand on whatever the server's environment exported under the prefix:
 * `COUNTERPARTS_OBSERVER` or `COUNTERPARTS_NIGHT_CHILD` would change what the
 * worker does, and a future secret named that way would leak.
 */
export const WORKER_COUNTERPARTS_ALLOW = [DATA_DIR_ENV, WATCHDOG_ENV, SESSION_ENV, SCOPE_ENV, CONFIG_ENV, STATIC_WEIGHTS_ENV, STORE_CLOCK_OFFSET_ENV, STORE_WAL_PAGES_ENV] as const;

/** The plan's environment, cut down to what a worker needs and nothing of the server's. */
export function workerEnv(plan: SpawnPlan): Record<string, string> {
  const env: Record<string, string> = {};
  for (const key of WORKER_ENV_ALLOW) {
    const v = plan.env[key];
    if (v !== undefined) env[key] = v;
  }
  for (const key of WORKER_COUNTERPARTS_ALLOW) {
    const v = plan.env[key];
    if (v !== undefined) env[key] = v;
  }
  // The child's home is its tenant dir: nothing under a real home.
  const dataDir = plan.env[DATA_DIR_ENV];
  if (dataDir !== undefined) env["HOME"] = join(dataDir, "..");
  env["COUNTERPARTS_REQUIRE_EXPLICIT_DIR"] = "1";
  // No update check from a hosted worker (U1b): the service is always current.
  env[UPDATE_CHECK_ENV] = "off";
  return env;
}

export interface WorkerPool extends Spawner {
  /** Workers running now, by data dir. */
  running(): string[];
  /** Data dirs with one more run owed. */
  pending(): string[];
  /** Resolves once this store has no child running and no run owed. */
  settled(dir: string): Promise<void>;
  /**
   * Forget this store (account delete): its owed run is dropped and a running
   * child is stopped. Resolves once no child for it is running.
   */
  drop(dir: string): Promise<void>;
}

/**
 * The hosted worker pool: a `Spawner` that coalesces per store and caps the
 * process. `run` starts one child and returns it (tests pass a fake).
 */
export function workerPool(opts: {
  max: number;
  run?: (plan: SpawnPlan, env: Record<string, string>) => Pick<ChildProcess, "pid" | "once" | "kill">;
}): WorkerPool {
  const run =
    opts.run ??
    ((plan: SpawnPlan, env: Record<string, string>) =>
      spawn(plan.command, [...plan.args], { stdio: "ignore", env, timeout: plan.timeoutMs }));
  const running = new Set<string>();
  const children = new Map<string, { child: Pick<ChildProcess, "pid" | "once" | "kill">; exited: Promise<void> }>();
  const owed = new Map<string, SpawnPlan>();
  /** Told at the next child's end (`settled`). */
  const finished: (() => void)[] = [];
  const start = (dir: string, plan: SpawnPlan): number | undefined => {
    running.add(dir);
    let child: Pick<ChildProcess, "pid" | "once" | "kill">;
    try {
      child = run(plan, workerEnv(plan));
    } catch (err) {
      running.delete(dir);
      throw err;
    }
    let done = false;
    let exited!: () => void;
    const entry = { child, exited: new Promise<void>((r) => (exited = r)) };
    children.set(dir, entry);
    const finish = (): void => {
      if (done) return;
      done = true;
      running.delete(dir);
      if (children.get(dir) === entry) children.delete(dir);
      exited();
      drain();
      for (const told of finished.splice(0)) told();
    };
    child.once("exit", finish);
    child.once("error", finish);
    return child.pid;
  };
  const drain = (): void => {
    for (const [dir, plan] of owed) {
      if (running.size >= opts.max) return;
      if (running.has(dir)) continue;
      owed.delete(dir);
      try {
        start(dir, plan);
      } catch {
        /* a child that cannot start is the next boundary's to retry */
      }
    }
  };
  const spawner = ((plan: SpawnPlan) => {
    const dir = plan.env[DATA_DIR_ENV] ?? "";
    if (running.has(dir) || running.size >= opts.max) {
      owed.delete(dir);
      owed.set(dir, plan);
      return { pid: undefined };
    }
    return { pid: start(dir, plan) };
  }) as WorkerPool;
  spawner.running = () => [...running];
  spawner.pending = () => [...owed.keys()];
  spawner.settled = async (dir: string): Promise<void> => {
    while (running.has(dir) || owed.has(dir)) await new Promise<void>((r) => finished.push(r));
  };
  spawner.drop = async (dir: string): Promise<void> => {
    owed.delete(dir);
    const entry = children.get(dir);
    if (entry === undefined) return;
    try {
      entry.child.kill("SIGKILL");
    } catch {
      /* already gone */
    }
    await entry.exited;
  };
  return spawner;
}
