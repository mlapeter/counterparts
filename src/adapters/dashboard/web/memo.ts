/**
 * ONE STORE VERSION, READ ONCE (DB3, 2026-12-09).
 *
 * With a tab open on a 13,000-memory store and a session writing, the dashboard
 * server sat near a whole core. Measured, the cost was the views walking every
 * memory row by row, several times over: `census`, identity's `enumerate`, the
 * home map and Today each read `row`, `physicsOf` and `readProse` for all of
 * them, and each of those asks the deny-list and the row again (about five
 * statements per memory per pass). Home alone took ~1.9 s a call, and every tab
 * was re-read on every store move.
 *
 * Two memos, both keyed by the store's VERSION, read once per request:
 *
 *   - **Reads.** The store the views see is the observer store behind a proxy
 *     that remembers its per-row reads (`row`, the deny-list, `read`, physics,
 *     prose, `list`, …) until the version moves. Within one version every view
 *     and every pass shares one read of each row.
 *   - **Bodies.** A view's JSON for one address (path and query) is kept for
 *     the same version, so asking again while nothing moved is a map lookup —
 *     the pulse's no-change poll, a tab coming back, two tabs asking for the
 *     same view.
 *
 * The VERSION is `store.changeMark()` (SQLite's `data_version`: it moves when
 * any other connection commits to the canonical file, where every memory, event
 * and marker lives) and the store's calendar `today()` (it moves at midnight
 * with no write). A view whose words also depend on something outside that
 * (the word index's box, a clock-relative phrase) is bounded by `BODY_TTL_MS`:
 * no kept body is older than that. A null mark (a closed handle) keeps nothing.
 *
 * What is NOT memoized: anything that is not a pure read of box 2. Write
 * methods are not on a `ReadOnlyStore` at all, and the proxy forwards every
 * other member untouched. Arrays come back as copies, so a caller that sorts
 * what it was handed cannot reorder the next caller's.
 *
 * The memo lives beside the source it serves (a `WeakMap` keyed by it), never
 * module-wide across stores: the hosted server opens one source per person.
 */
import { isStoreError } from "../../../core/store/index.js";
import type { ReadOnlyStore } from "../../../core/store/index.js";
import type { DashboardSource } from "../source.js";

/** The store reads a view repeats per row or per pass, kept for one version. All are pure reads of box 2. */
export const MEMOIZED_READS: ReadonlySet<string> = new Set([
  "row",
  "read",
  "readProse",
  "physicsOf",
  "deniedIds",
  "list",
  "tombstones",
  "livedDay",
  "getMeta",
  "feelingsFor",
  "subjectsOf",
  "tagsOf",
]);

/** No kept body is older than this, whatever the version says (see the header). */
export const BODY_TTL_MS = 60_000;

/** Kept bodies per source, by count and by bytes; past either the oldest go first. */
const BODY_MAX = 64;
export const BODY_MAX_BYTES = 8 * 1024 * 1024;

/**
 * Released when idle (DB3 review): this long after a source's last view request, its reads and bodies are let
 * go, so a dashboard left open on a quiet store does not hold a version's rows (on 13,000 memories, ~165 MB)
 * forever. The timer is unref'd: it never keeps a process alive.
 */
export const IDLE_RELEASE_MS = 60_000;

interface Kept<T> {
  readonly value?: T;
  readonly error?: unknown;
}

export interface KeptBody {
  readonly status: number;
  readonly headers: Record<string, string>;
  readonly body: string;
  readonly at: number;
}

interface Memo {
  version: string | null;
  readonly reads: Map<string, Kept<unknown>>;
  readonly bodies: Map<string, KeptBody>;
  /** The kept bodies' size, in UTF-16 units (`string.length`), against `BODY_MAX_BYTES`. */
  bodyBytes: number;
  idle: ReturnType<typeof setTimeout> | null;
  readonly source: DashboardSource;
  /** How many reads went to the store, and how many bodies were computed (for tests and the bench). */
  readonly counts: { reads: number; computed: number; kept: number };
}

