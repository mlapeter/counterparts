/**
 * BACKUPS, AND DELETE AT ONCE (OL2 step 5; design §5.3, §5.4 as Mike changed
 * it on 2026-10-26).
 *
 * WHAT LEAVES THE HOST, and under what key:
 *
 *   - **Each store's `counterparts.sqlite`**, streamed by the Litestream
 *     sidecar to `r2://<bucket>/tenants/<storeId>/` under an SSE-C key derived
 *     from that store's DEK (`keys.ts#litestreamKey`), written 0600 beside the
 *     store as `litestream.key`. Only box 2: `cache/` is rebuildable, and
 *     `journal/` and `spans/` are never backed up (`store/paths.ts#LAYOUT`).
 *   - **A host's own per-tenant databases**, only those its product names
 *     (`tenantDatabases`, below `replicaPrefix`), under that same store's key.
 *   - **The control databases** (`control/accounts.sqlite`, `control/oauth.sqlite`),
 *     to `r2://<bucket>/control/<name>/`, under the SSE-C key of a DEK kept for
 *     the pseudo-store `control`.
 *   - **Each DEK (the control key's too), ONCE, SEALED to the recovery key**
 *     (WB1, `keys.ts#RecoverySealer`), as its own object `keys/<storeId>.sealed`,
 *     written at sign-up and re-written only when the recovery key changes. The
 *     server can write it and never open it: a restart reads `keys/keys.sqlite`
 *     on the volume, and only `recover-keys`, given the offline private key,
 *     opens the bucket's copies after a volume is lost. So a leak of the
 *     environment (the R2 token included) and a copy of the bucket open nothing.
 *     No keys.sqlite backup, no volume-KEK backup, no daily copies: R2 object
 *     lock stays OFF for `keys/` (the runbook's bucket setting), so a delete is a
 *     delete. (`keys/<storeId>.wrapped`, the KEK-wrapped object from before WB1,
 *     is read while it is there and removed by `migrate-keys` and by a delete.)
 *
 * DELETE (`removeStore`), all of it at once: the store leaves the sidecar's
 * configuration (and the sidecar restarts), its key file goes, its key objects
 * go, and its whole replica prefix goes. Even a copy someone kept of the bucket
 * is ciphertext under a key that no longer exists anywhere but sealed in that
 * same copy, which only the offline recovery key opens.
 *
 * The sidecar's R2 credentials come from its environment (Litestream reads
 * `LITESTREAM_ACCESS_KEY_ID` / `LITESTREAM_SECRET_ACCESS_KEY`); the
 * configuration file holds no secret, only paths.
 */
import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import type { Stats } from "node:fs";
import { basename, dirname, join, relative, sep } from "node:path";

import { createHash } from "node:crypto";

import { openDb } from "../../src/core/store/db.js";
import { DATABASE_FILE } from "../../src/core/store/paths.js";
import type { ObjectStore } from "./egress.js";
import type { KeyStore, RecoverySealer } from "./keys.js";
import { KEK_ENV, LEGACY_KEY_NEEDS_RING, litestreamKey, sealedHeader } from "./keys.js";
import { STREAMED_WAL_PAGES, emptyWal, readsOnRight } from "./wal.js";
import { LITESTREAM_META, RESTORED_MARKER, STORE_ID, oldLitestreamMeta, settleLitestreamMeta, tenantDir } from "./tenants.js";

/** The pseudo-store whose DEK keys the control databases' backups. */
export const CONTROL_KEY_ID = "control";
export const CONTROL_DATABASES = ["accounts.sqlite", "oauth.sqlite"] as const;
/**
 * The control key a re-key is making (WB1, `migrate-keys`): a row in keys.sqlite
 * only, never in the bucket, until it is proven and becomes `control`.
 */
export const CONTROL_NEXT_ID = "control.next";
/** Where the control databases' replicas live by default: `control/<db>/`. A re-keyed control key's live at `control/<key id>/<db>/`. */
export const CONTROL_BASE = "control/";
export const controlBaseFor = (keyId: string): string => `control/${keyId}/`;
/** The refusal while a control re-key is half done. */
export const CONTROL_REKEY_PENDING =
  "a control re-key (migrate-keys) was cut short: keys/keys.sqlite holds the new control key, not yet proven. Stop the server and run migrate-keys again; it finishes it (docs/hosted/RUNBOOK.md, Write-only backups).";

/**
 * A SNAPSHOT EVERY 6 HOURS, KEPT 11 (2027-01-01; 12 and 12 before). What an account's erase leaves in the control database's
 * backup must be gone within 24 hours ("your account email is purged from backups within 24 hours"), and a chat's delete
 * within about two days of being asked for, a day of which is its hold.
 *
 * Litestream 0.5.17 removes the files from before an erase when it removes the first snapshot taken AFTER it. It looks only
 * when it takes snapshots, and removes one older than the keeping time once there is a newer one. So: at most 6 hours to
 * the first snapshot, and it goes at the second one after that, 12 hours later: 18 hours, and a chat's delete 42. ONE
 * SNAPSHOT MORE THAN AN HOUR LATE (Litestream down at its hour) makes that 24 and 48: it is under 11 hours old at the second
 * one after it, and waits for the third.
 *
 * NOT 12, WHICH LOOKS ROUNDER: the keeping time has to sit under two whole intervals. A snapshot is a little over or a little
 * under 12 hours old at that moment, whichever ran later that time, and at 12 the same file goes then or a whole interval
 * later, by chance. (At 12 and 12 that made the 24 hours up to 36: one was timed at 26.) And over one interval, so that the
 * snapshot before the newest is still there: a restore reaches back 5 to 12 hours, less by as much as a snapshot came late,
 * for a database in steady use. ONE NOBODY CHANGED FOR 11 HOURS has a single old snapshot, which goes as soon as a change
 * brings a new one: its way back can be gone at the next snapshot, or at the next start of Litestream.
 */
export const SNAPSHOT_HOURS = 6;
export const SNAPSHOT_KEPT_HOURS = 11;

/**
 * THE BACKUP LETS GO OF WHAT WAS ERASED, EVEN WHEN NOBODY COMES BACK (2027-01-01). Litestream 0.5.17 removes its small
 * files only below a snapshot that a newer one replaced (`db.go#EnforceSnapshotRetention`), and takes no new snapshot of a
 * database that didn't change. So in an account that went quiet after an erase, the files with the erased words in them
 * could stay for good (timed with `hosted/scripts/backup-let-go.ts`). One write, changing nothing, makes the next snapshot
 * due; it takes one in the interval AFTER the first snapshot since the erase.
 *
 * An hour under the interval (5 hours): less than one, so no interval is missed, whatever the phase or a late tick. Three: the second
 * covers an erase long after the store was opened, the third a write Litestream was away for.
 * Owed by every store that is opened (`accounts.ts#oweLetGo`), not per kind of erase: a night's cuts and a worker's are
 * then covered like a chat's delete, and a kind added later is too. A store opened for nothing costs three small snapshots.
 */
export const LET_GO_STEPS = 3;
export const LET_GO_EVERY_MS = (SNAPSHOT_HOURS - 1) * 60 * 60 * 1000;

/**
 * Litestream's metrics address: LOOPBACK ONLY, never a bare ":9090". Its
 * counters' labels name every database it replicates (each tenant's path), and a
 * bare port would listen on every interface, one platform port mapping away from
 * public. Read inside the container by `main.ts litestream-ops` (`litestream-ops.ts`).
 */
// Loopback is load-bearing: 0.5.17 also serves net/http/pprof (`/debug/pprof/*`) on this address.
export const METRICS_ADDR = "127.0.0.1:9090";

/**
 * The compaction levels, L1 to L3 (LS1, 2026-12-16). Litestream 0.5.17's
 * defaults are L1 30s, L2 5m, L3 1h (`compaction_level.go#DefaultCompactionLevels`);
 * L1 here is 5 minutes, L2 and L3 as they were. Sync (L0) stays at its 1 s
 * default, so the backup's lag is unchanged; L1 only merges L0's files later.
 * Syntax from 0.5.17's `cmd/litestream/main.go`: a top-level `levels:` list of
 * `interval:` mappings, L1 first. It REPLACES the defaults (Litestream's own
 * `main_test.go#TestConfig_Validate_CompactionLevels` gives two and gets two), so
 * all three are written: one alone would leave a single level.
 */
export const COMPACTION_LEVELS = ["5m", "5m", "1h"] as const;

/**
 * How often Litestream enforces L0 retention (LS1, 2026-12-16; 0.5.17's default 15s,
 * `store.go#DefaultL0RetentionCheckInterval`). Each check LISTs the replica's L1 and
 * then L0, per database, whatever the traffic (`db.go#EnforceL0RetentionByTime`): the
 * idle LIST load. At 5m that's 20 times fewer. It changes only when L0 files already
 * compacted into L1 are deleted, on idle databases (an active one also cleans L0 after
 * each L1 compaction, `db.go` ~L2916, two more LISTs per L1 tick); sync, compaction,
 * snapshots and restore points are untouched. Equal to L1's interval here: upstream
 * (`store.go` ~L69) wants it shorter for VFS read replicas, which hosted doesn't use.
 * `l0-retention-check-interval`, a Go duration (`cmd/litestream/main.go`, L292).
 * To roll back, set this to "15s" (the default) rather than deleting the line: the
 * `litestream-ops` estimate reads this constant.
 */
export const L0_RETENTION_CHECK = "5m";

/**
 * In the sidecar's configuration since 2027-01-01: written by a build that looks before each start (`lookBeforeStart`). The
 * file on disk without it says that the last Litestream here was started by an older build, whose restarts could damage a
 * copy, so every database is due one full copy (`Backups.writeConfig`): at the first start of this build, and again
 * after going back to an older one.
 */
const LOOKED_LINE = "# Every database here is looked at before each start (hosted/src/wal.ts).";

/** The lines both generated configurations start with after their comment: logging, metrics, levels, the L0 check, snapshots. */
function globalLines(): string[] {
  return [
    "logging:",
    "  stderr: true",
    `addr: ${JSON.stringify(METRICS_ADDR)}`,
    "levels:",
    ...COMPACTION_LEVELS.map((i) => `  - interval: ${i}`),
    `l0-retention-check-interval: ${L0_RETENTION_CHECK}`,
    "snapshot:",
    `  interval: ${SNAPSHOT_HOURS}h`,
    `  retention: ${SNAPSHOT_KEPT_HOURS}h`,
  ];
}

/** The store's DEK in the bucket, sealed to the recovery key (WB1). */
export const keyObject = (storeId: string): string => `keys/${storeId}.sealed`;
/** The store's DEK in the bucket as it was before WB1: wrapped under a `HOSTED_KEKS` KEK. Read while there; `migrate-keys` removes it. */
export const legacyKeyObject = (storeId: string): string => `keys/${storeId}.wrapped`;
/** A key object's store id (either form), or null for another name. */
export function keyObjectId(name: string): { id: string; legacy: boolean } | null {
  const m = /^keys\/([^/]+)\.(sealed|wrapped)$/.exec(name);
  return m === null ? null : { id: m[1]!, legacy: m[2] === "wrapped" };
}
/**
 * A DELETE'S TOMBSTONE in the bucket (the #653 review, M1): the store id and the
 * time, no PII, written BEFORE the key object goes. A control database restored
 * from before the delete (the sidecar was down when it ran) would bring the
 * account back active, with its email; start-up finds the tombstone and
 * finishes the delete instead. Removed with the account's tombstone rows
 * `RETENTION_MS` after the erase, once uploads are proven landing
 * (`app.ts#pruneRetention`; AR1, CONTRACT §31c).
 */
export const tombstoneObject = (storeId: string): string => `deleted/${storeId}`;
export const replicaPrefix = (storeId: string): string => `tenants/${storeId}/`;

/**
 * HOW MANY OF START-UP'S PER-STORE READS ARE IN FLIGHT AT ONCE (deploy gap C, 2026-12-21): the tombstone GET of
 * `tombstoned` and the key-object GETs of `ensureAll`. One at a time, they made the boot grow by a round trip or two per
 * account (seconds at a few dozen stores, on every deploy). 16 is a fixed bound, not one per store: R2 states no limit on object
 * reads through its S3 API (its stated limits are one write a second to the same key, which a read doesn't touch, bucket
 * management, the r2.dev endpoint and the account's REST API, none of them these calls), and 16 keeps the boot's own
 * sockets and memory small and fixed. Only READS run together: every write stays in the one serial pass it was in.
 */
export const STARTUP_READS_IN_FLIGHT = 16;

/** The bucket's key objects for an id (`Backups.bucketKey`): the sealed one, and the old `.wrapped` one read only when there is no sealed one. */
export interface BucketKey {
  readonly sealed: string | null;
  readonly legacy: string | null;
}

/** The bucket has a key object for this id, in either form. */
const hasKey = (k: BucketKey): boolean => k.sealed !== null || k.legacy !== null;

/** One read's outcome, kept at its index (`readsInOrder`). */
export type Settled<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: unknown };

/**
 * `read(item)` for every item, at most `bound` at once, LAUNCHED IN THE LIST'S ORDER, each outcome kept at its index.
 * Every read is awaited before this returns: nothing settles after it, and no rejection is left unhandled.
 *
 * After the first failure nothing new is launched (an unreachable bucket costs about one timeout, not one per
 * wave); the reads already in flight finish. Because launches go in order, every index below the lowest failing
 * one was launched and succeeded, so a caller that walks the results in order and throws at the first failure
 * throws the SAME error, at the SAME store, as the one-at-a-time loop did. Indices never launched are `undefined`,
 * and only ever sit past a failure. For reads only: a write here would happen out of order.
 */
export async function readsInOrder<I, T>(items: readonly I[], bound: number, read: (item: I) => Promise<T>): Promise<(Settled<T> | undefined)[]> {
  if (!Number.isInteger(bound) || bound < 1) throw new Error("readsInOrder: the bound is a whole number of at least 1");
  const out: (Settled<T> | undefined)[] = new Array<Settled<T> | undefined>(items.length).fill(undefined);
  let next = 0;
  let failed = false;
  const worker = async (): Promise<void> => {
    while (!failed && next < items.length) {
      const i = next++;
      try {
        out[i] = { ok: true, value: await read(items[i]!) };
      } catch (error) {
        out[i] = { ok: false, error };
        failed = true;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(bound, items.length) }, worker));
  return out;
}

/** The result at `i` of `readsInOrder`, or its error thrown (an index never launched is a bug: it can't be reached). */
function settledAt<T>(results: readonly (Settled<T> | undefined)[], i: number): T {
  const r = results[i];
  if (r === undefined) throw new Error("readsInOrder: a result read past a failure");
  if (!r.ok) throw r.error;
  return r.value;
}

/**
 * A HOST'S OWN PER-TENANT DATABASES (`AppBackupOptions.tenantDatabases`): a
 * product built on `createApp` that keeps a SQLite file of its own in each
 * tenant's dir (the living journal's `app/app.sqlite`) names it, relative to
 * that dir, and the same sidecar streams it:
 *
 *   - under the store's own SSE-C key (the same `litestream.key`);
 *   - to `tenants/<storeId>/host/<relative path>/`, INSIDE the store's replica
 *     prefix, so a delete's `deletePrefix(replicaPrefix(id))` takes it with
 *     nothing extra, `objectsLeft` counts it, and `recover-keys`' proof reads it
 *     under the same key. `host/` is a fixed segment that isn't 4-hex, so it
 *     never meets the store's own LTX levels (`tenants/<id>/<4 hex>/`);
 *   - its Litestream state in `<tenant>/litestream-meta-host/<relative path>`,
 *     never beside the file in the product's own folder.
 */
export const TENANT_DATABASES_BASE = "host";
export const TENANT_DATABASES_META = "litestream-meta-host";
export const tenantDatabasePrefix = (storeId: string, rel: string): string => `${replicaPrefix(storeId)}${TENANT_DATABASES_BASE}/${rel}/`;

/**
 * The host's list, checked: each a plain relative path under the tenant dir
 * (segments of letters, digits, `.`, `_`, `-`, none starting with `.`, so no
 * `..`, no absolute path, no hidden file), not one of hosted's own names in
 * that dir (`store/`, `config.json`, `restored.marker`, `litestream*`), no
 * repeat, and none inside another's path. Anything else throws, saying which.
 */
export function tenantDatabasePaths(list: readonly string[] | undefined): string[] {
  if (list === undefined) return [];
  const out: string[] = [];
  for (const rel of list) {
    const segs = typeof rel === "string" ? rel.split("/") : [];
    const plain = segs.length > 0 && segs.every((s) => /^[A-Za-z0-9_][A-Za-z0-9._-]*$/.test(s));
    if (!plain) throw new Error(`backup.tenantDatabases: ${JSON.stringify(rel)} isn't a plain path inside the tenant's dir (relative, no "..", no leading "/" or ".")`);
    // Case-insensitive throughout: macOS's file system is (a `Store/` is `store/` there).
    const lower = rel.toLowerCase();
    const first = segs[0]!.toLowerCase();
    if (first === "store" || first === "config.json" || first === RESTORED_MARKER || first.startsWith("litestream")) throw new Error(`backup.tenantDatabases: ${JSON.stringify(rel)} is hosted's own (store/, config.json, ${RESTORED_MARKER}, litestream*)`);
    if (lower.endsWith("-wal") || lower.endsWith("-shm") || lower.endsWith("-journal") || lower.endsWith(".restoring") || lower.includes(".pre-restore-")) throw new Error(`backup.tenantDatabases: ${JSON.stringify(rel)} names a database's side file, not a database`);
    for (const other of out) {
      const o = other.toLowerCase();
      if (o === lower || o.startsWith(`${lower}/`) || lower.startsWith(`${o}/`)) throw new Error(`backup.tenantDatabases: ${JSON.stringify(rel)} repeats or nests in ${JSON.stringify(other)}`);
    }
    out.push(rel);
  }
  return out;
}

/**
 * A HOST'S OWN SERVER-LEVEL DATABASES (`AppBackupOptions.serverDatabases`): a
 * product's SQLite files that belong to no one person (the living journal's
 * `journal/auth.sqlite`, `journal/subscriptions.sqlite`), named relative to
 * the data root. The same sidecar streams each, as the control databases are:
 *
 *   - under the CONTROL key's SSE-C key (`control/litestream.key`);
 *   - to `<control base>host/<relative path>/`: `control/host/<path>/` by
 *     default, `control/<key id>/host/<path>/` after a control re-key, so they
 *     follow control's key wherever it goes (`rekeyControl` moves and proves
 *     them with control's own). `host` is never a control database's name
 *     (`accounts.sqlite`, `oauth.sqlite`) and never a key id (22 base64url
 *     characters), so nothing of control's meets it;
 *   - their Litestream state in `<data root>/litestream-meta-server/<path>`,
 *     never beside the file in the product's own folder.
 *
 * Never deleted by an account delete: they are the server's, not a person's.
 */
export const SERVER_DATABASES_BASE = "host";
export const SERVER_DATABASES_META = "litestream-meta-server";
export const serverDatabasePrefix = (controlBase: string, rel: string): string => `${controlBase}${SERVER_DATABASES_BASE}/${rel}/`;

/** The data root's own entries a server database may never be in (first segment, lower case). */
const DATA_ROOT_OWN = ["control", "tenants", "keys", "scratch", "overrides", SERVER_DATABASES_META];
const dataRootOwn = (first: string): boolean =>
  DATA_ROOT_OWN.includes(first) || first.startsWith("control.") || first.startsWith("litestream") || first.startsWith("serving.");

/**
 * The host's server-level list, checked as `tenantDatabasePaths` checks its
 * own, against the data root: a plain relative path (no `..`, no leading `/`
 * or `.`), not in hosted's own entries there (`control/`, `control.aside-*`,
 * `tenants/`, `keys/`, `scratch/`, `overrides/`, `litestream*`,
 * `serving.heartbeat`), no side file, no repeat, none inside another.
 * Case-insensitive. Anything else throws, saying which.
 */
export function serverDatabasePaths(list: readonly string[] | undefined): string[] {
  if (list === undefined) return [];
  const out: string[] = [];
  for (const rel of list) {
    const segs = typeof rel === "string" ? rel.split("/") : [];
    const plain = segs.length > 0 && segs.every((s) => /^[A-Za-z0-9_][A-Za-z0-9._-]*$/.test(s));
    if (!plain) throw new Error(`backup.serverDatabases: ${JSON.stringify(rel)} isn't a plain path inside the data root (relative, no "..", no leading "/" or ".")`);
    const lower = rel.toLowerCase();
    if (dataRootOwn(segs[0]!.toLowerCase())) throw new Error(`backup.serverDatabases: ${JSON.stringify(rel)} is in hosted's own part of the data root (control/, tenants/, keys/, scratch/, overrides/, litestream*, serving.*)`);
    if (lower.endsWith("-wal") || lower.endsWith("-shm") || lower.endsWith("-journal") || lower.endsWith(".restoring") || lower.includes(".pre-restore-") || lower.includes(".rekey-proof")) throw new Error(`backup.serverDatabases: ${JSON.stringify(rel)} names a database's side file, not a database`);
    for (const other of out) {
      const o = other.toLowerCase();
      if (o === lower || o.startsWith(`${lower}/`) || lower.startsWith(`${o}/`)) throw new Error(`backup.serverDatabases: ${JSON.stringify(rel)} repeats or nests in ${JSON.stringify(other)}`);
    }
    out.push(rel);
  }
  return out;
}

/**
 * The real path of `file`'s nearest folder that exists, relative to `top`'s
 * real path ("" for `top` itself), or null: the file itself is a symlink, a
 * folder on the way is a dangling link, or it resolves outside `top`.
 */
function realInside(top: string, file: string): string | null {
  try {
    const root = realpathSync(top);
    if (lstatQuiet(file)?.isSymbolicLink() === true) return null;
    let d = dirname(file);
    while (lstatQuiet(d) === null) {
      if (d === top || dirname(d) === d) return null;
      d = dirname(d);
    }
    const real = realpathSync(d);
    if (real === root) return "";
    return real.startsWith(`${root}${sep}`) ? real.slice(root.length + 1) : null;
  } catch {
    return null;
  }
}

/**
 * Does this path stay in the product's part of the data root? Not itself a
 * link, its nearest existing folder resolving inside the data root and not
 * into hosted's own part of it (`journal/` a link to `control/`).
 */
export function serverPathInside(dataRoot: string, file: string): boolean {
  const real = realInside(dataRoot, file);
  if (real === null) return false;
  return real === "" || !dataRootOwn(real.split(sep)[0]!.toLowerCase());
}

/** The refusal when the bucket's control key is another DEK than this volume's. */
export const CONTROL_KEY_DIFFERS =
  "the bucket's control key is a different key from this volume's (keys/keys.sqlite): a start against another bucket (a wrong R2_BUCKET or R2_ENDPOINT, after keys/keys.sqlite was lost: by a build before R7, or before anyone had signed up) made this volume a new one. The way back: remove keys/ from the volume (rm -rf /data/keys on Railway), then, with the server stopped, run recover-keys --control-aside <new label> with the recovery private key, then deploy once with RESTORE_ON_BOOT=1 (docs/hosted/RUNBOOK.md, If a start refuses).";

/** A store that was opened before has no key on this volume and none in the bucket. */
export class StoreKeyMissing extends Error {
  constructor() {
    super("a store that was opened before has no key here and none in the bucket: it is not backed up until that is resolved");
    this.name = "StoreKeyMissing";
  }
}

/** The words for a key this volume doesn't have and the bucket has only sealed (WB1): the one case the private key is for. */
export const KEY_SEALED =
  "this volume has no key for it, and the bucket's copy is sealed to the recovery key, which the server never holds: run recover-keys with the recovery private key first (docs/hosted/RUNBOOK.md, Restore)";

/**
 * A store (or `control`) with no key on this volume whose key the bucket has,
 * sealed (WB1). Never minted over and never opened here: only `recover-keys`,
 * given the private key, brings it back.
 */
export class KeySealed extends Error {
  constructor() {
    super(KEY_SEALED);
    this.name = "KeySealed";
  }
}

/** One `litestream <args>` run, to its exit, or killed after `timeoutMs` (code 1): the restore command's seam (a stand-in binary in tests). */
export type LitestreamRun = (args: string[], opts?: { readonly timeoutMs?: number }) => Promise<{ code: number; stderr: string }>;

/** How long one restore that proves a control re-key may take: a small database's takes seconds, and one past this counts as not proven. */
export const REKEY_RESTORE_MS = 5 * 60_000;

/** The real runner: the binary, with only the given environment (the R2 credentials and PATH). */
export function litestreamRunner(binary: string, env: Record<string, string>): LitestreamRun {
  return (args, opts = {}) =>
    new Promise((done) => {
      let stderr = "";
      const child = spawn(binary, args, { stdio: ["ignore", "ignore", "pipe"], env, ...(opts.timeoutMs === undefined ? {} : { timeout: opts.timeoutMs, killSignal: "SIGKILL" as const }) });
      child.stderr.on("data", (d: Buffer) => {
        stderr = (stderr + d.toString("utf8")).slice(-4000);
      });
      child.once("error", (err) => done({ code: 127, stderr: err.message }));
      child.once("close", (code) => done({ code: code ?? 1, stderr }));
    });
}

export interface Sidecar {
  /** Running, or restarting on purpose (a reload): readiness. Absent ⇒ assumed up (a stub). */
  up?(): boolean;
  /**
   * Start, or restart with the configuration as it now is. Resolves once the
   * previous child has EXITED (its last upload done) and the new one started:
   * a delete waits on it before it removes the store's objects, or a final
   * sync from the old child could land in R2 after the prefix was cleared.
   */
  reload(): void | Promise<void>;
  /**
   * After a `reload`: rejects when the program couldn't be started at all (missing, not executable, no memory or
   * process for it). For the callers that must not go on without it: a server's start (`Backups#release`) and a
   * control re-key. A running server's reloads don't ask: there the launch is tried again. Absent ⇒ assumed started.
   */
  launched?(): Promise<void>;
  /** Run right before every launch (a reload, a try again after a crash or a failed launch), no Litestream running: `Backups` sets it (`lookBeforeStart`). */
  beforeStart?: (() => void) | undefined;
  stop(): Promise<void>;
}

export interface BackupsOptions {
  readonly dataRoot: string;
  readonly keys: KeyStore;
  readonly objects: ObjectStore;
  /** What every key object put in the bucket is sealed to (WB1; `HOSTED_RECOVERY_PUBKEY`). */
  readonly sealer: RecoverySealer;
  /** For the Litestream configuration. */
  readonly bucket: string;
  readonly endpoint: string;
  /** Null: no sidecar (tests, local runs). */
  readonly sidecar?: Sidecar | null;
  /** The store ids that are live now (from accounts), for `ensureAll`. */
  readonly liveStores: () => string[];
  /** Was this store ever opened (accounts' `opened_at`)? A store that was and has no key anywhere gets a new one only by `ensureAll`'s checks. Absent ⇒ never. */
  readonly openedBefore?: (storeId: string) => boolean;
  /**
   * Is this live store locked by a pending delete (R6)? It stays backed up and
   * its key is adopted from the bucket on a new volume, but `ensureAll` NEVER
   * gives it a new key: a store set to be erased is not re-keyed. Absent ⇒ never.
   */
  readonly locked?: (storeId: string) => boolean;
  /** When it was first opened (accounts' `opened_at`, ms), for `ensureAll`'s mint. Absent ⇒ unknown, and nothing is minted. */
  readonly openedAt?: (storeId: string) => number | null;
  /**
   * What `ensureAll` did with a store that lived and has no key anywhere: made
   * it one (`minted`, called right after the key exists, before its upload), or
   * why not. The app audits it and logs it by tag.
   */
  readonly onKeyless?: (storeId: string, outcome: "minted" | KeylessReason) => void;
  /** A host's own per-tenant databases, relative to each tenant's dir (`tenantDatabasePaths`). Absent: none, and the configuration is as before. */
  readonly tenantDatabases?: readonly string[];
  /**
   * A host database `restore --force` moved aside (`set-aside`), or one whose
   * folder resolves outside its tenant's dir and so is neither streamed nor
   * restored (`outside`). The app audits and logs it by tag.
   */
  readonly onHostDatabase?: (storeId: string, what: "set-aside" | "outside") => void;
  /** A host's own server-level databases, relative to the data root (`serverDatabasePaths`). Absent: none, and the configuration is as before. */
  readonly serverDatabases?: readonly string[];
  /**
   * A server database a forced control restore moved aside (`set-aside`), or
   * one whose folder resolves outside the data root, or into hosted's own part
   * of it (a symlink), and so is neither streamed nor restored (`outside`).
   */
  readonly onServerDatabase?: (rel: string, what: "set-aside" | "outside") => void;
  /** A database left out of a start of the sidecar (`lookBeforeStart`), by its store's id, or `control` for the server's own. The app logs it by tag. */
  readonly onLeftOut?: (storeId: string, what: "waits" | "back") => void;
  /** How long after that it is tried again (`LEFT_OUT_RETRY_MS`; tests shorten it). */
  readonly leftOutRetryMs?: number;
  /** How often one still left out is said again (`LEFT_OUT_SAY_MS`; tests shorten it). */
  readonly leftOutSayMs?: number;
  /** How many of start-up's per-store reads run at once (`STARTUP_READS_IN_FLIGHT` when absent; tests set it). */
  readonly startupReadsInFlight?: number;
}