const MEMOS = new WeakMap<DashboardSource, Memo>();

function copyOut<T>(v: T): T {
  return (Array.isArray(v) ? v.slice() : v) as T;
}

/** Self's reads that walk every row (`enumerate`: identity and the protected), kept for one version too. */
export const MEMOIZED_SELF_READS: ReadonlySet<string> = new Set(["enumerate"]);

/** Only plain values make a key: a call handed a function is never memoized. */
function keyable(args: readonly unknown[]): boolean {
  return args.every((a) => a === undefined || a === null || ["string", "number", "boolean"].includes(typeof a) || (typeof a === "object" && Object.values(a as object).every((v) => typeof v !== "function" && (typeof v !== "object" || v === null))));
}

/**
 * `target` behind a proxy whose `names` methods remember their answers in
 * `memo.reads` (prefixed `tag`), and whose `store` (when `store` is given) is
 * the memo store: a method of `target` that reads `this.store` reads through it.
 */
function memoized<T extends object>(target: T, tag: string, names: ReadonlySet<string>, memo: Pick<Memo, "reads" | "counts">, store?: ReadOnlyStore): T {
  const wrapped = new Map<PropertyKey, unknown>();
  return new Proxy(target, {
    get(t, prop, receiver) {
      if (store !== undefined && prop === "store") return store;
      // One id's deny-list answer is the store's `deniedIds()` for that id (its comment says so: the same two
      // clauses), so a walk of every row asks the deny-list once, not once a row.
      if (store === undefined && prop === "isDenied") return (id: string) => deniedSet(receiver as ReadOnlyStore, memo).has(id);
      const member = Reflect.get(t, prop, receiver) as unknown;
      if (typeof prop !== "string" || !names.has(prop) || typeof member !== "function") return member;
      let fn = wrapped.get(prop);
      if (fn === undefined) {
        const original = member as (...args: unknown[]) => unknown;
        fn = function (this: unknown, ...args: unknown[]): unknown {
          if (!keyable(args)) return original.apply(this, args);
          const key = `${tag}${prop}\u0000${JSON.stringify(args)}`;
          let kept = memo.reads.get(key);
          if (kept === undefined) {
            memo.counts.reads += 1;
            try {
              kept = { value: original.apply(this, args) };
            } catch (error) {
              // A store's named refusal (a removed id, a missing body) is an answer and is kept; anything else
              // (a busy file, a lock) is thrown uncached, so the next request asks again.
              if (!isStoreError(error)) throw error;
              kept = { error };
            }
            memo.reads.set(key, kept);
          }
          if ("error" in kept) throw kept.error;
          return copyOut(kept.value);
        };
        wrapped.set(prop, fn);
      }
      return fn;
    },
  });
}

function deniedSet(store: ReadOnlyStore, memo: Pick<Memo, "reads">): Set<string> {
  const key = "deniedSet";
  let kept = memo.reads.get(key) as Kept<Set<string>> | undefined;
  if (kept === undefined) {
    kept = { value: new Set(store.deniedIds()) };
    memo.reads.set(key, kept);
  }
  return kept.value as Set<string>;
}

function memoSource(src: DashboardSource, memo: Pick<Memo, "reads" | "counts">): DashboardSource {
  const store = memoized(src.store, "", MEMOIZED_READS, memo);
  return { ...src, store, self: memoized(src.self, "self.", MEMOIZED_SELF_READS, memo, store) };
}

/** The store's version as this file keys it: null when it cannot be read (nothing is kept then). */
export function versionOf(store: ReadOnlyStore): string | null {
  const mark = store.changeMark();
  if (mark === null) return null;
  try {
    return `${mark}|${store.today()}`;
  } catch {
    return null;
  }
}