/**
 * WHY A STORE THAT LIVED WITH NO KEY ANYWHERE WAS NOT GIVEN ONE (R5), each a
 * condition of the mint that failed. A fixed vocabulary: it goes into the log
 * and the audit, never free text.
 *
 *   - `no-database`: its database isn't on this volume (it waits for a restore);
 *   - `replica-in-bucket`: the bucket holds replica objects of it, under a key
 *     that is gone (a new key would bury them);
 *   - `tombstone`: the bucket has its tombstone (it was deleted);
 *   - `bucket-unproven`: the bucket had no control key before this start, so it
 *     isn't proven to be this volume's (a new or a different bucket);
 *   - `keys-newer`: this volume's `keys.sqlite` was made after the store was
 *     first opened (it was rebuilt), so a key of it may have existed before;
 *   - `bucket-unreadable`: a check's request to the bucket failed;
 *   - `locked` (R6): its account is set to be deleted. A store set to be erased
 *     is never re-keyed; it is checked BEFORE `ensureStore`, so it never reaches
 *     the mint (`ensureAll`).
 *   - `sealed` (WB1): not a store with no key anywhere: the bucket has its key,
 *     sealed to the recovery key, and this volume doesn't (`keys.sqlite` was
 *     lost). Never minted over; `recover-keys` brings it back.
 */
export type KeylessReason = "no-database" | "replica-in-bucket" | "tombstone" | "bucket-unproven" | "keys-newer" | "bucket-unreadable" | "locked" | "sealed";
export const KEYLESS_REASONS: readonly KeylessReason[] = ["no-database", "replica-in-bucket", "tombstone", "bucket-unproven", "keys-newer", "bucket-unreadable", "locked", "sealed"];

/**
 * A database's rows, as one digest (the control re-key's proof): every table's
 * rows, in a stable order. Two files with the same rows give the same digest,
 * whatever their pages look like.
 */
export function databaseDigest(path: string): string {
  const db = openDb(path);
  try {
    const h = createHash("sha256");
    const tables = db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name");
    const plain = (_k: string, v: unknown): unknown => (typeof v === "bigint" ? `${v.toString()}n` : v instanceof Uint8Array ? Buffer.from(v).toString("base64") : v);
    for (const { name } of tables) {
      h.update(`table ${name}\n`);
      const rows = db.all(`SELECT * FROM "${name.replace(/"/g, '""')}"`).map((r) => JSON.stringify(r, plain)).sort();
      for (const r of rows) h.update(`${r}\n`);
    }
    return h.digest("hex");
  } finally {
    db.close();
  }
}

/**
 * One committed write that changes nothing: the header's `user_version`, set to what it is. Litestream sees a change, so it
 * ships one and its next snapshot is due (the re-key's proof; `Backups.letGo`). No row and no table of the store's moves,
 * and no other connection has to read its schema again. Throws when the database is locked past the wait.
 */
function touchDatabase(path: string, busyTimeoutMs?: number): void {
  const db = openDb(path, { wal: true, walPages: STREAMED_WAL_PAGES, ...(busyTimeoutMs === undefined ? {} : { busyTimeoutMs }) });
  try {
    db.transaction(() => {
      const v = db.get<{ user_version: number }>("PRAGMA user_version")?.user_version ?? 0;
      db.exec(`PRAGMA user_version = ${String(v)}`);
    });
  } finally {
    db.close();
  }
}

/** How long a let-go write waits for a store's lock (a worker's, mostly): it blocks the server's one loop, and the next tick tries again. */
const LET_GO_BUSY_MS = 100;

/** How often a database left out of the sidecar is tried again. */
export const LEFT_OUT_RETRY_MS = 15_000;
/** How often one that stays left out is said again in the log. */
const LEFT_OUT_SAY_MS = 3_600_000;

/** `lstat`, or null when nothing (not even a dangling link) is there. */
function lstatQuiet(path: string): Stats | null {
  try {
    return lstatSync(path);
  } catch {
    return null;
  }
}

function yamlString(s: string): string {
  return JSON.stringify(s); // a JSON string is a valid YAML double-quoted scalar
}

export class Backups {
  readonly configPath: string;
  private readonly opts: BackupsOptions;
  /** The host's own per-tenant databases, checked (`tenantDatabasePaths`). */
  readonly tenantDatabases: readonly string[];

  /** The host's own server-level databases, checked (`serverDatabasePaths`). */
  readonly serverDatabases: readonly string[];

  constructor(opts: BackupsOptions) {
    this.tenantDatabases = tenantDatabasePaths(opts.tenantDatabases);
    this.serverDatabases = serverDatabasePaths(opts.serverDatabases);
    this.opts = opts;
    this.configPath = join(opts.dataRoot, "litestream.yml");
    if (opts.sidecar != null) opts.sidecar.beforeStart = () => this.lookBeforeStart();
  }

  private tenantsRoot(): string {
    return join(this.opts.dataRoot, "tenants");
  }

  private keyFile(storeId: string): string {
    if (storeId === CONTROL_NEXT_ID) return join(this.opts.dataRoot, "control", "litestream.next.key");
    return storeId === CONTROL_KEY_ID ? join(this.opts.dataRoot, "control", "litestream.key") : join(tenantDir(this.tenantsRoot(), storeId), "litestream.key");
  }

  /** Does the key file hold exactly this key's SSE-C key? False when it is missing, or another key's. */
  private async keyFileCurrent(storeId: string): Promise<boolean> {
    const file = this.keyFile(storeId);
    if (!existsSync(file)) return false;
    const dek = await this.opts.keys.dek(storeId);
    try {
      return readFileSync(file, "utf8").trim() === litestreamKey(dek);
    } finally {
      dek.fill(0);
    }
  }

  /**
   * EVERY KEY FILE AGREES WITH keys.sqlite before Litestream starts (the #768
   * delta review): each key's file rewritten when it is missing or another
   * key's, whatever crash left it so. Returns how many were written.
   */
  async syncKeyFiles(): Promise<number> {
    let n = 0;
    for (const id of this.opts.keys.storeIds()) {
      if (id !== CONTROL_KEY_ID && !STORE_ID.test(id)) continue;
      if (await this.keyFileCurrent(id)) continue;
      await this.writeKeyFile(id);
      n += 1;
    }
    return n;
  }

  /** Where the control databases' replicas live now: `control/`, or a re-keyed control key's `control/<key id>/`. */
  controlBase(): string {
    return this.opts.keys.replicaBase(CONTROL_KEY_ID) ?? CONTROL_BASE;
  }

  /** One control database's replica prefix, as listed (`control/accounts.sqlite/`, or under the re-keyed base). */
  controlPrefix(db: (typeof CONTROL_DATABASES)[number]): string {
    return `${this.controlBase()}${db}/`;
  }

  /** Write the store's SSE-C key file (0600) from its DEK. */
  private async writeKeyFile(storeId: string): Promise<void> {
    const dek = await this.opts.keys.dek(storeId);
    const file = this.keyFile(storeId);
    mkdirSync(join(file, ".."), { recursive: true, mode: 0o700 });
    writeFileSync(file, `${litestreamKey(dek)}\n`, { mode: 0o600 });
    chmodSync(file, 0o600);
    dek.fill(0);
  }

  /**
   * Make sure a store is backed up: it has a DEK (made now if not), its key
   * file, its one wrapped-key object, and a place in the sidecar's
   * configuration. Idempotent — sign-up calls it, and so does start-up for
   * every live store, so a step that failed once is finished later.
   */
  async ensureStore(storeId: string, opts: { reload?: boolean } = {}): Promise<void> {
    this.ensuring.add(storeId);
    try {
      await this.ensureStoreFrom(storeId, opts, () => this.bucketKey(storeId));
    } finally {
      this.ensuring.delete(storeId);
    }
  }

  /** Stores whose set-up is under way (`ensureStore`): `finishSetups` leaves them to it. */
  private readonly ensuring = new Set<string>();
  /** One pass of `finishSetups` at a time: a slow bucket can outlast the timer. */
  private finishing = false;

  /**
   * `ensureStore`, with the bucket's key objects read by `remoteKey` (`ensureAll` hands in the GET it made ahead,
   * deploy gap C; everyone else reads it here). For `ensureAll` the GET itself now runs BEFORE this id check (in the
   * read-ahead); only its USE comes after it, so a bad id still throws "not a store id" first and a read that failed
   * throws where the GET used to. The early GET of a bad id is harmless: it is a read, and the object store refuses
   * a key with `..` or a leading `/` (`objectKey`) before any request.
   */
  private async ensureStoreFrom(storeId: string, opts: { reload?: boolean }, remoteKey: () => Promise<BucketKey>): Promise<void> {
    if (storeId !== CONTROL_KEY_ID && !STORE_ID.test(storeId)) throw new Error("not a store id");
    // THE BUCKET'S KEY IS NEVER OVERWRITTEN BY A NEW ONE (OL2b). `keys.sqlite`
    // is not replicated, so on a new volume (or after losing that file) a store
    // has no key here while its backup in R2 is encrypted under the key in its
    // key object. Minting a fresh DEK and putting it over that object would make
    // every byte of the backup unreadable, for good. So a new key is made only
    // when neither side has one, and when both have one the bucket's must be the
    // same DEK before anything is put.
    //
    // WB1: the bucket's copy is SEALED to the recovery key, and this server can
    // never open it. With no key here and a sealed one there, it refuses
    // (`KeySealed`): only `recover-keys`, given the private key, brings it back.
    // "The same DEK" is read off the sealed value's key id, without opening it.
    // A key object from before WB1 (`.wrapped`, under HOSTED_KEKS) is still
    // adopted while the ring can open it (`KeyStore.adopt`).
    const remote = await remoteKey();
    let wrapped = this.opts.keys.wrapped(storeId);
    let adopted = false;
    // The one exception (the #768 review, M2's follow-on): a store never opened,
    // with NO replica in the bucket. Nothing is encrypted under the bucket's key,
    // so `recover-keys` couldn't prove it (and doesn't adopt it), and a new key
    // buries nothing: it is made, and its sealed object is put over the old one.
    // A forged key object can't then set this store's future backups' key.
    let unproven = false;
    if (wrapped === null && remote.sealed !== null) {
      unproven = storeId !== CONTROL_KEY_ID && this.opts.openedBefore?.(storeId) !== true && (await this.opts.objects.list(replicaPrefix(storeId))).length === 0;
      if (!unproven) throw new KeySealed();
    }
    if (wrapped === null && remote.legacy !== null) {
      adopted = await this.opts.keys.adopt(storeId, await this.readable(storeId, remote.legacy));
      wrapped = this.opts.keys.wrapped(storeId);
      // A control key from before WB1: an env leak could have opened it, so migrate-keys re-keys it (HIGH 1).
      if (storeId === CONTROL_KEY_ID) this.opts.keys.recordFact("control-rekey-due");
    }
    if (wrapped === null && storeId !== CONTROL_KEY_ID && this.opts.openedBefore?.(storeId) === true) {
      // A store that lived, with no key here and none in the bucket: its key may
      // have been lost, and a new one would hide that and make any copy of it
      // unreadable. Never minted here (sign-up, a first open, a restore): only
      // `ensureAll` at start-up mints one, after checking nothing can be buried.
      throw new StoreKeyMissing();
    }
    if (wrapped === null) await this.opts.keys.create(storeId);
    const mine = (await this.opts.keys.keyId(storeId))!;
    const differs = (): Error =>
      // The control key, said as such (the #658 review): after a start against
      // a wrong, empty bucket made this volume a new one, "a different key for
      // that store" misleads. The RUNBOOK's way back is named.
      storeId === CONTROL_KEY_ID ? new Error(CONTROL_KEY_DIFFERS) : new Error("a different key for that store is already here");
    if (unproven) {
      await this.opts.objects.put(keyObject(storeId), await this.opts.keys.sealed(storeId, this.opts.sealer));
    } else if (remote.sealed !== null) {
      const header = sealedHeader(remote.sealed);
      if (header === null) throw new Error("a store's key object in the bucket (keys/<id>.sealed) isn't one this server wrote: nothing was put over it. Tell the coordinator.");
      if (header.keyId !== mine) throw differs();
      // A new recovery key (HOSTED_RECOVERY_PUBKEY changed): sealed again to it.
      if (header.fingerprint !== this.opts.sealer.fingerprint) await this.opts.objects.put(keyObject(storeId), await this.opts.keys.sealed(storeId, this.opts.sealer));
    } else {
      // Before WB1's object exists: an old `.wrapped` beside it must be this DEK too.
      if (remote.legacy !== null && !adopted) {
        try {
          await this.opts.keys.adopt(storeId, await this.readable(storeId, remote.legacy)); // throws on a different DEK
        } catch (err) {
          if (err instanceof Error && err.message === "a different key for that store is already here") throw differs();
          throw err;
        }
      }
      await this.opts.objects.put(keyObject(storeId), await this.opts.keys.sealed(storeId, this.opts.sealer));
    }
    // The key file is the KEY'S, whatever is there (the #768 delta review): a file left by a key that is gone, or by a crash
    // between a key's change and its file's, would put the replica under an SSE-C key keys.sqlite doesn't hold. After the
    // bucket's checks: a key the bucket says is another one's never gets its file written.
    if (!(await this.keyFileCurrent(storeId))) await this.writeKeyFile(storeId);
    if (opts.reload !== false) await this.reload();
  }

  /**
   * SET-UPS LEFT UNFINISHED, FINISHED: every live store with a key and no key file (`config` leaves it out: it is not
   * backed up) gets `ensureStore`'s steps again, with all its checks, unless its set-up is under way or it is paused.
   * One that fails doesn't stop the others. Then `refresh`: a store that has its file and isn't in the configuration
   * (a step after the file failed) goes in too. The ids finished and failed.
   */
  async finishSetups(): Promise<{ finished: string[]; failed: string[] }> {
    const finished: string[] = [];
    const failed: string[] = [];
    if (!this.released || this.held || this.finishing) return { finished, failed };
    this.finishing = true;
    try {
      await this.finishEach(finished, failed);
      await this.refresh();
    } finally {
      this.finishing = false;
    }
    return { finished, failed };
  }

  private async finishEach(finished: string[], failed: string[]): Promise<void> {
    for (const id of this.opts.liveStores()) {
      if (this.opts.keys.wrapped(id) === null || existsSync(this.keyFile(id)) || this.ensuring.has(id) || this.paused.has(id)) continue;
      try {
        await this.ensureStoreFrom(id, { reload: false }, async () => {
          const remote = await this.bucketKey(id);
          // Its account was deleted while the bucket answered: never a new key for it.
          if (this.opts.keys.wrapped(id) === null) throw new StoreKeyMissing();
          return remote;
        });
        finished.push(id);
      } catch {
        if (this.opts.keys.wrapped(id) !== null) failed.push(id);
        // Deleted while its key object was on its way: the delete looked before it landed, so it goes here.
        else await this.opts.objects.delete(keyObject(id)).catch(() => undefined);
      }
    }
  }

  /**
   * The bucket's key objects for an id: the sealed one (WB1), and the old
   * `.wrapped` one, read only when there is no sealed one (a bucket from before
   * `migrate-keys`).
   */
  async bucketKey(storeId: string): Promise<BucketKey> {
    const sealed = await this.opts.objects.get(keyObject(storeId));
    if (sealed !== null) return { sealed, legacy: null };
    return { sealed: null, legacy: await this.opts.objects.get(legacyKeyObject(storeId)) };
  }

  /** The bucket has a key object for this id, in either form. */
  async inBucket(storeId: string): Promise<boolean> {
    return hasKey(await this.bucketKey(storeId));
  }

  /** An old `.wrapped` key object, checked to open under the ring for this store (a refusal that says what to do, never a key). */
  private async readable(storeId: string, remote: string): Promise<string> {
    try {
      (await this.opts.keys.unwrapForCheck(storeId, remote)).fill(0);
    } catch {
      throw new Error(`a store's key object in the bucket (keys/<id>.wrapped, from before WB1) doesn't open: ${LEGACY_KEY_NEEDS_RING}.`);
    }
    return remote;
  }

  /**
   * Start-up: every wrapped DEK must open with the ring as it is now (a KEK
   * version dropped before a rewrap finished would otherwise go unnoticed until
   * a restore), then the control key and every live store, then one reload.
   *
   * A STORE THAT LIVED WITH NO KEY ANYWHERE gets one here, and only here, when
   * nothing a new key could bury exists (R5; `mintRefusal`). It runs only at
   * start-up, before any sidecar (`hold`), so no replica of it can appear
   * between the checks and the mint. Anything else is left out of the backups
   * (and said so), never allowed to stop every other person's start.
   */
  async ensureAll(opts: { reload?: boolean } = {}): Promise<{ keyless: number; minted: number }> {
    if (this.opts.keys.wrapped(CONTROL_NEXT_ID) !== null) throw new Error(CONTROL_REKEY_PENDING);
    const unreadable = await this.opts.keys.unreadable();
    if (unreadable.length > 0) throw new Error(`${String(unreadable.length)} wrapped store keys in keys/keys.sqlite don't open: keys/volume.kek is missing or not this volume's, or they are under ${KEK_ENV} and the environment no longer has that ring (set ${KEK_ENV} back as it was and run migrate-keys; docs/hosted/RUNBOOK.md, Write-only backups).`);
    // (f) THE BUCKET IS THIS VOLUME'S: it held the control key BEFORE this start.
    // Read before `ensureStore(control)`, which puts the local key into a bucket
    // that has none; past it, the bucket's key was adopted (a new volume) or
    // proven the same DEK as this volume's (a different one throws).
    const bucketProven = await this.inBucket(CONTROL_KEY_ID);
    await this.ensureStore(CONTROL_KEY_ID, { reload: false });
    // A re-key cut short after its switch: its old control replicas (under the old key) never linger past a start.
    await this.dropOldControlReplicas();
    // The control key is in this bucket now (adopted, proven or put): a later
    // start beside a bucket without it is no longer "a turn-on cut short" (R7).
    this.opts.keys.recordFact("control-key-in-bucket");
    let keyless = 0;
    let minted = 0;
    // THE BUCKET'S KEY OBJECTS FOR EVERY LIVE STORE, READ AHEAD, `startupReadsInFlight` at once (deploy gap C).
    // Only these GETs run together, and only after every global step above. Everything that decides or writes
    // (keys.sqlite, key files, PUTs, the mint and its checks, `onKeyless`) stays in the one pass below, in this
    // order, consuming each store's read where its GET used to be. Reading ahead is the same as reading then
    // because nothing writes a store's key objects in between: the sidecar is held (`hold`, it never writes
    // `keys/` anyway), the server isn't listening yet, and this pass writes only the key objects of the store it
    // is on, after that store's read was consumed. A read that failed throws at that store, as before: the stores
    // before it were done, none after it is touched (the reads past it are only reads).
    const ids = this.opts.liveStores();
    const remotes = await readsInOrder(ids, this.readsInFlight, (id) => this.bucketKey(id));
    for (const [i, id] of ids.entries()) {
      const remoteKey = async (): Promise<BucketKey> => settledAt(remotes, i);
      // A locked store (a delete pending) with no key here and none in the
      // bucket is never handed to `ensureStore`, which would make one: it is
      // counted keyless and left as it is until its erase or its keep (R6).
      if (this.opts.locked?.(id) === true && this.opts.keys.wrapped(id) === null && !hasKey(await remoteKey())) {
        keyless += 1;
        this.opts.onKeyless?.(id, "locked");
        continue;
      }
      try {
        await this.ensureStoreFrom(id, { reload: false }, remoteKey);
      } catch (err) {
        if (err instanceof KeySealed) {
          // Its key is in the bucket, sealed, and not here: never minted over, and
          // left out of the backups until `recover-keys` (WB1). Everyone else starts.
          keyless += 1;
          this.opts.onKeyless?.(id, "sealed");
          continue;
        }
        if (!(err instanceof StoreKeyMissing)) throw err;
        const refusal = await this.mintRefusal(id, bucketProven);
        if (refusal !== null) {
          keyless += 1;
          this.opts.onKeyless?.(id, refusal);
          continue;
        }
        // The key file is written whatever is there: one left from a key that is
        // gone would put the replica under an SSE-C key nobody holds.
        await this.opts.keys.create(id);
        await this.writeKeyFile(id);
        this.opts.onKeyless?.(id, "minted");
        await this.ensureStore(id, { reload: false }); // the key object's one upload
        minted += 1;
      }
    }
    if (opts.reload !== false) await this.reload();
    return { keyless, minted };
  }

  /**
   * THE MINT'S CONDITIONS (R5; the #655 review's list), for a store that
   * `ensureStore` found with no key here (a) and none in the bucket, by a GET
   * that answered "no such key" and didn't throw (b). Null when every one holds:
   *
   *   (e) its database file is here: live, and unbacked;
   *   (c) the bucket's LIST of its replica prefix answered, and empty;
   *   (d) the bucket has no tombstone for it;
   *   (f) the bucket held the control key before this start;
   *   (f2) this volume's control key is older than the store's first open, so
   *        `keys.sqlite` wasn't rebuilt since it lived (a lost `keys.sqlite`
   *        pointed at a new bucket for two starts would pass (f) on the second).
   *
   * Every key a store can have is made or adopted in `keys.sqlite`, and every
   * replica of it is written under one: so with (a)–(f2), no copy of it anywhere
   * is under a key that is gone, and a new key buries nothing.
   *
   * A STORE OPENED BEFORE BACKUPS WERE TURNED ON (R7; `keys.sqlite`'s
   * `backups-turned-on`, written by the NEW_BUCKET start of a volume that ran
   * with BACKUPS=off) has (f) and (f2) waived, at that start and every later
   * one: it never had a key anywhere, and both checks are newer than it by
   * construction. (c), (d) and (e) still hold it back. The fact lives in
   * `keys.sqlite`, so a volume that lost that file loses the waiver with it.
   */
  private async mintRefusal(storeId: string, bucketProven: boolean): Promise<KeylessReason | null> {
    if (this.opts.keys.wrapped(storeId) !== null) throw new Error("a store with a key here reached the mint"); // (a): ensureStore's invariant
    if (!existsSync(this.dbPaths(storeId)[0]!)) return "no-database";
    try {
      if ((await this.opts.objects.list(replicaPrefix(storeId))).length > 0) return "replica-in-bucket";
      if ((await this.opts.objects.get(tombstoneObject(storeId))) !== null) return "tombstone";
    } catch {
      return "bucket-unreadable";
    }
    const opened = this.opts.openedAt?.(storeId) ?? null;
    const turnedOn = this.opts.keys.fact("backups-turned-on");
    // `<=`: the start's own heal marks a store from before `opened_at` just before the fact, maybe in the same
    // millisecond (the #661 re-check, P7); nothing else opens a store then (the server doesn't listen yet).
    if (turnedOn !== null && opened !== null && opened <= turnedOn) return null;
    if (!bucketProven) return "bucket-unproven";
    const keysMade = this.opts.keys.createdAt(CONTROL_KEY_ID);
    if (keysMade === null || opened === null || keysMade >= opened) return "keys-newer"; // equal refuses too (the #658 review)
    return null;
  }

  /**
   * Is the bucket's sealed object for this id right: there, sealed to the
   * current recovery key, and naming this volume's DEK? "different" when it
   * names another DEK (never overwritten); "missing" or "stale" when a seal of
   * the key here belongs there. Null: no key here.
   */
  async sealedState(storeId: string): Promise<"ok" | "missing" | "stale" | "different" | null> {
    const mine = await this.opts.keys.keyId(storeId);
    if (mine === null) return null;
    const remote = await this.opts.objects.get(keyObject(storeId));
    if (remote === null) return "missing";
    const header = sealedHeader(remote);
    if (header === null || header.keyId !== mine) return "different";
    return header.fingerprint === this.opts.sealer.fingerprint ? "ok" : "stale";
  }

  /**
   * Every live store's (and the control key's) sealed object made right
   * (`sealedState`): put where missing or sealed to an older recovery key.
   * Never over one that names another DEK (counted in `different`). Returns
   * how many were put; `dryRun` counts them and puts nothing.
   */
  async syncKeyObjects(opts: { dryRun?: boolean } = {}): Promise<{ put: number; different: string[] }> {
    let put = 0;
    const different: string[] = [];
    for (const id of [CONTROL_KEY_ID, ...this.opts.liveStores()]) {
      const state = await this.sealedState(id);
      if (state === null || state === "ok") continue;
      if (state === "different") {
        different.push(id);
        continue;
      }
      if (opts.dryRun !== true) await this.opts.objects.put(keyObject(id), await this.opts.keys.sealed(id, this.opts.sealer));
      put += 1;
    }
    return { put, different };
  }

  /** Is a control re-key due (or half done)? Due: the control key was once under HOSTED_KEKS and still lives at the default base. */
  controlRekeyDue(): boolean {
    if (this.opts.keys.wrapped(CONTROL_NEXT_ID) !== null) return true;
    return this.opts.keys.fact("control-rekey-due") !== null && this.opts.keys.replicaBase(CONTROL_KEY_ID) === null;
  }