function memoOf(src: DashboardSource): Memo {
  let memo = MEMOS.get(src);
  if (memo === undefined) {
    const reads = new Map<string, Kept<unknown>>();
    const counts = { reads: 0, computed: 0, kept: 0 };
    memo = {
      version: null,
      reads,
      bodies: new Map(),
      bodyBytes: 0,
      idle: null,
      counts,
      source: memoSource(src, { reads, counts }),
    };
    MEMOS.set(src, memo);
  }
  return memo;
}

/**
 * The source to serve one request from, its memos brought up to the store's
 * version first: a moved version (or an unreadable one) empties both. Called
 * once per request, before any view.
 */
export function freshSource(src: DashboardSource): { source: DashboardSource; version: string | null } {
  const memo = memoOf(src);
  const version = versionOf(src.store);
  if (version === null || version !== memo.version) {
    clear(memo);
    memo.version = version;
  }
  if (memo.idle !== null) clearTimeout(memo.idle);
  const m = memo;
  memo.idle = setTimeout(() => release(m), IDLE_RELEASE_MS);
  (memo.idle as { unref?: () => void }).unref?.();
  return { source: memo.source, version };
}

function clear(memo: Memo): void {
  memo.reads.clear();
  memo.bodies.clear();
  memo.bodyBytes = 0;
}

/** The one release: the idle timer's and `releaseMemo`'s. Cancels a pending timer, then lets go of everything. */
function release(memo: Memo): void {
  if (memo.idle !== null) clearTimeout(memo.idle);
  memo.idle = null;
  clear(memo);
  memo.version = null;
}

/**
 * Let go of a source's reads and bodies now, and cancel its idle timer. `Dashboard.close()` calls it, so a source
 * opened for one request (hosted) holds nothing once it is closed, rather than for `IDLE_RELEASE_MS` more.
 */
export function releaseMemo(src: DashboardSource): void {
  const memo = MEMOS.get(src);
  if (memo !== undefined) release(memo);
}

/**
 * A view's reply for `key` at `version`: the kept one when there is one (same
 * version, younger than `BODY_TTL_MS`), else `compute()`, kept when it is a 200.
 */
export function keptReply<R extends { status: number; headers: Record<string, string>; body: string }>(
  src: DashboardSource,
  version: string | null,
  key: string,
  compute: () => R,
  now: number = Date.now(),
): R | KeptBody {
  const memo = memoOf(src);
  if (version === null || version !== memo.version) {
    memo.counts.computed += 1;
    return compute();
  }
  const kept = memo.bodies.get(key);
  if (kept !== undefined && now - kept.at < BODY_TTL_MS) {
    memo.counts.kept += 1;
    return kept;
  }
  memo.counts.computed += 1;
  const reply = compute();
  if (reply.status === 200 && reply.body.length <= BODY_MAX_BYTES) {
    drop(memo, key);
    while (memo.bodies.size > 0 && (memo.bodies.size >= BODY_MAX || memo.bodyBytes + reply.body.length > BODY_MAX_BYTES)) {
      const oldest = memo.bodies.keys().next().value;
      if (oldest === undefined) break;
      drop(memo, oldest);
    }
    memo.bodies.set(key, { status: reply.status, headers: reply.headers, body: reply.body, at: now });
    memo.bodyBytes += reply.body.length;
  }
  return reply;
}

function drop(memo: Memo, key: string): void {
  const kept = memo.bodies.get(key);
  if (kept === undefined) return;
  memo.bodies.delete(key);
  memo.bodyBytes -= kept.body.length;
}

/** How much this source's memo holds right now (tests). */
export function memoHeld(src: DashboardSource): { reads: number; bodies: number; bodyBytes: number } {
  const memo = MEMOS.get(src);
  return memo === undefined ? { reads: 0, bodies: 0, bodyBytes: 0 } : { reads: memo.reads.size, bodies: memo.bodies.size, bodyBytes: memo.bodyBytes };
}

/** What the memos have done for this source so far (tests and the bench read it). */
export function memoCounts(src: DashboardSource): { reads: number; computed: number; kept: number } {
  return { ...memoOf(src).counts };
}