  /**
   * THE CONTROL RE-KEY (WB1; the #768 review's HIGH 1). A control key that was
   * ever under `HOSTED_KEKS` stays openable by an old environment and an old copy
   * of `keys/control.wrapped`, and so does its SSE-C key: every control snapshot,
   * past and future (every person's email, the OAuth rows). So control gets a NEW
   * DEK and new replicas, with the server stopped:
   *
   *   1. the new key, `control.next`, in keys.sqlite only (a run again reuses it);
   *   2. the control databases replicated under it to `control/<its key id>/`,
   *      once Litestream's local state for them is cleared, by a Litestream of
   *      the re-key's own (`rekeyConfig`); unless that base already PROVES
   *      (a run cut short after this step);
   *   3. PROVEN: each database restored from the new base, under the new key, to
   *      a scratch file whose rows equal the live file's. Not proven: nothing
   *      switched, the old replicas and key untouched; a run again starts here;
   *   4. the switch: `keys/control.sealed` sealed to the new key FIRST (a volume
   *      lost now restores the new replicas), then keys.sqlite in one write
   *      (`promote`: control's row the new key, its `created_at` kept for R5's
   *      (f2), its base the new one), then its key file;
   *   5. the old replicas (`control/<db>/`) deleted (`dropOldControlReplicas`).
   *
   * R7's facts are untouched: the control key object stays in the bucket the
   * whole time (`bucketProven`, `control-key-in-bucket`). A start while step 1-4
   * is unfinished refuses (`CONTROL_REKEY_PENDING`). Returns what it did.
   */
  async rekeyControl(o: { sidecar: (configPath: string) => Sidecar; run: LitestreamRun; proveMs?: number; restoreMs?: number }): Promise<"done" | "not-due"> {
    if (!this.controlRekeyDue()) return "not-due";
    const paths = this.dbPaths(CONTROL_KEY_ID);
    for (const p of paths) if (!existsSync(p)) throw new Error("a control re-key needs both control databases on this volume: restore them first");
    // A server database missing here whose replica is at the old base would lose that replica with the old base (step 5).
    if ((await this.serverMissingWithReplica()).length > 0) throw new Error("a control re-key needs the server databases the bucket has on this volume too: restore control first (restore control brings back the missing ones)");
    // A server database's replica this run doesn't name (HOSTED_SERVER_DATABASES unset here, or another list) would be
    // deleted with the old base without being carried: refused, so nothing is lost.
    const named = this.serverDatabases.map((rel) => serverDatabasePrefix(this.controlBase(), rel));
    if ((await this.opts.objects.list(`${this.controlBase()}${SERVER_DATABASES_BASE}/`)).some((k) => !named.some((p) => k.startsWith(p)))) {
      throw new Error("the bucket has a server database's replica under control that this run doesn't name: run migrate-keys again with the same HOSTED_SERVER_DATABASES the server has (the control re-key did not start)");
    }
    // A listed one with a replica that the re-key wouldn't carry (its file a link, dangling or not; its folder resolving
    // outside the data root or into hosted's own part): its only backup would go with the old base. Refused too.
    const carried = new Set(this.rekeyServer());
    for (const rel of this.serverDatabases) {
      if (carried.has(rel)) continue;
      if ((await this.opts.objects.list(serverDatabasePrefix(this.controlBase(), rel))).length > 0) {
        throw new Error(`the bucket has a replica of the server database ${rel}, and the re-key can't carry it (its file here is a link, or its folder resolves outside the data root): put the real file in place (restore control), then run migrate-keys again (the control re-key did not start)`);
      }
    }
    if (this.opts.keys.wrapped(CONTROL_NEXT_ID) === null) await this.opts.keys.create(CONTROL_NEXT_ID);
    const base = controlBaseFor((await this.opts.keys.keyId(CONTROL_NEXT_ID))!);
    const yml = join(this.opts.dataRoot, "litestream.rekey.yml");
    await this.writeKeyFile(CONTROL_NEXT_ID);
    writeFileSync(yml, this.rekeyConfig(base), { mode: 0o600 });
    try {
      if (!(await this.rekeyProven(base, yml, o.run, o.restoreMs))) {
        // Whatever is at the new base is unproven: it goes, and Litestream starts a fresh snapshot there.
        for (const db of CONTROL_DATABASES) await this.opts.objects.deletePrefix(`${base}${db}/`);
        for (const p of paths) rmSync(join(dirname(p), `.${basename(p)}-litestream`), { recursive: true, force: true });
        await this.opts.objects.deletePrefix(`${base}${SERVER_DATABASES_BASE}/`);
        for (const rel of this.rekeyServer()) rmSync(this.serverDatabaseMeta(rel), { recursive: true, force: true });
        const sidecar = o.sidecar(yml);
        await sidecar.reload();
        let proven = false;
        try {
          await sidecar.launched?.();
          // A write to each, so even a Litestream that ships only on change has one to ship.
          for (const p of [...paths, ...this.rekeyServer().map((rel) => this.serverPath(rel))]) touchDatabase(p);
          const until = Date.now() + (o.proveMs ?? 120_000);
          while (!proven && Date.now() < until) {
            await new Promise((r) => setTimeout(r, 1000));
            proven = await this.rekeyProven(base, yml, o.run, o.restoreMs);
          }
        } finally {
          await sidecar.stop();
        }
        if (!proven) throw new Error("the control re-key's new snapshot didn't prove (restored, it didn't equal the control databases here) within the time: nothing was switched, the old control key and replicas are as they were. Run migrate-keys again");
      }
      const next = await this.opts.keys.dek(CONTROL_NEXT_ID);
      try {
        await this.opts.objects.put(keyObject(CONTROL_KEY_ID), this.opts.sealer.seal(next, CONTROL_KEY_ID));
      } finally {
        next.fill(0);
      }
      // The old SSE-C key file goes FIRST (the #768 delta review's HIGH): a crash after the switch then leaves no file,
      // and the next start writes it from the new key, never Litestream shipping new control data under the old one.
      rmSync(this.keyFile(CONTROL_KEY_ID), { force: true });
      await this.opts.keys.promote(CONTROL_NEXT_ID, CONTROL_KEY_ID, base);
      await this.writeKeyFile(CONTROL_KEY_ID);
    } finally {
      rmSync(yml, { force: true });
      rmSync(this.keyFile(CONTROL_NEXT_ID), { force: true });
    }
    await this.dropOldControlReplicas();
    return "done";
  }

  /**
   * BACKING OUT OF A RE-KEY THAT WON'T FINISH (`migrate-keys
   * --abort-control-rekey`; the #768 delta review): while `control.next` is
   * pending, the old control key is still this volume's, and its replicas are
   * where they were. So: the bucket's control key object sealed to the OLD key
   * again (a cut-short run may have put the new one), the new base's objects
   * deleted, the pending key and its key file gone, Litestream's local state for
   * the control databases cleared (the re-key's run had pointed it at the new
   * base). The `control-rekey-due` fact stays: the next `migrate-keys` tries
   * again. Refused once the switch has happened (there is nothing to back out).
   */
  async abortControlRekey(): Promise<{ aborted: boolean; deleted: number }> {
    if (this.opts.keys.wrapped(CONTROL_NEXT_ID) === null) return { aborted: false, deleted: 0 };
    const base = controlBaseFor((await this.opts.keys.keyId(CONTROL_NEXT_ID))!);
    if (this.controlBase() === base) throw new Error("the control re-key already switched: nothing to back out");
    await this.opts.objects.put(keyObject(CONTROL_KEY_ID), await this.opts.keys.sealed(CONTROL_KEY_ID, this.opts.sealer));
    let deleted = 0;
    for (const db of CONTROL_DATABASES) deleted += await this.opts.objects.deletePrefix(`${base}${db}/`);
    for (const p of this.dbPaths(CONTROL_KEY_ID)) rmSync(join(dirname(p), `.${basename(p)}-litestream`), { recursive: true, force: true });
    // The server databases had moved to the new base with control's: theirs go too, and their position.
    deleted += await this.opts.objects.deletePrefix(`${base}${SERVER_DATABASES_BASE}/`);
    for (const rel of this.serverDatabases) rmSync(this.serverDatabaseMeta(rel), { recursive: true, force: true });
    this.opts.keys.delete(CONTROL_NEXT_ID);
    rmSync(this.keyFile(CONTROL_NEXT_ID), { force: true });
    rmSync(join(this.opts.dataRoot, "litestream.rekey.yml"), { force: true });
    return { aborted: true, deleted };
  }

  /** The control databases restored from `base` (the re-key's config) equal the files here: the new snapshot is proven. */
  private async rekeyProven(base: string, yml: string, run: LitestreamRun, restoreMs = REKEY_RESTORE_MS): Promise<boolean> {
    for (const db of CONTROL_DATABASES) if ((await this.opts.objects.list(`${base}${db}/`)).length === 0) return false;
    const server = this.rekeyServer();
    for (const rel of server) if ((await this.opts.objects.list(serverDatabasePrefix(base, rel))).length === 0) return false;
    for (const path of [...this.dbPaths(CONTROL_KEY_ID), ...server.map((rel) => this.serverPath(rel))]) {
      const out = `${path}.rekey-proof`;
      const clean = (): void => {
        // Litestream restores into `<out>.tmp` first, and one stopped at its limit doesn't remove it.
        for (const f of [out, `${out}.tmp`]) for (const end of ["", "-wal", "-shm"]) rmSync(`${f}${end}`, { force: true });
      };
      clean();
      try {
        const r = await run(["restore", "-config", yml, "-o", out, "-if-replica-exists", path], { timeoutMs: restoreMs });
        if (r.code !== 0 || !existsSync(out)) return false;
        if (databaseDigest(out) !== databaseDigest(path)) return false;
      } catch {
        return false;
      } finally {
        clean();
      }
    }
    return true;
  }

  /**
   * After a re-key: the control replicas at the default base (`control/<db>/`,
   * under the old key) deleted, once control's base is another. Idempotent.
   * Returns how many objects went.
   */
  async dropOldControlReplicas(): Promise<number> {
    if (this.controlBase() === CONTROL_BASE) return 0;
    let n = 0;
    for (const db of CONTROL_DATABASES) n += await this.opts.objects.deletePrefix(`${CONTROL_BASE}${db}/`);
    // The server databases' old replicas, under the old key, too (`serverDatabasePrefix`).
    n += await this.opts.objects.deletePrefix(`${CONTROL_BASE}${SERVER_DATABASES_BASE}/`);
    return n;
  }

  /**
   * DELETE AT ONCE: the local wrapped DEK (so the configuration, written from
   * the key store, no longer has this store), then out of the sidecar — WAITING
   * for the old Litestream child to exit, so nothing it flushes on the way out
   * lands after the prefix delete — then the key file, the wrapped-key object
   * and the replica prefix. Every step is idempotent: a delete that died
   * part-way is finished by running it again. The tenant dir itself is the
   * caller's to remove (after its handle is closed). Returns how many replica
   * objects went.
   */
  async removeStore(storeId: string): Promise<number> {
    if (!STORE_ID.test(storeId)) throw new Error("not a store id");
    await this.opts.objects.put(tombstoneObject(storeId), `${new Date(Date.now()).toISOString()}\n`);
    this.opts.keys.delete(storeId);
    await this.reload();
    rmSync(this.keyFile(storeId), { force: true });
    await this.opts.objects.delete(keyObject(storeId));
    await this.opts.objects.delete(legacyKeyObject(storeId)); // one from before WB1, if migrate-keys hadn't run
    return this.opts.objects.deletePrefix(replicaPrefix(storeId));
  }

  /**
   * The database files one backup id covers: the two control databases, or a
   * store's file FIRST (`missingStores` and `start-over` read `[0]`), then the
   * host's own databases in it (`tenantDatabases`).
   */
  dbPaths(id: string): string[] {
    if (id === CONTROL_KEY_ID) return CONTROL_DATABASES.map((db) => join(this.opts.dataRoot, "control", db));
    if (!STORE_ID.test(id)) throw new Error("not a store id");
    const dir = tenantDir(this.tenantsRoot(), id);
    return [join(dir, "store", DATABASE_FILE), ...this.tenantDatabases.map((rel) => join(dir, rel))];
  }

  /**
   * RESTORE ONE BACKUP ID (a store, or `control`) FROM THE BUCKET (OL2b).
   * Run with no sidecar replicating these files: the CLI with the server
   * stopped, or start-up before the sidecar starts (`RESTORE_ON_BOOT`).
   *
   *   1. its key, from this volume's `keys.sqlite` (`ensureStore`), the key file
   *      written, the configuration rewritten. A volume without it is refused:
   *      when the bucket has it sealed (WB1), `recover-keys` must bring it back
   *      first (`KeySealed`); when the bucket has no key object either, there is
   *      nothing to restore with (a new key would restore nothing, and would
   *      replace the record). A `.wrapped` key object from before WB1 is still
   *      adopted while HOSTED_KEKS opens it;
   *   2. each database: `litestream restore -config <yml> -o <file>.restoring
   *      -if-replica-exists <file>`, which reads the SSE-C key from the
   *      configuration (a replica URL can't carry one), then the stale
   *      `-wal`/`-shm` go and the restored file is moved into place.
   *
   * A database already in place is refused unless `force` (the drill, or a
   * corrupt file being replaced). A replica that doesn't exist yet (a store
   * signed up and never written) is counted `empty`, not an error.
   *
   * THE HOST'S OWN DATABASES (`tenantDatabases`) come back FIRST and the
   * store's file LAST: the store's file is what says "this store is here"
   * (`missingStores`, a tenant's open), so a restore cut short anywhere leaves
   * the store waiting, never a store that opens beside a missing journal.
   * Without `force`, A HOST DATABASE THAT IS HERE IS NEVER TOUCHED (the #834
   * review, B1): it may be live (a journal made at sign-up, before the store's
   * file existed; or one the product kept writing while the store's file was
   * lost), and only the missing ones come back; it is counted `kept`, not
   * refused. With `force`, one in place is moved aside (`.pre-restore-*`, swept
   * after a day) and `onHostDatabase` says so. A host database whose folder
   * resolves outside the tenant's dir (a symlink) is skipped, and said. Counts
   * are of files, not stores.
   */
  async restore(id: string, run: LitestreamRun, opts: { force?: boolean; missingOnly?: boolean } = {}): Promise<{ restored: number; empty: number; kept: number }> {
    const all = this.dbPaths(id);
    const storeFile = id === CONTROL_KEY_ID ? null : all[0]!;
    // `missingOnly`: the control databases one by one (a control restore cut
    // short after its first file must not leave the second to be made empty).
    const chosen = opts.missingOnly === true ? all.filter((p) => !existsSync(p)) : all.filter((p) => storeFile === null || p === storeFile || opts.force === true || !existsSync(p));
    // The store's file last (above).
    const paths = storeFile === null ? chosen : [...chosen.filter((p) => p !== storeFile), ...chosen.filter((p) => p === storeFile)];
    if (!opts.force) {
      const there = paths.filter((p) => (storeFile === null || p === storeFile) && existsSync(p));
      if (there.length > 0) throw new Error(`${String(there.length)} of its database files are already in place: move them aside first (or --force).`);
    }
    if (this.opts.keys.wrapped(id) === null && !(await this.inBucket(id))) {
      throw new Error("the bucket has no key object for that id, and this volume has no key: there is nothing to restore it with.");
    }
    await this.ensureStore(id, { reload: false });
    // The store being restored is in this configuration even though its file is missing (`config`'s skip).
    this.writeConfig(this.config(id));
    let restored = 0;
    let empty = 0;
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    let skipped = 0;
    for (const path of paths) {
      // A host file's place is checked BEFORE any folder is made: a symlinked parent would have it made outside the tenant.
      if (path !== storeFile && storeFile !== null) {
        mkdirSync(tenantDir(this.tenantsRoot(), id), { recursive: true, mode: 0o700 });
        if (!this.insideTenant(id, path)) {
          this.hostEvent(id, "outside");
          skipped += 1;
          continue;
        }
      }
      mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
      const out = `${path}.restoring`;
      for (const f of [out, `${out}-wal`, `${out}-shm`]) rmSync(f, { force: true });
      const r = await run(["restore", "-config", this.configPath, "-o", out, "-if-replica-exists", path]);
      // Drops Litestream's log lines (`time=… level=…`, on stderr since `config`'s
      // `logging.stderr`); the restore CLI replaces the id by its tag in the
      // message (the #653 review, L5), since an `Error:` line can name the path too.
      if (r.code !== 0) throw new Error(`litestream restore exited ${String(r.code)}: ${r.stderr.trim().split("\n").filter((l) => !l.startsWith("time=")).slice(-2).join(" / ").slice(0, 300)}`);
      if (!existsSync(out)) {
        empty += 1;
        continue;
      }
      // A file in place (`--force`) is moved aside, never deleted: the replica
      // may be behind it (`/readyz` sees control's uploads, never one store's). Litestream's own
      // position for the old file (`.<name>-litestream`) goes: it describes a
      // database that is no longer there.
      if (path === storeFile) {
        // Box 3 (the word index and the vectors, `cache/`) is never backed up:
        // whatever is here belongs to the file about to be replaced. It goes, and
        // the marker makes the store's next open rebuild it (`tenants.ts`), or
        // recall finds nothing in a store full of memories. BOTH BEFORE the file
        // moves in (the #653 review, L1): a crash between leaves a marker over the
        // old file (one needless rebuild), never a new file with a stale cache.
        rmSync(join(dirname(path), "cache"), { recursive: true, force: true });
        writeFileSync(join(tenantDir(this.tenantsRoot(), id), RESTORED_MARKER), `${new Date().toISOString()}\n`, { mode: 0o600 });
      }
      if (path !== storeFile && storeFile !== null && existsSync(path)) this.hostEvent(id, "set-aside");
      for (const f of [path, `${path}-wal`]) if (existsSync(f)) renameSync(f, `${f}.pre-restore-${stamp}`);
      rmSync(`${path}-shm`, { force: true });
      rmSync(join(dirname(path), `.${basename(path)}-litestream`), { recursive: true, force: true });
      if (path === storeFile) {
        const dir = tenantDir(this.tenantsRoot(), id);
        rmSync(join(dir, LITESTREAM_META), { recursive: true, force: true });
        rmSync(oldLitestreamMeta(dir), { recursive: true, force: true });
      } else if (storeFile !== null) {
        // A host database's own position (`config`'s meta-path for it).
        rmSync(this.tenantDatabaseMeta(id, relative(tenantDir(this.tenantsRoot(), id), path)), { recursive: true, force: true });
      }
      renameSync(out, path);
      if (existsSync(`${out}-wal`)) renameSync(`${out}-wal`, `${path}-wal`);
      rmSync(`${out}-shm`, { force: true });
      restored += 1;
    }
    return { restored, empty, kept: all.length - paths.length + skipped };
  }

  /**
   * Does this host file stay inside the store's tenant dir? The file itself
   * must not be a symlink, and its nearest folder that exists (the file's own,
   * or an ancestor not made yet) must resolve, symlinks followed, inside the
   * tenant dir. A dangling link, or a missing tenant dir, is false.
   */
  private insideTenant(storeId: string, file: string): boolean {
    return realInside(tenantDir(this.tenantsRoot(), storeId), file) !== null;
  }

  /**
   * Does this server database stay in the product's part of the data root? As
   * `insideTenant`, against the data root, and its real folder isn't in
   * hosted's own part of it either (`journal/` a symlink to `control/`).
   */
  private insideServer(file: string): boolean {
    return serverPathInside(this.opts.dataRoot, file);
  }

  /** A server database's file on this volume. */
  serverPath(rel: string): string {
    return join(this.opts.dataRoot, rel);
  }

  /** Litestream's state for a server database: `<data root>/litestream-meta-server/<path>`, out of the product's folder. */
  serverDatabaseMeta(rel: string): string {
    return join(this.opts.dataRoot, SERVER_DATABASES_META, rel);
  }

  /** `outside` said once per path and process (`config` runs at every refresh); `set-aside` every time. A throw is swallowed. */
  private readonly saidServerOutside = new Set<string>();
  private serverEvent(rel: string, what: "set-aside" | "outside"): void {
    if (what === "outside") {
      if (this.saidServerOutside.has(rel)) return;
      this.saidServerOutside.add(rel);
    }
    try {
      this.opts.onServerDatabase?.(rel, what);
    } catch {
      /* a log, not a gate */
    }
  }

  /**
   * The server databases missing here whose replica the bucket has, at
   * control's current base: what a start must restore before the product
   * makes them again (an empty one would be streamed over the backup).
   */
  async serverMissingWithReplica(): Promise<string[]> {
    const out: string[] = [];
    for (const rel of this.serverDatabases) {
      if (lstatQuiet(this.serverPath(rel)) !== null) continue;
      if ((await this.opts.objects.list(serverDatabasePrefix(this.controlBase(), rel))).length > 0) out.push(rel);
    }
    return out;
  }

  /**
   * THE SERVER DATABASES, BACK FROM THE BUCKET (`restoreControl` runs it
   * before control's own, so a restore cut short leaves control missing, which
   * every start refuses on). Run with no sidecar, like `restore`.
   *
   * Without `force`, A SERVER DATABASE THAT IS HERE IS NEVER TOUCHED (the #834
   * review's B1, again): only the missing ones come back, and one here is
   * counted `kept`. With `force`, one here is moved aside (`.pre-restore-*`,
   * swept after a day) and `onServerDatabase` says `set-aside`. One whose folder
   * resolves outside the data root, or into hosted's own part of it, is
   * skipped and said (`outside`), before any folder is made. Under the control
   * key, which this volume must hold or adopt (as `restore("control")`).
   */
  async restoreServer(run: LitestreamRun, opts: { force?: boolean } = {}): Promise<{ restored: number; empty: number; kept: number }> {
    let restored = 0;
    let empty = 0;
    // A dangling link counts as here: never followed, never replaced without force.
    const todo = this.serverDatabases.filter((rel) => opts.force === true || lstatQuiet(this.serverPath(rel)) === null);
    let kept = this.serverDatabases.length - todo.length;
    if (todo.length === 0) return { restored, empty, kept };
    if (this.opts.keys.wrapped(CONTROL_KEY_ID) === null && !(await this.inBucket(CONTROL_KEY_ID))) {
      throw new Error("the bucket has no control key object, and this volume has no control key: there is nothing to restore the server databases with.");
    }
    await this.ensureStore(CONTROL_KEY_ID, { reload: false });
    // The server databases being restored are in this configuration even though their files are missing (`config`'s skip).
    this.writeConfig(this.config(CONTROL_KEY_ID));
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    for (const rel of todo) {
      const path = this.serverPath(rel);
      if (!this.insideServer(path)) {
        this.serverEvent(rel, "outside");
        kept += 1;
        continue;
      }
      mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
      const out = `${path}.restoring`;
      for (const f of [out, `${out}-wal`, `${out}-shm`]) rmSync(f, { force: true });
      const r = await run(["restore", "-config", this.configPath, "-o", out, "-if-replica-exists", path]);
      if (r.code !== 0) throw new Error(`litestream restore exited ${String(r.code)}: ${r.stderr.trim().split("\n").filter((l) => !l.startsWith("time=")).slice(-2).join(" / ").slice(0, 300)}`);
      if (!existsSync(out)) {
        empty += 1;
        continue;
      }
      if (existsSync(path)) this.serverEvent(rel, "set-aside");
      for (const f of [path, `${path}-wal`]) if (existsSync(f)) renameSync(f, `${f}.pre-restore-${stamp}`);
      rmSync(`${path}-shm`, { force: true });
      rmSync(join(dirname(path), `.${basename(path)}-litestream`), { recursive: true, force: true });
      rmSync(this.serverDatabaseMeta(rel), { recursive: true, force: true });
      renameSync(out, path);
      if (existsSync(`${out}-wal`)) renameSync(`${out}-wal`, `${path}-wal`);
      rmSync(`${out}-shm`, { force: true });
      restored += 1;
    }
    return { restored, empty, kept };
  }

  /** The server databases a control re-key carries: those on this volume, in the product's part of it. */
  private rekeyServer(): string[] {
    return this.serverDatabases.filter((rel) => existsSync(this.serverPath(rel)) && this.insideServer(this.serverPath(rel)));
  }

  /** `outside` said once per store and process (`config` runs at every refresh); `set-aside` every time. A throw is swallowed. */
  private readonly saidOutside = new Set<string>();
  private hostEvent(storeId: string, what: "set-aside" | "outside"): void {
    if (what === "outside") {
      if (this.saidOutside.has(storeId)) return;
      this.saidOutside.add(storeId);
    }
    try {
      this.opts.onHostDatabase?.(storeId, what);
    } catch {
      /* a log, not a gate */
    }
  }

  /** The live stores whose database file is missing on this volume (start-up's restore check). */
  missingStores(): string[] {
    return this.opts.liveStores().filter((id) => !existsSync(this.dbPaths(id)[0]!));
  }

  /** One replica's lines in the configuration (`config`, `rekeyConfig`). */
  private replicaLines(path: string, keyFile: string): string[] {
    return [
      `    replica:`,
      `      type: s3`,
      `      bucket: ${yamlString(this.opts.bucket)}`,
      `      path: ${yamlString(path)}`,
      `      endpoint: ${yamlString(this.opts.endpoint)}`,
      `      region: auto`,
      `      sse-customer-key-path: ${yamlString(keyFile)}`,
    ];
  }

  /**
   * The re-key's own configuration (WB1): the two control databases only, at
   * `base`, under the NEW control key's key file. Never the sidecar's.
   */
  rekeyConfig(base: string): string {
    const lines = ["# Generated by hosted/src/backup.ts for a control re-key (migrate-keys). Not the sidecar's.", ...globalLines(), "dbs:"];
    for (const db of CONTROL_DATABASES) lines.push(`  - path: ${yamlString(join(this.opts.dataRoot, "control", db))}`, ...this.replicaLines(`${base}${db}`, this.keyFile(CONTROL_NEXT_ID)));
    // The server databases follow control's key (`serverDatabasePrefix`): re-keyed with it, to the new base.
    for (const rel of this.rekeyServer()) lines.push(`  - path: ${yamlString(this.serverPath(rel))}`, `    meta-path: ${yamlString(this.serverDatabaseMeta(rel))}`, ...this.replicaLines(serverDatabasePrefix(base, rel).slice(0, -1), this.keyFile(CONTROL_NEXT_ID)));
    return `${lines.join("\n")}\n`;
  }

  /** The Litestream configuration for every store that has a key, and the control databases. No secret in it. */
  config(restoring?: string): string {
    const replica = (path: string, keyFile: string): string[] => this.replicaLines(path, keyFile);
    // Snapshots, and how long each is kept: `SNAPSHOT_HOURS`, `SNAPSHOT_KEPT_HOURS`.
    // LITESTREAM'S OWN LINES TO STDERR (0.5.17 logs to stdout unless
    // `logging.stderr`): the sidecar inherits stderr into the container's log,
    // so a sync error, an R2 403 or an SSE-C refusal shows there. `restore`'s
    // failure message drops Litestream's log lines; the restore CLI replaces the
    // id by its tag in the message. At the default
    // level (INFO) a line names paths, the bucket and the endpoint, never a key:
    // LOG_LEVEL and LITESTREAM_S3_DEBUG never reach the child (`litestreamEnv`).
    const lines = [
      "# Generated by hosted/src/backup.ts. Do not edit: it is rewritten at every sign-up and delete.",
      LOOKED_LINE,
      // Metrics on loopback and L1 at 5 minutes (`METRICS_ADDR`, `COMPACTION_LEVELS`): the same in `rekeyConfig`.
      ...globalLines(),
      "dbs:",
    ];
    const ids = this.opts.keys.storeIds();
    const listed: string[] = [];
    const streamed: { path: string; meta: string; id: string }[] = [];
    // False for one left out of this start (`lookBeforeStart`).
    const streams = (path: string, meta: string, id: string): boolean => {
      if (this.leftOut.has(path)) return false;
      streamed.push({ path, meta, id });
      return true;
    };
    if (ids.includes(CONTROL_KEY_ID)) {
      for (const db of CONTROL_DATABASES) {
        // Its state where Litestream keeps it by itself: no `meta-path` is set.
        if (!streams(join(this.opts.dataRoot, "control", db), join(this.opts.dataRoot, "control", `.${db}-litestream`), CONTROL_KEY_ID)) continue;
        lines.push(`  - path: ${yamlString(join(this.opts.dataRoot, "control", db))}`, ...replica(`${this.controlBase()}${db}`, this.keyFile(CONTROL_KEY_ID)));
      }
      // The host's own server databases (`serverDatabases`), under the control key at control's base: each only
      // once its file exists (`refresh` picks it up), or while control is being restored (`restoreServer`).
      for (const rel of this.serverDatabases) {
        const file = this.serverPath(rel);
        if (restoring !== CONTROL_KEY_ID && !existsSync(file)) continue;
        // A folder that resolves outside the data root, or into hosted's own part of it, is never streamed, and said.
        if (!this.insideServer(file)) {
          this.serverEvent(rel, "outside");
          continue;
        }
        if (!streams(file, this.serverDatabaseMeta(rel), CONTROL_KEY_ID)) continue;
        lines.push(`  - path: ${yamlString(file)}`, `    meta-path: ${yamlString(this.serverDatabaseMeta(rel))}`, ...replica(serverDatabasePrefix(this.controlBase(), rel).slice(0, -1), this.keyFile(CONTROL_KEY_ID)));
      }
    }
    for (const id of ids) {
      if (id === CONTROL_KEY_ID || !STORE_ID.test(id)) continue;
      const dir = tenantDir(this.tenantsRoot(), id);
      // A store that lived and has no database here waits for a restore (the
      // #653 review, M4): it is not handed to the sidecar, which would watch a
      // missing file at its replica's prefix. A store never opened yet stays in,
      // so its first database is replicated from the start.
      if (id !== restoring && this.opts.openedBefore?.(id) === true && !existsSync(join(dir, "store", DATABASE_FILE))) continue;
      // A key with no key file yet: its set-up is under way, or stopped at the upload (`ensureStoreFrom` writes the file
      // last). Left out: Litestream stops on ONE missing key file, and every backup with it. `finishSetups`
      // (every ten minutes) finishes it and lists it; so do its first open and a start.
      if (!existsSync(this.keyFile(id))) continue;
      // A store whose database is being replaced (UP1, `pauseStore`) is out of the configuration until it's back.
      if (this.paused.has(id)) continue;
      // Its own state beside the store, never in it (`tenants.ts#LITESTREAM_META`).
      if (streams(join(dir, "store", DATABASE_FILE), join(dir, LITESTREAM_META), id)) {
        lines.push(`  - path: ${yamlString(join(dir, "store", DATABASE_FILE))}`, `    meta-path: ${yamlString(join(dir, LITESTREAM_META))}`, ...replica(replicaPrefix(id).slice(0, -1), this.keyFile(id)));
        listed.push(id);
      }
      // The host's own databases (`tenantDatabases`), under the store's key and
      // inside its prefix: each only once its file exists (the product makes it
      // after sign-up; `refresh` picks it up), or while it is being restored.
      // A store waiting for a restore never gets here (above), so an empty file
      // the product made meanwhile is never streamed over the bucket's.
      for (const rel of this.tenantDatabases) {
        const file = join(dir, rel);
        if (id !== restoring && !existsSync(file)) continue;
        // A folder that resolves outside the tenant's dir (a symlink) is never streamed, and said.
        if (!this.insideTenant(id, file)) {
          this.hostEvent(id, "outside");
          continue;
        }
        if (!streams(file, this.tenantDatabaseMeta(id, rel), id)) continue;
        lines.push(`  - path: ${yamlString(file)}`, `    meta-path: ${yamlString(this.tenantDatabaseMeta(id, rel))}`, ...replica(tenantDatabasePrefix(id, rel).slice(0, -1), this.keyFile(id)));
      }
    }
    this.lastListed = listed;
    this.lastStreamed = streamed;
    return `${lines.join("\n")}\n`;
  }

  /** Litestream's state for a host database: `<tenant>/litestream-meta-host/<relative path>`, out of the product's folder. */
  tenantDatabaseMeta(storeId: string, rel: string): string {
    return join(tenantDir(this.tenantsRoot(), storeId), TENANT_DATABASES_META, rel);
  }

  /**
   * PICK UP A HOST DATABASE MADE AFTER SIGN-UP: the configuration generated
   * again, and written and the sidecar restarted ONLY when it differs from the
   * one on disk (a restart costs every store a moment of replication). The
   * product calls it right after it creates its database (`app.backups?.refresh()`);
   * the app's own ten-minute timer calls it too, so a product that doesn't is
   * backed up within one tick. Returns whether it reloaded.
   */
  async refresh(): Promise<boolean> {
    // Nothing before start-up has released the hold (`release`): the sidecar isn't the configuration's to restart yet.
    if (!this.released || this.held) return false;
    let onDisk: string | null = null;
    try {
      onDisk = readFileSync(this.configPath, "utf8");
    } catch {
      /* none yet */
    }
    if (onDisk === this.config()) return false;
    await this.reload();
    return true;
  }

  /** The stores the configuration last generated listed. */
  private lastListed: string[] = [];
  /** Every database it listed, with Litestream's own state for it and whose it is. */
  private lastStreamed: { path: string; meta: string; id: string }[] = [];

  /** The databases left out of the sidecar for now (`lookBeforeStart`), and when they're tried again. */
  private readonly leftOut = new Set<string>();
  /** When each was last said (ms), by its path. */
  private readonly leftOutSaid = new Map<string, { id: string; at: number }>();
  private leftOutTimer: ReturnType<typeof setTimeout> | null = null;

  /**
   * BEFORE EVERY START OF LITESTREAM, none running: each database it is about to read on from the wrong place in has its
   * `-wal` emptied, so it takes a full copy (`wal.ts`). One that can't be emptied now (a reader holds it, a worker writes)
   * is left out of this start: a backup that stopped for a moment, and says so, over one that went wrong without a word.
   * Tried again every `LEFT_OUT_RETRY_MS`, and the sidecar restarted once one is ready. Said at once, every hour it lasts
   * (`/readyz` says `backups: waits` meanwhile), and when it is back.
   *
   * And ONCE FOR EVERY DATABASE, whatever it looks like (`copied`): a copy an older build's restart damaged can't be told
   * from a good one here, since Litestream's own state agrees with it. Its `-wal` emptied, it takes a new full one.
   */
  private lookBeforeStart(): void {
    const were = new Set(this.leftOut);
    const copied = this.readCopied();
    this.leftOut.clear();
    this.config();
    for (const { path, meta, id } of this.lastStreamed) {
      let ready: boolean;
      try {
        ready = (copied.has(path) && readsOnRight(path, meta)) || emptyWal(path);
      } catch {
        ready = false;
      }
      if (ready) {
        copied.add(path);
        if (were.has(path)) this.sayLeftOut(path, id, "back");
        continue;
      }
      this.leftOut.add(path);
      if (!were.has(path)) this.sayLeftOut(path, id, "waits");
    }
    this.writeCopied(copied);
    if (were.size > 0 || this.leftOut.size > 0) this.writeConfig(this.config());
    this.retryLeftOut();
  }

  private sayLeftOut(path: string, id: string, what: "waits" | "back"): void {
    if (what === "back") this.leftOutSaid.delete(path);
    else this.leftOutSaid.set(path, { id, at: Date.now() });
    try {
      this.opts.onLeftOut?.(id, what);
    } catch {
      /* a log, not a gate */
    }
  }

  /** Is a database left out of the backups now (`lookBeforeStart`)? `/readyz` says so. */
  waits(): boolean {
    return this.leftOut.size > 0;
  }

  /** The databases emptied once under this build (`lookBeforeStart`): their paths under the data root. */
  private copiedPath(): string {
    return join(this.opts.dataRoot, "litestream.copied.json");
  }
  private readCopied(): Set<string> {
    try {
      const list: unknown = JSON.parse(readFileSync(this.copiedPath(), "utf8"));
      return new Set(Array.isArray(list) ? list.filter((p) => typeof p === "string").map((p) => join(this.opts.dataRoot, p)) : []);
    } catch {
      return new Set();
    }
  }
  /** Written before Litestream starts, and only for those really emptied. Not written: each is emptied again at the next start, a full copy too many. */
  private writeCopied(copied: ReadonlySet<string>): void {
    const streamed = new Set(this.lastStreamed.map((s) => s.path));
    const text = JSON.stringify([...copied].filter((p) => streamed.has(p) || existsSync(dirname(p))).map((p) => relative(this.opts.dataRoot, p)).sort());
    try {
      if (existsSync(this.copiedPath()) && readFileSync(this.copiedPath(), "utf8") === text) return;
      writeFileSync(`${this.copiedPath()}.tmp`, text, { mode: 0o600 });
      renameSync(`${this.copiedPath()}.tmp`, this.copiedPath());
    } catch {
      /* the next start empties them again */
    }
  }

  /** The configuration written. Over one of an older build's, or none: which databases were emptied is forgotten first (`LOOKED_LINE`). */
  private writeConfig(text: string): void {
    let ours = false;
    try {
      ours = readFileSync(this.configPath, "utf8").includes(LOOKED_LINE);
    } catch {
      /* none yet */
    }
    if (!ours) rmSync(this.copiedPath(), { force: true });
    writeFileSync(this.configPath, text, { mode: 0o600 });
  }

  private retryLeftOut(): void {
    if (this.leftOut.size === 0 || this.leftOutTimer !== null) return;
    this.leftOutTimer = setTimeout(() => {
      this.leftOutTimer = null;
      if (this.held) return;
      // All of them, not up to the first: each then needs no second restart.
      const ready = [...this.leftOut].filter((path) => emptyWal(path));
      for (const [path, { id, at }] of this.leftOutSaid) if (!this.leftOut.has(path)) this.leftOutSaid.delete(path);
      else if (Date.now() - at >= (this.opts.leftOutSayMs ?? LEFT_OUT_SAY_MS)) this.sayLeftOut(path, id, "waits");
      if (ready.length > 0) void this.reload().catch(() => this.retryLeftOut());
      else this.retryLeftOut();
    }, this.opts.leftOutRetryMs ?? LEFT_OUT_RETRY_MS);
    this.leftOutTimer.unref?.();
  }

  /** Stores taken out of the configuration while their database is replaced (UP1). */
  private readonly paused = new Set<string>();

  /**
   * TAKE ONE STORE OUT OF THE SIDECAR while its database is replaced (UP1, a
   * memory moved in): the configuration written without it, and the sidecar
   * restarted on that (resolves when the old child has exited), so nothing it
   * flushes on the way out lands after `dropStoreReplica`. The delete's order
   * (DESIGN §5.4 steps 2-4).
   */
  async pauseStore(storeId: string): Promise<void> {
    if (!STORE_ID.test(storeId)) throw new Error("not a store id");
    this.paused.add(storeId);
    await this.reload();
  }

  /**
   * THE STORE DATABASE'S OWN REPLICA, GONE (UP1): every object under the
   * store's prefix except its host databases' (`tenantDatabasePrefix`), which
   * keep replicating from where they were. Its key object stays: the same key
   * backs the new database up. Only while paused. Returns how many went.
   *
   * Why gone and not kept: the replica describes the database being replaced
   * (a starter-only store), and Litestream's behaviour on a different file at
   * an existing replica is unverified (R1 §2): a new database starts a new
   * replica from nothing. A drill step settles it before this runs live.
   */
  async dropStoreReplica(storeId: string): Promise<number> {
    if (!this.paused.has(storeId)) throw new Error("pause the store first");
    const host = `${replicaPrefix(storeId)}${TENANT_DATABASES_BASE}/`;
    let n = 0;
    for (const key of await this.opts.objects.list(replicaPrefix(storeId))) {
      if (key.startsWith(host)) continue;
      await this.opts.objects.delete(key);
      n += 1;
    }
    return n;
  }

  /** Back into the sidecar after `pauseStore`: its key ensured, the configuration rewritten with it, the sidecar restarted. */
  async resumeStore(storeId: string): Promise<void> {
    this.paused.delete(storeId);
    await this.ensureStore(storeId);
  }

  /**
   * ONE WRITE THAT CHANGES NOTHING in a store's database, and in the host's own beside it, so the backup lets go of what
   * was erased there (`LET_GO_STEPS`). Its own connection, never the store's: nothing opens as a use does, so no day is
   * lived, no night falls due and no last-seen moves. False, and nothing touched, for a store that isn't streamed now
   * (waiting for a restore, its key missing, its database being replaced): still owed.
   */
  letGo(storeId: string): boolean {
    const [store, ...host] = this.dbPaths(storeId);
    // `openDb` makes a missing file, and an empty one would be streamed over the backup.
    if (!this.inConfig(storeId) || this.paused.has(storeId) || !existsSync(store!)) return false;
    for (const path of [store!, ...host.filter((p) => existsSync(p) && this.insideTenant(storeId, p))]) touchDatabase(path, LET_GO_BUSY_MS);
    return true;
  }

  /**
   * The same for the server's own databases, always in use: control's OAuth database and the host's (`serverDatabases`).
   * The accounts database needs none: it has its heartbeat.
   */
  letGoControl(): void {
    const own = CONTROL_DATABASES.filter((db) => db !== "accounts.sqlite").map((db) => join(this.opts.dataRoot, "control", db));
    for (const path of [...own, ...this.rekeyServer().map((rel) => this.serverPath(rel))]) if (existsSync(path)) touchDatabase(path, LET_GO_BUSY_MS);
  }

  /** When a store's database last changed on disk (ms; its file's or its write-ahead file's time), or null when it isn't here. */
  changedAt(storeId: string): number | null {
    const store = this.dbPaths(storeId)[0]!;
    const times = [store, `${store}-wal`].map((p) => lstatQuiet(p)?.mtimeMs).filter((t) => t !== undefined);
    return lstatQuiet(store) === null ? null : Math.floor(Math.max(...times));
  }

  /** Is this store in the configuration as last written (`reload`)? (The #653 re-review, N1.) */
  inConfig(storeId: string): boolean {
    return this.lastListed.includes(storeId);
  }

  /** True between `hold()` and `release()`: the configuration is written, the sidecar isn't started. */
  private held = false;
  /** Start-up has released the hold once (`refresh` waits for it). */
  private released = false;

  /**
   * START-UP'S PHASE (the #653 review, L2): no sidecar is started until the
   * restores are done. A pending delete finished at start-up reloads, and a
   * sidecar started then would replicate files a later restore replaces.
   */
  hold(): void {
    this.held = true;
  }

  /** The end of start-up's phase: the configuration written, the sidecar started on it. */
  async release(): Promise<void> {
    this.held = false;
    this.released = true;
    // Before the sidecar starts on a `meta-path` outside `store/`: a position
    // an older build left inside it moves there, so Litestream carries on from it.
    for (const id of this.opts.keys.storeIds()) {
      if (id === CONTROL_KEY_ID || !STORE_ID.test(id)) continue;
      try {
        settleLitestreamMeta(tenantDir(this.tenantsRoot(), id));
      } catch {
        /* the store's next open tries again (`tenants.ts#openHandle`) */
      }
    }
    // Every key file is its key's before Litestream reads one.
    await this.syncKeyFiles();
    await this.reload();
    // A server never STARTS without its backups: refused here, before it listens. One already running stays up and
    // tries again (`LitestreamSidecar`), with /readyz saying `backups: down`.
    try {
      await this.opts.sidecar?.launched?.();
    } catch (err) {
      await this.opts.sidecar?.stop();
      throw err;
    }
  }

  /** Write the configuration and restart the sidecar on it (resolves when the old child has exited). */
  async reload(): Promise<void> {
    this.writeConfig(this.config());
    if (!this.held) await this.opts.sidecar?.reload();
    // Held again by a shutdown (`App.close`): nothing starts, and a delete still waits for the old child's exit before it clears the bucket.
    else if (this.released) await this.opts.sidecar?.stop();
  }

  /** What of a store is still in the bucket: its key object and its replica objects (a count). */
  async objectsLeft(storeId: string): Promise<number> {
    const sealed = (await this.opts.objects.get(keyObject(storeId))) === null ? 0 : 1;
    const legacy = (await this.opts.objects.get(legacyKeyObject(storeId))) === null ? 0 : 1;
    return sealed + legacy + (await this.opts.objects.list(replicaPrefix(storeId))).length;
  }

  /** How many objects the bucket holds under one prefix (`App.nothingToRestore`). */
  async objectsUnder(prefix: string): Promise<number> {
    return (await this.opts.objects.list(prefix)).length;
  }

  /** The live stores with a tombstone in the bucket: deleted, whatever the accounts database says. */
  async tombstoned(): Promise<string[]> {
    // One GET per live store, `startupReadsInFlight` at once (deploy gap C). The answer is the same list, in
    // `liveStores()` order, and a GET that fails rejects with the error of the FIRST store (in that order) whose
    // GET failed, as the one-at-a-time loop did. Nothing is marked from here: the caller acts only on the whole list.
    const ids = this.opts.liveStores();
    const found = await readsInOrder(ids, this.readsInFlight, async (id) => (await this.opts.objects.get(tombstoneObject(id))) !== null);
    const out: string[] = [];
    for (let i = 0; i < ids.length; i++) if (settledAt(found, i)) out.push(ids[i]!);
    return out;
  }

  /** `startupReadsInFlight`, or the default. */
  private get readsInFlight(): number {
    return this.opts.startupReadsInFlight ?? STARTUP_READS_IN_FLIGHT;
  }
}

/** The replica the upload watch reads: the accounts database, which it also writes (`Accounts.heartbeat`). */
export const WATCHED_REPLICA = "control/accounts.sqlite/";
/** How often the watch looks (one LIST of `WATCHED_REPLICA`, then one heartbeat write). */
export const UPLOADS_EVERY_MS = 10 * 60 * 1000;
/** No rise seen for this long ⇒ `stale`. Three looks: one slow or failed LIST never turns it. */
export const UPLOADS_STALE_MS = 30 * 60 * 1000;

/**
 * The highest TXID among a replica's LTX files, `<prefix><4-hex level>/<16 hex
 * min TXID>-<16 hex max TXID>.ltx` (Litestream 0.5.17, ltx v0.5.2's
 * FormatFilename; the restore drill read replication this way on the real
 * binary, `drill/drill-client.ts#maxTxid`). 0n for none. Every level counts, so
 * compaction moving L0 files up never lowers it.
 */
export function maxTxid(keys: readonly string[], prefix: string): bigint {
  let max = 0n;
  for (const k of keys) {
    if (!k.startsWith(prefix)) continue;
    const m = /^[0-9a-f]{4}\/([0-9a-f]{16})-([0-9a-f]{16})\.ltx$/.exec(k.slice(prefix.length));
    if (m !== null && BigInt(`0x${m[2]!}`) > max) max = BigInt(`0x${m[2]!}`);
  }
  return max;
}

/** Why the last look didn't see a rise: a code for the log, never a readyz word. */
export type UploadsReason = "no-rise" | "list-failed" | "heartbeat-failed";

/** What the watch tells the log: still stale (each look while it is), or uploading again. */
export type UploadsEvent = { readonly state: "stale"; readonly minutes: number; readonly reason: UploadsReason } | { readonly state: "ok"; readonly minutes: number };

/**
 * ARE UPLOADS LANDING? (G3; INTERFACE-GAPS §7.) The sidecar running says
 * nothing about R2 accepting what it sends. So, every `UPLOADS_EVERY_MS`:
 *
 *   1. one LIST of `control/accounts.sqlite/`: the highest TXID there. Above
 *      the last look's ⇒ an upload landed since; the clock of the last rise moves.
 *   2. one write to `accounts.sqlite` (`Accounts.heartbeat`), so the next look
 *      has something Litestream must have shipped by then, even on a day nobody
 *      writes anything.
 *
 * `stale` is no rise for `UPLOADS_STALE_MS`, whatever the cause (R2 refusing,
 * the LIST failing, a child that runs and ships nothing). `/readyz` reads
 * `state()`, which is arithmetic on the cached time: no R2 call per hit.
 *
 * A FRESH BOOT can't be stale: `begin()` (when the sidecar starts) sets the
 * last rise to now, so the first `stale` is `UPLOADS_STALE_MS` after a start in
 * which no rise was ever seen. A rise needs two looks (a baseline, then above
 * it), and the second comes `UPLOADS_EVERY_MS` in, well inside that.
 *
 * What it doesn't see: one store's replica failing (its own SSE-C key file)
 * while control's uploads land. Litestream's own `level=ERROR` lines in the log
 * are the signal for that (INTERFACE-GAPS §7).
 */
export class UploadWatch {
  private lastMax: bigint | null = null;
  private lastRiseAt: number | null = null;
  private seenRise = false;
  private wasStale = false;
  /** The look in flight, or null: a second caller waits on it instead of starting another LIST. */
  private looking: Promise<void> | null = null;
  private stopped = false;
  private readonly opts: {
    readonly objects: ObjectStore;
    readonly heartbeat: () => void;
    /** The replica prefix it LISTs (control's accounts database: under a re-keyed control's base after WB1's migration). Absent: `WATCHED_REPLICA`. */
    readonly prefix?: () => string;
    readonly now: () => number;
    readonly staleAfterMs?: number;
    readonly onEvent?: (e: UploadsEvent) => void;
  };

  constructor(opts: UploadWatch["opts"]) {
    this.opts = opts;
  }

  private get staleAfterMs(): number {
    return this.opts.staleAfterMs ?? UPLOADS_STALE_MS;
  }

  /** The sidecar started: the grace begins now. Idempotent within a process (a later call keeps the first). */
  begin(): void {
    this.lastRiseAt ??= this.opts.now();
  }

  /** `stale` once no rise was seen for the threshold; `ok` before `begin` and during the first threshold after it. */
  state(): "ok" | "stale" {
    return this.lastRiseAt !== null && this.opts.now() - this.lastRiseAt > this.staleAfterMs ? "stale" : "ok";
  }

  /**
   * Uploads PROVEN landing (AR1): a rise seen in this process, and none missed
   * since. The accounts database's latest state is then the bucket's, so a
   * restore can't bring back one from before an old delete (`app.ts#pruneRetention`).
   * The grace after `begin` is not proof.
   */
  rose(): boolean {
    return this.seenRise && this.state() === "ok";
  }

  /**
   * The server is closing: no more looks, and a look in flight skips its
   * heartbeat and its event (the accounts database may be closing under it, and
   * a `heartbeat-failed` line at shutdown would mislead).
   */
  stop(): void {
    this.stopped = true;
  }

  /**
   * One look: the LIST, then the heartbeat. Never throws. A look still out on
   * its LIST isn't doubled: this call joins it and settles with it, so once it
   * resolves, a look has finished and its event (if any) is sent. Not a look
   * that started after this call: the joined LIST may have gone out before it,
   * so a caller that PUTs and then joins may not see its own PUT. (A call that
   * returned at once let `lookAtUploads` resolve while the boot's look was still
   * out on its LIST, its stale line still to come.)
   */
  look(): Promise<void> {
    if (this.stopped || this.lastRiseAt === null) return Promise.resolve();
    if (this.looking === null) {
      // lookOnce frees the slot itself the moment its LIST settles (all after that is synchronous), so nothing
      // joins a look whose clock is already read. This `finally` is the backstop for a look that never awaited
      // (a `prefix()` that throws): it ran to its end before this assignment.
      const running: Promise<void> = this.lookOnce().finally(() => {
        if (this.looking === running) this.looking = null;
      });
      this.looking = running;
    }
    return this.looking;
  }

  private async lookOnce(): Promise<void> {
    const riseBefore = this.lastRiseAt;
    if (riseBefore === null) return;
    let reason: UploadsReason = "no-rise";
    try {
      const watched = this.opts.prefix?.() ?? WATCHED_REPLICA;
      const max = maxTxid(await this.opts.objects.list(watched), watched);
      if (this.lastMax !== null && max > this.lastMax) {
        this.lastRiseAt = this.opts.now();
        this.seenRise = true;
      }
      // Lower than before (a restore, a new bucket): the new baseline, not a rise.
      this.lastMax = max;
    } catch {
      reason = "list-failed";
    }
    // The LIST is answered and the rest runs without yielding: a look asked for from here on is its own.
    this.looking = null;
    if (this.stopped) return;
    try {
      this.opts.heartbeat();
    } catch {
      if (reason === "no-rise") reason = "heartbeat-failed";
    }
    const stale = this.state() === "stale";
    // Stale: minutes since the last rise. Back to ok: how long it was without one.
    const minutes = Math.floor((this.opts.now() - riseBefore) / 60_000);
    try {
      if (stale) this.opts.onEvent?.({ state: "stale", minutes, reason });
      else if (this.wasStale) this.opts.onEvent?.({ state: "ok", minutes });
    } catch {
      /* a log, not a gate */
    }
    this.wasStale = stale;
  }
}

/**
 * THE LITESTREAM SIDECAR: one `litestream replicate -config <file>` child,
 * restarted when the configuration changes and (with a back-off) when it dies.
 * Its environment carries the R2 credentials and nothing else of the server's.
 */
export class LitestreamSidecar implements Sidecar {
  beforeStart: (() => void) | undefined;
  private child: ChildProcess | null = null;
  /** Children sent SIGTERM and not yet exited. */
  private dying: Promise<void>[] = [];
  private stopping = false;
  private restarts: number[] = [];
  private readonly opts: {
    binary: string;
    configPath: string;
    env: Record<string, string>;
    spawnFn?: (cmd: string, args: string[], env: Record<string, string>) => ChildProcess;
    /** `sidecar.launch.failed` carries the error's code, once per failure or change of code, not once per try. */
    onEvent?: (name: "sidecar.start" | "sidecar.exit" | "sidecar.backoff" | "sidecar.kill" | "sidecar.launch.failed", code?: string) => void;
    /** A child that hasn't exited this long after SIGTERM gets SIGKILL. */
    killAfterMs?: number;
  };

  constructor(opts: LitestreamSidecar["opts"]) {
    this.opts = opts;
  }

  /** A child running, or one being replaced by a reload. False while backing off after a crash or a failed launch, or stopped. */
  up(): boolean {
    if (this.stopping) return false;
    const c = this.child;
    if (c !== null) return c.exitCode === null && c.signalCode === null;
    return this.reloading > 0;
  }

  private reloading = 0;
  /** The code the last launch failed with; null once one starts. */
  private launchFailure: string | null = null;
  private retry: ReturnType<typeof setTimeout> | null = null;

  async launched(): Promise<void> {
    // The launch's `error` comes before this (Node and bun emit it on the next tick).
    await new Promise<void>((r) => setImmediate(r));
    if (this.launchFailure !== null) {
      throw new Error(`Litestream couldn't be started (${this.launchFailure}), so nothing here would be backed up. LITESTREAM_BIN, or litestream on PATH, must name a program this server may run (docs/hosted/RUNBOOK.md, If a start refuses)`);
    }
  }

  async reload(): Promise<void> {
    this.reloading += 1;
    try {
      await this.reloadOnce();
    } finally {
      this.reloading -= 1;
    }
  }

  private async reloadOnce(): Promise<void> {
    this.stopping = false;
    const old = this.child;
    this.child = null;
    if (old !== null) this.dying.push(this.terminate(old));
    // Every child already on its way out, not only this one: two reloads in a row
    // must not leave the first child flushing while the second is said done.
    const waiting = [...this.dying];
    await Promise.all(waiting);
    this.dying = this.dying.filter((p) => !waiting.includes(p));
    if (!this.stopping) this.start();
  }

  /** SIGTERM (Litestream finishes its upload and exits), SIGKILL after `killAfterMs`; resolves on exit. */
  private terminate(c: ChildProcess): Promise<void> {
    return new Promise<void>((done) => {
      if (typeof c.exitCode === "number" || typeof c.signalCode === "string") {
        done();
        return;
      }
      c.removeAllListeners("exit"); // no back-off restart for a child we ended
      const timer = setTimeout(() => {
        this.opts.onEvent?.("sidecar.kill");
        c.kill("SIGKILL");
      }, this.opts.killAfterMs ?? 30_000);
      timer.unref?.();
      c.once("exit", () => {
        clearTimeout(timer);
        this.opts.onEvent?.("sidecar.exit");
        done();
      });
      // One whose launch is failing never exits.
      c.once("error", () => {
        if (c.pid !== undefined) return;
        clearTimeout(timer);
        done();
      });
      c.kill("SIGTERM");
    });
  }

  private start(): void {
    if (this.stopping || this.child !== null) return;
    if (this.retry !== null) clearTimeout(this.retry);
    this.retry = null;
    try {
      this.beforeStart?.();
    } catch (err) {
      // No look, no start: tried again, and said, as a launch that failed.
      this.launchFailed(err);
      return;
    }
    const run = this.opts.spawnFn ?? ((cmd: string, args: string[], env: Record<string, string>) => spawn(cmd, args, { stdio: ["ignore", "ignore", "inherit"], env }));
    let child: ChildProcess;
    try {
      child = run(this.opts.binary, ["replicate", "-config", this.opts.configPath], this.opts.env);
    } catch (err) {
      // Most failures come as an `error` event (below); some are thrown (ENOEXEC, ENOMEM).
      this.launchFailed(err);
      return;
    }
    this.child = child;
    // Heard always: an `error` nobody hears ends the whole server.
    child.on("error", (err) => {
      if (child.pid !== undefined || this.child !== child) return; // it did start (a signal that failed), or was replaced
      this.child = null;
      this.launchFailed(err);
    });
    const began = (): void => {
      if (this.child !== child) return;
      this.launchFailure = null;
      this.opts.onEvent?.("sidecar.start");
    };
    if (child.pid !== undefined) began();
    else setImmediate(began); // its `error`, if it has one, comes first
    child.once("exit", () => {
      if (this.child === child) this.child = null;
      this.opts.onEvent?.("sidecar.exit");
      if (this.stopping) return;
      this.opts.onEvent?.("sidecar.backoff");
      this.startLater();
    });
  }

  /** The program didn't start: said when that begins or its code changes, and tried again as after an exit. */
  private launchFailed(err: unknown): void {
    const raw = String((err as { code?: unknown } | null | undefined)?.code ?? "");
    const code = /^\w{1,40}$/.test(raw) ? raw : "unknown";
    const said = this.launchFailure === code;
    this.launchFailure = code;
    if (this.stopping) return;
    if (!said) this.opts.onEvent?.("sidecar.launch.failed", code);
    this.startLater();
  }

  /** The back-off: 1 s, doubling to a minute, by how many exits and failed launches the last hour had. One timer, however many reloads ask. */
  private startLater(): void {
    const now = Date.now();
    this.restarts = this.restarts.filter((t) => t > now - 60 * 60 * 1000);
    this.restarts.push(now);
    const delay = Math.min(60_000, 1000 * 2 ** Math.min(6, this.restarts.length - 1));
    if (this.retry !== null) clearTimeout(this.retry);
    this.retry = setTimeout(() => this.start(), delay);
    this.retry.unref?.();
  }

  async stop(): Promise<void> {
    this.stopping = true;
    if (this.retry !== null) clearTimeout(this.retry);
    this.retry = null;
    const c = this.child;
    this.child = null;
    if (c !== null) this.dying.push(this.terminate(c));
    const waiting = [...this.dying];
    await Promise.all(waiting);
    this.dying = this.dying.filter((p) => !waiting.includes(p));
  }
}
