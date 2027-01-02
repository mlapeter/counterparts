/**
 * THE COMPOSITION (OL2 step 4): accounts, the account pages, OAuth, the
 * tenants and the door, wired into one unlistened HTTP server.
 *
 * The data root is NAMED, always (`dataRoot`), and refused when it sits in a
 * live store (`remote/bin/serve-http.ts#livePathRefusal`). Under it:
 *
 *   control/accounts.sqlite   people, identities, stores, invites, sessions, audit
 *   control/oauth.sqlite      the OAuth library's rows, bearer values hashed
 *   tenants/<storeId>/        one per person (tenants.ts)
 *
 * Mike's hosted store is new and separate: nothing here reads a local store.
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import type { IncomingMessage, Server } from "node:http";
import { dirname, isAbsolute, join } from "node:path";

import { exportStore as exportCoreStore } from "../../src/adapters/cli/export.js";
// THE ERASE AFTER A CHAT'S HOLD (HD1, 2026-11-04): the console's own removal,
// run by this file's timer — never by anything a model talks to. This is the
// one file under hosted/src that may import it (`test/cli.test.ts` pins it).
import { finishBeside, finishFiles, sweepSteps } from "../../src/adapters/cli/removal.js";
import type { HoldSweepReport } from "../../src/adapters/cli/removal.js";
import { eraseWaitsAt, filesOwed, filesWaiting, owingToSync, overdueHolds } from "../../src/core/removal-hold.js";
import { DELETE_KEY } from "../../src/core/sync/delete-keys.js";

import { livePathRefusal } from "../../src/adapters/remote/bin/serve-http.js";
import { Accounts } from "./accounts.js";
import type { Mailer } from "./egress.js";
import type { CimdFetch } from "./egress.js";
import { createOAuth } from "./oauth.js";
import type { ConnectionEvent, OAuth } from "./oauth.js";
import { accountPages } from "./pages.js";
import { dashboardRoute } from "./dashboard.js";
import { faviconRoute } from "./favicon.js";
import type { ConnectionView, Pages } from "./pages.js";
import { createHostedServer } from "./server.js";
import { likeOf, OUR_ADDRESSES } from "./funnel.js";
import { hooksDoor } from "./hooks-door.js";
import { SETTLE_RETRY_MS, hasLog, settle } from "./sync-copy.js";
import { syncDoor } from "./sync-door.js";
import { StoreLog } from "./sync-log.js";
import type { Waiting } from "./sync-log.js";
import type { SyncDoorOptions } from "./sync-door.js";
import { cloudPluginPresent, cloudPluginZip, pluginAllowlist } from "./cloud-plugin.js";
import type { HooksLimitsOptions } from "./hooks-door.js";
import { openaiChallengeRoute } from "./openai-challenge.js";
import { Csrf, notFoundRoute } from "./web.js";
import type { ErrorWhere, HostedCallRecord } from "./server.js";
import { STORE_ID, Tenants, startDemoStore, startNewStore, startResidentStore, storeTag, tenantDir } from "./tenants.js";
import { Downloads } from "./downloads.js";
import { DEMO_SITE_ORIGIN, DEMO_WAKE_BUDGET_BYTES, Demo } from "./demo.js";
import { adminAllowlist, adminDemoRoute } from "./admin-demo.js";
import type { DemoEvent, DemoOptions } from "./demo.js";
import { Residents, residentStoreHooks } from "./residents.js";
import { ResidentChat } from "./resident-chat.js";
import { residentWorkRoot } from "./resident-files.js";
import type { ResidentEvent, ResidentsOptions } from "./residents.js";
import { DATABASE_FILE, paths } from "../../src/core/store/paths.js";
import { Store, indexOwedSince } from "../../src/core/store/index.js";
import { vacuumInto } from "../../src/core/store/pre-migration.js";
import { zipDirectory } from "./zip.js";
import { Backups, CONTROL_DATABASES, CONTROL_KEY_ID, LET_GO_EVERY_MS, LET_GO_STEPS, UPLOADS_EVERY_MS, UploadWatch, keyObject, legacyKeyObject, replicaPrefix, serverDatabasePaths, serverPathInside, tenantDatabasePaths, tenantDatabasePrefix, tombstoneObject } from "./backup.js";
import type { KeylessReason, LitestreamRun, Sidecar, UploadsEvent } from "./backup.js";
import { LinkCounts } from "./link-counts.js";
import { McpLimits, STORE_QUOTA_BYTES, dirBytes, storeBytes } from "./limits.js";
import type { startHelper } from "./clear-file.js";
import { Rewrites } from "./rewrite.js";
import { SideFiles } from "./side-file.js";
import { Alerts } from "./alerts.js";
import { ErrorCounts, oauthKind } from "./errors.js";
import type { AlertEvent, AlertsConfig } from "./alerts.js";
import { countsRoute } from "./counts.js";
import { DEMO_COUNT, DEMO_POT, demoCountsBlock } from "./demo-counts.js";
import { seedSample } from "./sample.js";
import type { LimitReason } from "./limits.js";
import type { Readiness } from "./server.js";
import type { ObjectStore } from "./egress.js";
import { KeyStore, csrfKey } from "./keys.js";
import { openReadOnly } from "./signups.js";
import { isLocked, openDb } from "../../src/core/store/db.js";
import { onboarding } from "./onboarding.js";
import { MOVE_IN_WORDS, MoveIn } from "./move-in.js";
import { sweepBefore } from "./move-in-merge.js";
import { UnsubscribeTokens, unsubscribeRoute } from "./unsubscribe.js";
import type { KeyWrapper, RecoverySealer } from "./keys.js";
import type { SharedEmbedder, TenantsOptions } from "./tenants.js";
import type { Spawner } from "../../src/adapters/spawn.js";

/** Step 5's pieces. Absent in tests of steps 2–4 and in a local run with no bucket. */
export interface AppBackupOptions {
  /** The volume KEK (WB1; `keys.ts#VolumeKeyWrapper`), or a test's ring. */
  readonly wrapper: KeyWrapper;
  /** What every key object put in the bucket is sealed to (WB1): the recovery key's public half. */
  readonly sealer: RecoverySealer;
  readonly objects: ObjectStore;
  readonly bucket: string;
  readonly endpoint: string;
  readonly sidecar?: Sidecar | null;
  /** How long until a database left out of a start of the sidecar is tried again (`backup.ts#LEFT_OUT_RETRY_MS`; tests shorten it). */
  readonly leftOutRetryMs?: number;
  /** How often one still left out is said again (`backup.ts#LEFT_OUT_SAY_MS`; tests shorten it). */
  readonly leftOutSayMs?: number;
  /**
   * A product's own per-tenant SQLite databases to back up beside each store,
   * relative to the tenant's dir (the living journal: `["app/app.sqlite"]`).
   * Each is streamed by the same sidecar, under the store's own key, to
   * `tenants/<storeId>/host/<path>/` (so a delete takes it with the store), once
   * its file exists, and restored with the store (`backup.ts#tenantDatabasePaths`,
   * `Backups.refresh`, `Backups.restore`). Each must be in WAL mode, as
   * Litestream needs. Absent: none, and the configuration is unchanged.
   */
  readonly tenantDatabases?: readonly string[];
  /**
   * A product's own SERVER-LEVEL SQLite databases, belonging to no one person,
   * relative to the data root (the living journal:
   * `["journal/auth.sqlite", "journal/subscriptions.sqlite"]`). Each is streamed
   * by the same sidecar under the CONTROL key to `<control base>host/<path>/`
   * (`control/host/<path>/` until a control re-key, which carries them with
   * control's own), once its file exists (`Backups.refresh`, and the app's own
   * timer), and restored with control (`restoreControl`: missing ones only;
   * one here is replaced only by `--force`, which sets it aside and says so).
   * Each must be in WAL mode. Paths that escape the data root, or are in
   * hosted's own part of it (`control/`, `tenants/`, `keys/`, …), are refused
   * here. Absent: none, and the configuration is unchanged.
   */
  readonly serverDatabases?: readonly string[];
}

/** PL2: what `AppOptions.onHooks` is told: a hooks-door wake request's outcome, or a plugin zip made. */
export type HooksLogEvent =
  | { readonly what: "hooks.wake"; readonly status: number | "aborted"; readonly acct: string; readonly ms: number; readonly at: number }
  | { readonly what: "plugin.zip"; readonly acct: string; readonly at: number };

export interface AppOptions {
  /** HOSTED_DATA_ROOT: absolute, named, never a live store. */
  readonly dataRoot: string;
  /** `https://app.counterparts.ai` in production. */
  readonly publicOrigin: string;
  readonly mailer: Mailer;
  /** How many proxy hops in front to trust (TRUST_PROXY; web.ts#clientIp). 0 or absent: none. */
  readonly trustProxy?: number;
  readonly embedder?: SharedEmbedder;
  readonly spawner?: Spawner;
  /** For tests: how the process that clears a file beside a store is started (`clear-file.ts`). */
  readonly startClearing?: typeof startHelper;
  /** The same for the one that writes a store's files anew (`rewrite.ts`). */
  readonly startRewriting?: typeof startHelper;
  /** The OAuth library's cookie keys, newest first; the first also seeds the forms' CSRF key (`keys.ts#csrfKey`). */
  readonly cookieKeys?: readonly string[];
  readonly cimdFetch?: CimdFetch;
  readonly allowedOrigins?: readonly string[];
  readonly onCall?: (record: HostedCallRecord) => void;
  /** Each error that became a 500 or an "internal error" (`server.ts#HostedServerOptions.onError`). */
  readonly onError?: (where: ErrorWhere, store: string | null, err: unknown) => void;
  readonly maxOpenStores?: number;
  readonly backup?: AppBackupOptions;
  /** `/mcp`'s per-account limits (`limits.ts`); each absent number is that file's default. */
  /** `PagesOptions.exportSendMs`: a download's sending deadline (OWN1). Absent: `EXPORT_SEND_MS`. */
  readonly exportSendMs?: number;
  /** `PagesOptions.exportIdleMs`. Absent: `EXPORT_IDLE_MS`. */
  readonly exportIdleMs?: number;
  readonly mcpLimits?: { readonly perMinute?: number; readonly perHour?: number; readonly inFlight?: number; readonly quotaBytes?: number };
  /**
   * Limit refusals and stores waiting for a restore, by hashed store tag (the
   * entry point logs them); and a new store whose backup set-up failed
   * (`backup.ensure.failed`, tagged by `storeTag`, the restore CLI's tag);
   * and, at start-up, a store that lived with no key anywhere: given one
   * (`backup.key.minted`) or not, and why (`backup.keyless.<reason>`), by
   * `storeTag` too (R5); and a delete's email that didn't send
   * (`delete.mail.failed`, by `storeTag`; R9). AR1's retention pass, with no
   * id in the second argument: `retention.failed` with a code (`r2`,
   * `leftover`, `forget`), and `retention.waiting` with how many tombstones
   * wait (when that count changes). UP1's move-in by `storeTag`, with a
   * `detail`: a refusal's word, a failure's `stage=<step> error=<class>`.
   * `/readyz`'s fresh look (`readyz.look.failed`): the check's name, and the
   * error's code as `detail`. `hooks.setting-unreadable`: by `storeTag`, a store's memory setting the hook wake
   * couldn't read (`hooks-door.ts`). A connection that ends at the token doors or a refresh refused
   * (`oauth.ts#ConnectionEvent`): `none`, and `client=<word>` with a refusal's error word. A connect refused
   * (`oauth.refused`): `none`, and `step= client= reason= n=`, fixed words (`oauth-refusals.ts`);
   * `oauth.recovered`, the same shape. `mcp.client`: a client connected, by `server.ts`'s store tag, with how its
   * sign-in was recognised, its name and whose results it gets.
   */
  readonly onEvent?: (name: `limit.${LimitReason}` | "store.needs-restore" | "door.unauthorized" | "mcp.client" | "hooks.setting-unreadable" | ConnectionEvent | "backup.ensure.failed" | "backup.ensure.finished" | "backup.key.minted" | `backup.keyless.${KeylessReason}` | "delete.mail.failed" | "mail.welcome.failed" | "mail.nudge.failed" | "removal.overdue" | "sample.seeded" | "sample.seed.failed" | "retention.failed" | "retention.waiting" | "backup.host.set-aside" | "backup.host.outside" | "backup.server.set-aside" | "backup.server.outside" | "backup.refresh.failed" | "backup.waits" | "backup.back" | "links.count.failed" | "store.waiting-empty" | "readyz.look.failed" | "export.readable" | "export.readable.failed" | "store.imported" | "store.import.refused" | "store.import.failed" | AlertEvent | DemoEvent | ResidentEvent, store: string, detail?: string) => void;
  /**
   * Our own and test addresses (globs, `funnel.ts#patternsFrom`), left out of the daily totals of sign-in links
   * (`link-counts.ts`). Absent: the built-in ones.
   */
  readonly ourAddresses?: readonly string[];
  /** The clock for accounts (a pending delete's deadline, sessions, links), the pages, the limits and the sweeps. */
  readonly now?: () => number;
  /** How often the server finishes deletes while it runs: erases that were cut short, pending deletes now due, and a chat's deletes whose 24-hour hold has passed (HD1). Ten minutes by default. */
  readonly finishEveryMs?: number;
  /** `server.ts#HostedServerOptions.logForwardedFor` (the entry point's `LOG_FORWARDED_FOR=1`). */
  readonly logForwardedFor?: (raw: string) => void;
  /**
   * The upload watch (G3; `backup.ts#UploadWatch`), with a sidecar only: told
   * each look while uploads are stale, and once when they land again. Codes
   * and minutes only. A throw is swallowed.
   */
  readonly onUploads?: (e: UploadsEvent) => void;
  /** How often the upload watch looks (`backup.ts#UPLOADS_EVERY_MS` by default), and how long without a rise is `stale` (`UPLOADS_STALE_MS`). */
  readonly uploadsEveryMs?: number;
  readonly uploadsStaleMs?: number;
  /** `TenantsOptions.newStore` (JS1): how a new store starts. Absent: `tenants.ts#startNewStore`, claude.ai's. A demo visitor's store always starts as `startDemoStore`. */
  readonly newStore?: TenantsOptions["newStore"];
  /**
   * DEMO D1 (2026-12-15): the /try/ demo's doors (`demo.ts`): its model (null with no key: the doors answer "off"),
   * origins and switches. Absent: no `/demo/*` route at all (the journal, tests of other things).
   */
  readonly demo?: DemoOptions;
  /**
   * RES1a (2026-12-17): the residents' frame (`residents.ts`): its model (null with no key: residents are off). Absent:
   * no frame (`App.residents` null). A resident's store is told apart by its person's kind either way (its nights,
   * its wake's budget, how it starts), so a resident's store never opens as an account's.
   */
  readonly residents?: ResidentsOptions;
  /** `TenantsOptions.nights` (JS1): who runs the night on a chat's wake. Absent: the day's first chat (HN1). */
  readonly nights?: TenantsOptions["nights"];
  /** `TenantsOptions.shares` (2026-11-13, an experiment): `off` and no store's night offers a morning share. Absent: on. */
  readonly shares?: TenantsOptions["shares"];
  /** `TenantsOptions.sharesPerWeek` (2026-11-13): at most this many shares offered over the last 7 calendar days (every offered share counts, told or not yet; 0 is off). Absent: no cap. */
  readonly sharesPerWeek?: TenantsOptions["sharesPerWeek"];
  /** `TenantsOptions.sameLinks` (S2, 2026-12-20): true turns "same as" links on for every store. Absent: off on hosted. */
  readonly sameLinks?: TenantsOptions["sameLinks"];
  /** `TenantsOptions.storeClock`: each store's clock and its server's (tests that move a store across days). Absent: the system clock. Not the accounts' clock (`now`). */
  readonly storeClock?: TenantsOptions["storeClock"];
  /** `TenantsOptions.sessionTtlMs` (2026-11-16): how long a chat's session stays live after its last boundary. Absent: 4 hours. */
  readonly sessionTtlMs?: TenantsOptions["sessionTtlMs"];
  /** `TenantsOptions.wakeBudgetBytes` (2026-11-16, opt-in): every wake assembled at session start, to this budget (the worker's bundle too). Absent: wakes delivered as published, as before. */
  readonly wakeBudgetBytes?: TenantsOptions["wakeBudgetBytes"];
  /** CN1 (2026-11-17): the bearer token for `GET /ops/counts` (`counts.ts`; `HOSTED_COUNTS_TOKEN`). Absent or empty: that path is a 404. */
  readonly countsToken?: string;
  /** The token `GET /.well-known/openai-apps-challenge` answers (`openai-challenge.ts`; `HOSTED_OPENAI_APPS_CHALLENGE`). Absent or blank: that path is a 404. */
  readonly openaiChallenge?: string;
  /** AL1 (2026-11-17): the operator's alerts (`alerts.ts`; `HOSTED_ALERT_EMAIL`, `HOSTED_STORAGE_ALERT_BYTES`). Absent: none are checked or sent. */
  readonly alerts?: AlertsConfig;
  /** ERR1 (2026-12-03): the server's version, named in the error emails (`main.ts`: package version and commit). */
  readonly version?: string;
  /**
   * EM1 (Mike, 2026-12-02): a new account's welcome (right after its sign-up's first sign-in) and one day-two
   * nudge (48 hours on, only if nothing has connected), Counterparts' words (`onboarding.ts`). Only accounts
   * email sign-ups make while this is on are ever sent either. The hosted entry point turns it on; absent: off.
   */
  readonly onboardingMail?: boolean;
  /** DIR1 (12-20): the page after Allow for a directory arrival (`oauth.ts#arrivalPage`): everyone, or the accounts whose email matches a glob. Off unless set: `HOSTED_ARRIVAL_PAGE`. */
  readonly arrivalPage?: true | readonly string[];
  /** DIR1 (12-20): the welcome for a sign-up inside a claude.ai connect (`email.ts#connectingWelcomeMail`). Off unless set: `HOSTED_WELCOME_CONNECTING=1`. */
  readonly welcomeConnecting?: boolean;
  /**
   * PLG1 (2026-12-03): the hooks keys on the account page (`hooks-keys.ts`) and the hooks door
   * (`hooks-door.ts`), for the Claude plugin. The entry point turns it on only with `HOSTED_HOOKS_DOOR=1`. Absent: off, and a hooks key (there are none) opens nothing.
   */
  readonly hooksDoor?: boolean;
  /** The hooks door's own rate budget (`hooks-door.ts`), apart from `/mcp`'s; each absent number is that file's default. */
  readonly hooksLimits?: HooksLimitsOptions;
  /** The hooks door's monotonic clock for deadlines (tests make a compose look slow); `performance.now` when absent. */
  readonly hooksMonotonic?: () => number;
  /**
   * PLG1: the account page's "Download the plugin" (`cloud-plugin.ts`): the cloud plugin with a new key inside.
   * Needs `hooksDoor` too, and the plugin's files beside the server (the image copies them since PLG1-Q1). An
   * uploaded plugin syncs to every device on that claude.ai account, key included. The entry point sets it from
   * `HOSTED_HOOKS_PLUGIN_DOWNLOAD=1` or `HOSTED_HOOKS_PLUGIN_DOWNLOAD_ONLY` (PLG1-Q1, Mike's yes of 12-04).
   */
  readonly hooksPluginDownload?: boolean;
  /**
   * PLG1-Q1: with `hooksPluginDownload`, only these accounts are offered it: emails (matched case-insensitively)
   * or person ids (`cloud-plugin.ts#pluginAllowlist`). Absent: every account; empty: none. Anyone else gets no
   * button, and the form is a 404 that makes no key.
   */
  readonly hooksPluginOnly?: readonly string[];
  /**
   * SYNC (2027-01-01): a person's computers keep their memory the same as the online one. The one switch for all of it:
   * the sign-in (`oauth.ts#SYNC_SCOPE`), the door (`sync-door.ts`), and the online memory as a copy (`sync-copy.ts`).
   * The entry point turns it on only with `HOSTED_SYNC=1`. Absent: every path is a 404 and no store gains a row. An
   * account whose log was started while it was on goes on queueing what is done online, and sends it once it's on again.
   */
  readonly sync?: boolean;
  /** The sync door's own rate budget, apart from `/mcp`'s; each absent number is `sync-door.ts`'s default. */
  readonly syncLimits?: SyncDoorOptions["limits"];
  /**
   * TRY-REVIEW (2026-12-17): the accounts that may open `/admin/demo`, the demo's review page (`admin-demo.ts`):
   * emails or person ids (`HOSTED_ADMIN_ACCOUNTS`). Absent or naming nobody: that page is a 404 for everyone.
   */
  readonly adminAccounts?: readonly string[];
  /**
   * PL2 (2026-12-09): one event per hooks-door wake request (every outcome: its status, or `aborted`) and per
   * plugin zip made, each with the account's `storeTag` (`none` when no key named one) and the time (`now`).
   * The entry point writes each as one stdout line (`main.ts#hooksLine`). Never a key, a body or a wake's text.
   */
  readonly onHooks?: (e: HooksLogEvent) => void;
  /**
   * UP1: the account page's "Bring your local memory" (`move-in.ts`): a file from `counterparts export --move-up`
   * replaces an EMPTY online store. Off unless set; the entry point sets it only from `MOVE_IN=1`, after the security
   * review and a drill of the swap under a real sidecar (Mike's word before it's on anywhere people are).
   */
  readonly moveIn?: boolean;
}

export interface StartOptions {
  /**
   * RESTORE_ON_BOOT: before the sidecar starts, every live store that was
   * opened before and has no database file here is restored from the bucket
   * with this runner (the control databases come back earlier, in the entry
   * point, before anything opens them: `restoreControl`).
   */
  readonly restore?: LitestreamRun;
  /**
   * NEW_BUCKET on a volume that ran with BACKUPS=off (R7;
   * `main.ts#prepareVolume`): `keys.sqlite` records `backups-turned-on` before
   * anything else at this start, and every store opened before it has R5's (f)
   * and (f2) waived, now and at every later start (`Backups#mintRefusal`).
   */
  readonly firstBackup?: boolean;
}

export interface StartReport {
  /** Stores restored now (RESTORE_ON_BOOT). */
  readonly restored: number;
  /** Stores whose restore failed now (RESTORE_ON_BOOT); they wait, the rest start. */
  readonly restoreFailed: number;
  /** Stores that lived and have no key anywhere, and that a new key could bury something of: left out of the backups. */
  readonly keyless: number;
  /** Stores that lived and served with no key anywhere, given one now (every condition of the mint held; R5). */
  readonly minted: number;
  /** Stores opened before whose files are missing, left waiting (no RESTORE_ON_BOOT, or a restore that found nothing). */
  readonly needsRestore: number;
  /**
   * Of those, the ones the bucket holds no replica object of
   * (`App.nothingToRestore`); 0 with backups off, which can't tell. Each is audited
   * (`store.waiting.empty`) and logged by tag (`store.waiting-empty`). Their
   * person's account delete works as for any store; `start-over` is the operator's way to give them a new one.
   */
  readonly waitingEmpty: number;
  /** Registered OAuth clients never used, dropped. */
  readonly clientsSwept: number;
  /** Live stores the bucket's tombstone said were deleted: their deletes were finished. */
  readonly tombstoned: number;
  /** Deleted stores whose key object or replica was still in the bucket (a delete with backups off): removed. */
  readonly leftovers: number;
  /** Copies set aside by a restore or by hand (`control.aside-*`, `*.pre-restore-*`) older than a day: deleted. */
  readonly asideSwept: number;
  /** Keys in keys.sqlite still under HOSTED_KEKS, not the volume KEK (WB1): `migrate-keys` moves them. */
  readonly legacyKeys: number;
}

export interface App {
  readonly server: Server;
  readonly accounts: Accounts;
  readonly pages: Pages;
  readonly oauth: OAuth;
  readonly tenants: Tenants;
  /** PLG1: the hooks door, when `hooksDoor` is on (its held wakes and estimates, for tests and the ops view); else null. */
  readonly hooks: ReturnType<typeof hooksDoor> | null;
  /** ERR1: sign-in and server errors counted by kind (`errors.ts`), whether or not alerts are on. */
  readonly errors: ErrorCounts;
  readonly keys: KeyStore | null;
  readonly backups: Backups | null;
  /**
   * Is this store waiting for a restore (it lived, and its database is missing
   * here)? A product checks it before making its own per-tenant database
   * (`AppBackupOptions.tenantDatabases`): one made now would be kept as it is
   * by the restore, not replaced by the bucket's copy.
   */
  storeWaiting(storeId: string): boolean;
  /**
   * IS THERE NOTHING IN THE BUCKET TO RESTORE THIS STORE FROM? True only when
   * backups are on and the bucket holds no replica object under the store's
   * prefix; FALSE with backups off (no bucket to look in: "can't tell" never
   * reads as "nothing to lose"). The prefix covers the store's own file and
   * all its host databases; with `rel` (one of
   * `tenantDatabases`), under that host database's prefix only. Key objects
   * don't count: a key with nothing under it restores nothing. Reads the
   * bucket (one LIST); an R2 failure throws, so a product treats it as "maybe".
   *
   * For a product's own door in front of an account delete: a store waiting
   * for a restore (`storeWaiting`) with nothing to restore waits forever, so
   * a delete there loses nothing. Hosted's own delete (`deleteAccount`, the
   * account page, a pending delete's erase) never looks at the restore state.
   */
  nothingToRestore(storeId: string, rel?: string): Promise<boolean>;
  /** Start-up work that may touch the network: finish any delete a crash cut short, then backups' `ensureAll`, then (RESTORE_ON_BOOT) restores, then the sidecar. */
  start(opts?: StartOptions): Promise<StartReport>;
  /** `/readyz`'s report. */
  readiness(): Promise<Readiness>;
  /** `/livez`'s report: what the platform's healthcheck restarts the server on. Never backups or keys. */
  liveness(): Readiness;
  /**
   * One look of the upload watch now (its timer does this every `uploadsEveryMs`); a no-op without a sidecar.
   * Resolves once a look has finished, its event sent. A look already out on its LIST is joined, not doubled:
   * that LIST may predate this call, so an upload put just before it may not be seen until the next look.
   */
  lookAtUploads(): Promise<void>;
  /** Delete one person's account and memory, at once, everywhere ("delete everything now"). Idempotent: running it again finishes a delete that failed part-way. */
  deleteAccount(personId: string): Promise<void>;
  /**
   * Delete, the default (R6): the account and store are LOCKED at once (every
   * session and connection stops, nothing opens the store), and erased by
   * `deleteAccount`'s sequence once `DELETE_GRACE_MS` has passed, unless kept.
   * Returns the deadline; null when the person wasn't active.
   */
  scheduleDelete(personId: string): Promise<number | null>;
  /** The undo: a pending delete, before its deadline, back to active (connections stay revoked). */
  keepAccount(personId: string): boolean;
  /** Finish every delete that is due: erases that began and didn't end, and pending deletes whose deadline passed (start-up, and a timer while serving). Returns how many finished. */
  finishPendingDeletes(): Promise<number>;
  /** Erase every chat's delete whose 24-hour hold has passed (HD1): the timer while serving, and tests. Returns how many were erased. */
  finishDueHolds(): Promise<number>;
  /** The looks now due at files beside stores that may still hold erased words (`side-file.ts`): its own timer while serving, and tests. Returns how many are clear now. */
  clearSideFiles(): Promise<number>;
  /** The files now due a writing anew after an erase (`rewrite.ts`): its own timer while serving, and tests. Returns how many were written. */
  rewriteFiles(): Promise<number>;
  /** The tiny writes now due that make the backups let go of what was erased (`backup.ts#LET_GO_STEPS`): the timer while serving, and tests. Returns how many stores got one. */
  letGo(): Promise<number>;
  /** AR1: account events, and deleted accounts' tombstones, past `RETENTION_MS` erased (the timer once a day, and tests). */
  pruneRetention(): Promise<RetentionReport>;
  /** End every reviewer account whose codes have all expired, its connections too (DIR1 review): start-up, the timer while serving, and tests. Returns whom. */
  endExpiredReviewers(): string[];
  /** AL1: run the operator's alert checks now (a sign-up and the timer do this; tests too). A no-op without `AppOptions.alerts`. Never rejects. */
  checkAlerts(): Promise<void>;
  /** EM1: send every day-two nudge now due, within the hour's cap (the timer does this every tick; tests too). Resolves to how many were sent. Never rejects. */
  sendDueNudges(): Promise<number>;
  /** DEMO D1: the demo's frame when `AppOptions.demo` is set (its sweep, its state, for tests and the timer); else null. */
  readonly demo: Demo | null;
  /** RES1a: the residents' frame when `AppOptions.residents` is set; else null. No HTTP door yet (RES1c). RES1b: its `tick` rides the 10-minute timer (off unless `schedule`). */
  readonly residents: Residents | null;
  /** RES1c: the private chat's doors when residents are configured; else null. Its `sweep` rides the 10-minute timer. */
  readonly residentChat: ResidentChat | null;
  close(): Promise<void>;
}

/** What one retention pass did (AR1). Counts only. */
export interface RetentionReport {
  /** Audit rows older than `RETENTION_MS`, deleted. */
  readonly audit: number;
  /** Deleted accounts erased more than `RETENTION_MS` ago, forgotten: tombstone rows, audit rows and `deleted/<id>` markers. */
  readonly forgotten: number;
  /** Expired tombstones left for a later pass: uploads not proven landing yet, the bucket not clean or unreachable. Backups off: every one waits. */
  readonly waiting: number;
}

/** How often the timer runs the retention pass (AR1): once a day is plenty for a 365-day limit. */
export const RETENTION_EVERY_MS = 24 * 60 * 60 * 1000;

/** Is an erase or a hold unfinished in this store? A plain read of its record: no store is opened, and no day is lived. */
function eraseOpen(database: string): boolean {
  const db = openDb(database, { busyTimeoutMs: 100 });
  try {
    if (db.get("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'removal_record'") === undefined) return false;
    return (
      db.get(
        "SELECT 1 FROM removal_record r WHERE r.stage NOT IN ('complete', 'released', 'restored') AND r.seq = (SELECT MAX(x.seq) FROM removal_record x WHERE x.memory_id = r.memory_id) LIMIT 1",
      ) !== undefined
    );
  } finally {
    db.close();
  }
}

export function createApp(opts: AppOptions): App {
  if (!isAbsolute(opts.dataRoot)) throw new Error("the hosted data root must be an absolute path");
  const refused = livePathRefusal(opts.dataRoot, "the hosted data root");
  if (refused !== null) throw new Error(refused);
  // EM2: onboarding mail needs a cookie key, before anything opens: its stop-these-emails links are sealed under the
  // COOKIE_KEYS, and a per-process key would end every link it sent at the next restart (`main.ts` turns it off then).
  if (opts.onboardingMail === true && (opts.cookieKeys === undefined || opts.cookieKeys.length === 0)) {
    throw new Error("onboarding mail needs COOKIE_KEYS (cookieKeys): its stop-these-emails links are sealed under them");
  }
  // Before anything opens: a host database path that escapes its tenant's dir, or is hosted's own, is refused here.
  const tenantDatabases = tenantDatabasePaths(opts.backup?.tenantDatabases);
  // And a server database path that escapes the data root, or is in hosted's own part of it.
  const serverDatabases = serverDatabasePaths(opts.backup?.serverDatabases);
  const publicOrigin = opts.publicOrigin.replace(/\/+$/, "");
  const accounts = new Accounts({ path: join(opts.dataRoot, "control", "accounts.sqlite"), ...(opts.now === undefined ? {} : { now: opts.now }), onboardingMail: opts.onboardingMail === true });
  // DIR1: the first start with the "until the first remember" rule (`pages.ts#setupFinished`); later starts keep it.
  accounts.startSetupRule();
  // ERR1: errors counted by kind, always; the emails only with the alerts' address.
  const errors = new ErrorCounts({ accounts, ...(opts.now === undefined ? {} : { now: opts.now }), ...(opts.alerts?.errorsPerHour === undefined ? {} : { perHour: opts.alerts.errorsPerHour }) });
  const onError = (where: ErrorWhere, store: string | null, err: unknown): void => {
    // Counted inside its own guard (never throws), so the log line below is never lost to a hostile error.
    errors.countServer(where, err);
    opts.onError?.(where, store, err);
  };
  // AL1: the operator's alerts, only when an address is named.
  const alerts =
    opts.alerts === undefined || opts.alerts.to.trim() === ""
      ? null
      : new Alerts({
          ...opts.alerts,
          accounts,
          errors,
          ...(opts.version === undefined ? {} : { version: opts.version }),
          mailer: opts.mailer,
          dataRoot: opts.dataRoot,
          publicOrigin: opts.publicOrigin,
          ...(opts.now === undefined ? {} : { now: opts.now }),
          onEvent: (name, which) => opts.onEvent?.(name, which),
        });
  // ERR1: a kind past its hourly line is emailed at once, not at the next tick.
  if (alerts !== null) errors.onThreshold = () => void alerts.check();
  const keys = opts.backup === undefined ? null : new KeyStore({ path: join(opts.dataRoot, "keys", "keys.sqlite"), wrapper: opts.backup.wrapper });
  const backups =
    opts.backup === undefined || keys === null
      ? null
      : new Backups({
          dataRoot: opts.dataRoot,
          keys,
          objects: opts.backup.objects,
          sealer: opts.backup.sealer,
          bucket: opts.backup.bucket,
          endpoint: opts.backup.endpoint,
          sidecar: opts.backup.sidecar ?? null,
          ...(tenantDatabases.length === 0 ? {} : { tenantDatabases }),
          ...(serverDatabases.length === 0 ? {} : { serverDatabases }),
          liveStores: () => accounts.liveStoreIds(),
          openedBefore: (storeId) => accounts.wasOpened(storeId),
          locked: (storeId) => accounts.storeLocked(storeId),
          openedAt: (storeId) => accounts.openedAt(storeId),
          // Audited, and logged by tag (never the id): what start-up did with a store that had no key anywhere.
          onKeyless: (storeId, outcome) => {
            accounts.audit(accounts.personOfStore(storeId), storeId, outcome === "minted" ? "backup.key.minted" : "backup.keyless", outcome === "minted" ? null : outcome);
            try {
              opts.onEvent?.(outcome === "minted" ? "backup.key.minted" : `backup.keyless.${outcome}`, storeTag(storeId));
            } catch {
              /* a log, not a gate */
            }
          },
          // A host database a forced restore moved aside, or one whose folder resolves outside its tenant's dir: audited, logged by tag.
          onHostDatabase: (storeId, what) => {
            accounts.audit(accounts.personOfStore(storeId), storeId, `backup.host.${what}`, null);
            try {
              opts.onEvent?.(`backup.host.${what}`, storeTag(storeId));
            } catch {
              /* a log, not a gate */
            }
          },
          // A database left out of a start of Litestream until nothing holds it (`Backups.lookBeforeStart`): logged by tag.
          onLeftOut: (storeId, what) => {
            try {
              opts.onEvent?.(`backup.${what}`, storeId === CONTROL_KEY_ID ? "control" : storeTag(storeId));
            } catch {
              /* a log, not a gate */
            }
          },
          ...(opts.backup.leftOutRetryMs === undefined ? {} : { leftOutRetryMs: opts.backup.leftOutRetryMs }),
          ...(opts.backup.leftOutSayMs === undefined ? {} : { leftOutSayMs: opts.backup.leftOutSayMs }),
          // A server database whose folder resolves outside the data root (a symlink): audited with its path, logged.
          onServerDatabase: (rel, what) => {
            accounts.audit(null, null, `backup.server.${what}`, rel);
            try {
              opts.onEvent?.(`backup.server.${what}`, "");
            } catch {
              /* a log, not a gate */
            }
          },
        });
  // Pages and OAuth need each other (the account page lists connections; the
  // Allow page needs the signed-in person), and pages need the delete that
  // needs OAuth and the tenants. Bound late, through these holders.
  let oauth: OAuth | null = null;
  // EM2: the emails' "stop these emails" links, sealed under the cookie keys (every one opens them; onboarding mail
  // without one is refused at the top).
  const unsubscribeTokens = new UnsubscribeTokens(opts.cookieKeys);
  // EM1: a new account's welcome and its day-two nudge, only when the entry point turns it on.
  const onboard =
    opts.onboardingMail === true
      ? onboarding({
          accounts,
          mailer: opts.mailer,
          publicOrigin,
          unsubscribeUrl: (personId, email) => unsubscribeTokens.url(publicOrigin, personId, email),
          // DIR1: a connection that works (a token), not just an Allow: someone who closed the page after Allow
          // (`oauth.ts#arrivalPage`) has a grant and no token, and still gets the nudge.
          connected: (personId) => oauth?.connections.working(personId) ?? false,
          // DIR3: bound late, as `pluginOffered` is made with the plugin's switches below.
          pluginOffered: (personId) => pluginOffered(personId),
          ...(opts.welcomeConnecting === true ? { connectingWelcome: true } : {}),
          onFailed: (which, storeId) => opts.onEvent?.(`mail.${which}.failed`, storeId === null ? "none" : storeTag(storeId)),
        })
      : null;
  let tenantsRef: Tenants | null = null;
  let deleteRef: ((personId: string) => Promise<void>) | null = null;
  let scheduleRef: ((personId: string) => Promise<number | null>) | null = null;
  let keepRef: ((personId: string) => boolean) | null = null;
  // UP1: made once the tenants are (below); the page's door reaches it through this holder.
  let moveInRef: MoveIn | null = null;

  // Export's plaintext copy is made on the data volume (swept at start-up after
  // a crash), never in the container's /tmp.
  const scratchRoot = join(opts.dataRoot, "scratch");
  const downloads = new Downloads();
  const exportStore = async (personId: string): Promise<{ path: string; filename: string; cleanup: () => void }> => {
    const storeId = accounts.person(personId)?.storeId;
    if (storeId === null || storeId === undefined || tenantsRef === null) throw new Error("no store");
    mkdirSync(scratchRoot, { recursive: true, mode: 0o700 });
    const scratch = mkdtempSync(join(scratchRoot, "export-"));
    const cleanup = (): void => rmSync(scratch, { recursive: true, force: true });
    try {
      const target = join(scratch, "out");
      const report = await tenantsRef.withTenant(storeId, {}, (t, server) => t.serial(async () => exportCoreStore(server.counterpart.store, { target, plaintext: true })));
      const file = report.ok ? readdirSync(target).find((n) => n.endsWith(".sqlite")) : undefined;
      if (file === undefined) throw new Error("export failed");
      return { path: join(target, file), filename: `counterparts-${new Date().toISOString().slice(0, 10)}.sqlite`, cleanup };
    } catch (err) {
      // Also when the store is locked or gone by the time its turn comes.
      cleanup();
      throw err;
    }
  };

  // THE READABLE DOWNLOAD (OWN1): the tree `counterparts export --markdown
  // --plaintext` writes, zipped. Built from a COPY, never the live file: the
  // tenant's serial queue (export's door) holds only for `VACUUM INTO`; the
  // copy is then opened as an observer, rendered by the local exporter's own
  // code, and zipped. Everything sits in one scratch dir on the data volume
  // (outside the tenant's folder, so off its quota), removed on every path.
  const exportReadable = async (personId: string): Promise<{ path: string; filename: string; cleanup: () => void }> => {
    const storeId = accounts.person(personId)?.storeId;
    if (storeId === null || storeId === undefined || tenantsRef === null) throw new Error("no store");
    const tenants = tenantsRef;
    mkdirSync(scratchRoot, { recursive: true, mode: 0o700 });
    const scratch = mkdtempSync(join(scratchRoot, "export-"));
    const cleanup = (): void => rmSync(scratch, { recursive: true, force: true });
    try {
      const copyDir = join(scratch, "copy");
      mkdirSync(copyDir, { mode: 0o700 });
      const copied = await tenants.withTenant(storeId, {}, (t, server) =>
        t.serial(async () => vacuumInto(paths.operational(server.counterpart.store.dir), join(copyDir, DATABASE_FILE))),
      );
      if (!copied.ok) throw new Error("export copy failed");
      const copy = Store.open({ dir: copyDir, observer: true });
      let report;
      try {
        report = exportCoreStore(copy, { target: join(scratch, "out"), markdown: true, plaintext: true });
      } finally {
        copy.close();
      }
      if (!report.ok) throw new Error("export failed");
      const name = `counterparts-${new Date().toISOString().slice(0, 10)}`;
      const zip = join(scratch, `${name}.zip`);
      zipDirectory(join(scratch, "out"), zip, name);
      // Only the zip waits for its reader.
      for (const made of [copyDir, join(scratch, "out")]) rmSync(made, { recursive: true, force: true });
      try {
        opts.onEvent?.("export.readable", storeTag(storeId));
      } catch {
        /* a log, not a gate */
      }
      return { path: zip, filename: `${name}.zip`, cleanup };
    } catch (err) {
      cleanup();
      try {
        opts.onEvent?.("export.readable.failed", storeTag(storeId));
      } catch {
        /* a log, not a gate */
      }
      throw err;
    }
  };

  // PLG1-Q1: who is offered the plugin download (everyone the switch allows, unless `hooksPluginOnly` names them).
  const pluginFor = pluginAllowlist(opts.hooksPluginOnly, (personId) => accounts.person(personId)?.email ?? null);
  // DIR3: whether the account page offers this person the plugin's download: the same locks as `hooksPluginZip`.
  const pluginOffered = (personId: string): boolean => opts.hooksDoor === true && opts.hooksPluginDownload === true && cloudPluginPresent() && pluginFor(personId);
  // DEMO D2: the demo is made after the pages (it needs the delete path); the pages reach it through this.
  let demoRef: Demo | null = null;
  const linkCounts = new LinkCounts({ accounts, ...(opts.now === undefined ? {} : { now: opts.now }), ours: (opts.ourAddresses ?? OUR_ADDRESSES).map(likeOf), onFailed: () => opts.onEvent?.("links.count.failed", "") });
  /** A person's log hears which of their computers can still sync: one disconnected, or cut off with the rest by a delete since undone, has left. Also with the switch off: or it would be waited for when it is on again. */
  const noteComputersLeft = async (personId: string): Promise<void> => {
    await onLog(personId, async (log) => {
      const all = (await oauth?.connections.computers(personId)) ?? [];
      log.stillSignedIn(all.filter((c) => c.active).map((c) => c.id), all.map((c) => c.id));
    }, { evenOff: true });
  };
  /** A turn on a person's log, where they have one. Null: they don't, or it couldn't be, which is reported. */
  const onLog = async <T>(personId: string, fn: (log: StoreLog) => T | Promise<T>, how: { readonly evenOff?: boolean } = {}): Promise<T | null> => {
    const storeId = accounts.person(personId)?.storeId ?? null;
    if ((opts.sync !== true && how.evenOff !== true) || storeId === null) return null;
    try {
      // Most have none, and are not opened for it.
      if (!hasLog(join(tenantDir(tenants.root, storeId), "store", DATABASE_FILE))) return null;
      return await tenants.withTenant(storeId, {}, (target, server) =>
        target.serial(async () => {
          const log = new StoreLog(server.counterpart.store);
          return log.started() ? await fn(log) : null;
        }),
      );
    } catch (err) {
      onError("tenant", storeTag(storeId), err);
      return null;
    }
  };
  const pages = accountPages({
    accounts,
    downloads,
    storeSize: (personId: string): number => {
      const storeId = accounts.person(personId)?.storeId;
      return storeId === null || storeId === undefined || tenantsRef === null ? 0 : storeBytes(tenantDir(tenantsRef.root, storeId));
    },
    mailer: opts.mailer,
    publicOrigin,
    // The forms' key from the current cookie key, so a restart keeps them (H1); none named: random per process.
    csrf: opts.cookieKeys?.[0] === undefined ? new Csrf() : new Csrf(csrfKey(opts.cookieKeys[0])),
    ...(opts.trustProxy === undefined ? {} : { trustProxy: opts.trustProxy }),
    connections: {
      list: (personId: string): Promise<ConnectionView[]> => oauth?.connections.list(personId) ?? Promise.resolve([]),
      computers: async (personId: string): Promise<ConnectionView[]> => {
        const all = (await oauth?.connections.computers(personId)) ?? [];
        const names = all.length === 0 ? null : await onLog(personId, (log) => log.names());
        return all.map((c) => ({ ...c, client: names?.get(c.id) ?? c.client, ...(opts.sync === true && names?.has(c.id) !== true ? { joined: false as const } : {}) }));
      },
      ...(opts.sync !== true
        ? {}
        : {
          renameComputer: async (personId: string, id: string, name: string): Promise<boolean> => (await onLog(personId, (log) => log.rename(id, name))) === true,
          waiting: (personId: string): Promise<Waiting | null> => onLog(personId, (log) => log.waiting()),
          clearWaiting: async (personId: string, shown: string): Promise<number | null> => {
            const n = await onLog(personId, (log) => log.clearWaiting(shown));
            if (n !== null && n > 0) accounts.audit(personId, accounts.person(personId)?.storeId ?? null, "sync.waiting.cleared", `${String(n)} cleared`);
            return n;
          },
          }),
      disconnect: async (personId: string, id: string): Promise<void> => {
        const computer = (await oauth?.connections.computers(personId))?.some((c) => c.id === id) ?? false;
        await oauth?.connections.disconnect(personId, id);
        if (computer) await noteComputersLeft(personId);
      },
    },
    // ACC2: the app a pending sign-in is for, for "Use a different email"'s sign-in line.
    pendingLabel: (uid: string): Promise<string | null> => oauth?.pendingLabel(uid) ?? Promise.resolve(null),
    pendingClaudeAi: (uid: string): Promise<boolean> => oauth?.pendingClaudeAi(uid) ?? Promise.resolve(false),
    onConnectSignInRefused: (uid, reason) => oauth?.signInRefused(uid, reason),
    onConnectCodeUsed: (uid) => oauth?.signedInByCode(uid),
    ...(backups === null ? {} : { onSignup: (_personId: string, storeId: string) => backups.ensureStore(storeId) }),
    // AL1: a new account may cross a spots threshold. Not awaited: an alert never delays a sign-up.
    ...(alerts === null ? {} : { onCreated: () => void alerts.check() }),
    linkCounts,
    // EM1: the welcome, once, after the sign-up's first sign-in. The send is not awaited; DIR3's one local read
    // first (`pages.ts#signIn`: is the pending sign-in a claude.ai connect?) is, so the page waits on that read only.
    ...(onboard === null ? {} : { onWelcome: (personId: string, how: { readonly claudeAiConnect: boolean }) => void onboard.welcome(personId, how) }),
    // DEMO D2: "Keep this one" (`demo.ts#finishKeep`), only with the demo on this server.
    ...(opts.demo === undefined
      ? {}
      : {
          keep: {
            pending: (req: IncomingMessage) => demoRef?.keepPending(req) ?? null,
            bind: (demoPersonId: string, linkId: string, until: number) => demoRef?.bindKeep(demoPersonId, linkId, until),
            finish: (req: IncomingMessage, linkId: string, personId: string, created: boolean) => (demoRef === null ? Promise.resolve(null) : demoRef.finishKeep(req, linkId, personId, created)),
          },
        }),
    exportStore,
    exportReadable,
    ...(opts.moveIn === true
      ? {
          moveIn: {
            precheck: (personId: string, declared: number | null, how: { together: boolean }) => (moveInRef === null ? Promise.resolve({ ok: false as const, status: 503, words: MOVE_IN_WORDS.failed }) : moveInRef.precheck(personId, declared, how)),
            take: (personId: string, body: AsyncIterable<Buffer>, declared: number, how: { together: boolean }) => (moveInRef === null ? Promise.resolve({ ok: false as const, status: 503, words: MOVE_IN_WORDS.failed }) : moveInRef.take(personId, body, declared, how)),
            mayMerge: (personId: string) => moveInRef?.mayMerge(personId) === true,
            wayBack: (personId: string) => moveInRef?.wayBack(personId) ?? null,
            doing: (personId: string) => moveInRef?.doing(personId) ?? null,
            undo: async (personId: string) => {
              await noteComputersLeft(personId);
              return moveInRef === null ? { ok: false as const, status: 503, words: MOVE_IN_WORDS.failed } : moveInRef.undo(personId);
            },
          },
        }
      : {}),
    // PLG1: the hooks keys' section and forms, only with the hooks door on.
    ...(opts.hooksDoor === true ? { hooksKeys: accounts.hooksKeys } : {}),
    // PLG1: the cloud plugin with a new key inside, only with both switches on and the plugin's files present
    // (a checkout, or the image since PLG1-Q1), and only for the accounts `hooksPluginOnly` names when it's set.
    ...(opts.hooksDoor === true && opts.hooksPluginDownload === true && cloudPluginPresent()
      ? {
          hooksPluginFor: pluginFor,
          hooksPluginZip: (personId: string) => {
            // The page asks `hooksPluginFor` first; this is the second lock, before any key is made.
            if (!pluginFor(personId)) return { ok: false as const, reason: "not-live" as const };
            const made = accounts.hooksKeys.issue(personId, "plugin download");
            if (!made.ok) return made;
            try {
              const zip = cloudPluginZip({ key: made.key, url: publicOrigin, scratchRoot: join(opts.dataRoot, "scratch") });
              // PL2: one line per zip made, by the account's store tag.
              try {
                const storeId = accounts.person(personId)?.storeId ?? null;
                opts.onHooks?.({ what: "plugin.zip", acct: storeId === null ? "none" : storeTag(storeId), at: (opts.now ?? Date.now)() });
              } catch {
                /* a log, not a gate */
              }
              return { ok: true as const, zip };
            } catch (err) {
              // No zip, so no one holds this key: revoke it rather than leave a live key nobody has. A revoke
              // that fails too is told on its own; the zip's error is the one that answers (PLG1-F, review of 12-03).
              try {
                accounts.hooksKeys.revoke(personId, made.id);
              } catch (revokeErr) {
                onError("route", null, revokeErr);
              }
              throw err;
            }
          },
        }
      : {}),
    ...(opts.exportSendMs === undefined ? {} : { exportSendMs: opts.exportSendMs }),
    ...(opts.exportIdleMs === undefined ? {} : { exportIdleMs: opts.exportIdleMs }),
    deleteAccount: (personId: string) => (deleteRef === null ? Promise.reject(new Error("not ready")) : deleteRef(personId)),
    scheduleDelete: (personId: string) => (scheduleRef === null ? Promise.reject(new Error("not ready")) : scheduleRef(personId)),
    keepAccount: (personId: string) => (keepRef === null ? false : keepRef(personId)),
    // The operator's log line for a delete's email that didn't send (R9): the store's tag, never the address.
    onDeleteMailFailed: (storeId: string | null) => opts.onEvent?.("delete.mail.failed", storeId === null ? "none" : storeTag(storeId)),
    ...(opts.now === undefined ? {} : { now: opts.now }),
  });
  oauth = createOAuth({
    publicOrigin,
    accounts,
    pages,
    pluginOffered,
    ...(opts.sync === true ? { sync: true } : {}),
    ...(opts.arrivalPage === undefined ? {} : { arrivalPage: opts.arrivalPage }),
    onSyncSignOut: (personId) => noteComputersLeft(personId),
    arrivalCounts: linkCounts,
    storePath: join(opts.dataRoot, "control", "oauth.sqlite"),
    ...(opts.trustProxy === undefined ? {} : { trustProxy: opts.trustProxy }),
    ...(opts.cookieKeys === undefined ? {} : { cookieKeys: opts.cookieKeys }),
    ...(opts.cimdFetch === undefined ? {} : { fetch: opts.cimdFetch }),
    onError: (event, err) => {
      if (event === "server_error") {
        // The library's own 500: counted once, as `server.oauth.<Name>`, and logged like any other (`auth`).
        errors.countServer("oauth", err);
        opts.onError?.("auth", null, err);
        return;
      }
      let code: unknown;
      try {
        code = err !== null && typeof err === "object" ? (err as { error?: unknown }).error : undefined;
      } catch {
        /* other */
      }
      errors.count(oauthKind(event, code) ?? "other");
    },
    onConnection: (event, detail) => opts.onEvent?.(event, "none", detail),
  });
  // PLG1: the hooks door is made after the tenants; until then a close has nothing of it to drop.
  let hooksForget: (storeId: string) => void = () => undefined;
  // RES1a: how a resident's store opens (`residents.ts#residentStoreHooks`), the same for `main.ts import`.
  const resident = residentStoreHooks(accounts);
  // A store in use may have something erased, by a call or by its worker: its backup is owed the writes that let go of it
  // (`backup.ts#LET_GO_STEPS`). Told at its open, its close, and each tick in between. A store never backed up is owed none.
  const oweLetGo = (storeId: string): void => {
    if (backups !== null && keys?.wrapped(storeId) != null) accounts.oweLetGo(storeId, LET_GO_STEPS, LET_GO_EVERY_MS);
  };
  const tenants = new Tenants({
    root: join(opts.dataRoot, "tenants"),
    ...(opts.now === undefined ? {} : { now: opts.now }),
    ...(opts.embedder === undefined ? {} : { embedder: opts.embedder }),
    ...(opts.spawner === undefined ? {} : { spawner: opts.spawner }),
    ...(opts.maxOpenStores === undefined ? {} : { maxOpen: opts.maxOpenStores }),
    // A demo visitor's store starts with the demo's starter notes (`startDemoStore`, TRY7), a resident's with none (`startResidentStore`,
    // RES1a); every other as the product says.
    newStore: (server, storeId) => {
      const kind = accounts.kindOfStore(storeId);
      if (kind === "demo") startDemoStore(server);
      else if (kind === "resident") startResidentStore(server);
      else (opts.newStore ?? startNewStore)(server, storeId);
    },
    // The person's own zone; a demo visitor's store has none.
    zoneFor: (storeId) => (accounts.kindOfStore(storeId) === "demo" ? null : (accounts.person(accounts.personOfStore(storeId) ?? "")?.timeZone ?? null)),
    ...(opts.nights === undefined ? {} : { nights: opts.nights }),
    // RES1a: a resident's store runs its own nights (`residents.ts`): the engine never tells its wake to run one.
    // Every other store keeps the app-wide setting.
    nightsFor: resident.nightsFor,
    // RES1a: a resident moved in from Claude Code opens in the folder it lived in (`ResidentRow.place`), and keeps its
    // own starter notes when the steward said so at its import.
    placeFor: resident.placeFor,
    keepToldWords: resident.keepToldWords,
    ...(opts.shares === undefined ? {} : { shares: opts.shares }),
    ...(opts.sharesPerWeek === undefined ? {} : { sharesPerWeek: opts.sharesPerWeek }),
    ...(opts.sameLinks === true ? { sameLinks: true } : {}),
    ...(opts.storeClock === undefined ? {} : { storeClock: opts.storeClock }),
    ...(opts.sessionTtlMs === undefined ? {} : { sessionTtlMs: opts.sessionTtlMs }),
    ...(opts.wakeBudgetBytes === undefined ? {} : { wakeBudgetBytes: opts.wakeBudgetBytes }),
    // DEMO D1: a demo visitor's store assembles every wake at session start (`DEMO_WAKE_BUDGET_BYTES`).
    // RES1a: a resident's too, at Claude Code's budget (`RESIDENT_WAKE_BUDGET_BYTES`), the wake it lived on.
    wakeBudgetFor: (storeId) => {
      const kind = accounts.kindOfStore(storeId);
      return kind === "demo" ? DEMO_WAKE_BUDGET_BYTES : resident.wakeBudgetFor(storeId);
    },
    // A store that lived and lost its files waits for a restore rather than
    // starting over (and being replicated over its own backup).
    openedBefore: (storeId) => accounts.wasOpened(storeId),
    // PLG1: a store's handle closed; the hooks door drops what it held for it (built below, so told late).
    onEvent: (name, storeId) => {
      if (name === "tenant.close") hooksForget(storeId);
      oweLetGo(storeId);
    },
    // Sync: what was done online enters the account's log, and what the person's computers sent is applied.
    ...(opts.sync === true
      ? {
          sync: true,
          afterTurn: async (server, storeId) => {
            const { store } = server.counterpart;
            try {
              const due = await settle(store, () => sideFiles.owe(storeId));
              if (due !== null) accounts.noteRemovalDue(storeId, due);
            } finally {
              // Words an erase took out of what sync keeps, or of a row it changed: both files are written anew for them by the
              // pass that does so for any erase. Once begun it isn't begun again here, or the index would never get its turn.
              if (owingToSync(store.syncRead((t) => t.get(DELETE_KEY.RECLAIM))) !== null && accounts.rewrite(storeId) === null) rewrites.owe(storeId);
            }
          },
          // Whatever it would have been due for is not known now, and its words wait for a time limit: a turn of its own soon.
          onAfterTurnFailed: (storeId, err) => {
            onError("tenant", storeTag(storeId), err);
            accounts.noteRemovalDue(storeId, (opts.now ?? Date.now)() + SETTLE_RETRY_MS);
          },
        }
      : {}),
    // A store whose account is set to be deleted is kept and never opened (R6).
    locked: (storeId) => accounts.storeLocked(storeId),
    // A chat's delete (HD1): when its erase falls due, for the timer below.
    onRemovalHeld: (storeId, at) => {
      accounts.noteRemovalDue(storeId, at);
      accounts.audit(accounts.personOfStore(storeId), storeId, "removal.held", null);
    },
    onEraseWaiting: (storeId, at) => accounts.noteRemovalDue(storeId, at),
    // A reviewer's account (DIR1, `main.ts reviewer`): its store fills with the sample at its first
    // open, through the tools, before any call; cleared once it ran, so it never runs twice.
    seed: (storeId) => (accounts.seedOf(storeId) === "sample" ? (server) => seedSample(server) : null),
    onSeed: (storeId, ok) => {
      if (ok) accounts.clearSeed(storeId);
      accounts.audit(accounts.personOfStore(storeId), storeId, ok ? "sample.seeded" : "sample.seed.failed", null);
      try {
        opts.onEvent?.(ok ? "sample.seeded" : "sample.seed.failed", storeTag(storeId));
      } catch {
        /* a log, not a gate */
      }
    },
    onCreated: (storeId) => {
      // A store's dir made while the server runs is a sign-up's (already in the
      // sidecar's configuration) or a store started over (`main.ts start-over`,
      // left out while it waited): that one gets its key and a place in the
      // configuration now, or nothing replicates it until some other reload
      // (the #653 re-review, N1). Marked after, so a store with no key anywhere
      // gets a new one: it starts over as new.
      if (backups === null || backups.inConfig(storeId)) {
        accounts.markOpened(storeId);
        return;
      }
      // DEMO D1: a demo visitor's store is never backed up (`accounts.ts#UNBACKED_KINDS`): no key, no place in the
      // sidecar's configuration. Marked opened as any store is; it is never in `liveStoreIds`, so no restore waits for it.
      if (accounts.unbackedStore(storeId)) {
        accounts.markOpened(storeId);
        return;
      }
      void backups
        .ensureStore(storeId)
        .catch(() => {
          accounts.audit(accounts.personOfStore(storeId), storeId, "backup.ensure.failed", null);
          // An operator reading the logs sees it too (R3): the event and the tag, never the id, an address or the error.
          try {
            opts.onEvent?.("backup.ensure.failed", storeTag(storeId));
          } catch {
            /* a log, not a gate */
          }
        })
        .finally(() => accounts.markOpened(storeId));
    },
  });
  tenantsRef = tenants;
  tenants.startSweeping();
  if (opts.moveIn === true) {
    moveInRef = new MoveIn({
      merging: opts.sync === true,
      dataRoot: opts.dataRoot,
      accounts,
      tenants,
      backups,
      defaultQuota: opts.mcpLimits?.quotaBytes ?? STORE_QUOTA_BYTES,
      // Staging builds the vectors when this server's tenants have them, so the first open has nothing to redo.
      embed: opts.embedder !== undefined && opts.embedder !== null,
      // Logged by tag; a refusal's reason is a word of ours ("too-big", "not-empty"), a failure's its stage and
      // error class (`stage=wal error=busy`), never the file's, a message or the id.
      onEvent: (name, tag, detail) => {
        try {
          opts.onEvent?.(name, tag, detail);
        } catch {
          /* a log, not a gate */
        }
      },
    });
  }
  const o = oauth;
  // EVERY WAY AN ACCOUNT'S CONNECTIONS END ENDS ITS HOOKS KEYS TOO (PLG1): a delete's lock, a delete, a
  // reviewer's end. The keys first (a local write), so a revoke on the OAuth side that throws can't leave them
  // alive; a Keep brings neither back.
  const revokeAll = (personId: string): void => {
    accounts.hooksKeys.revokeAll(personId);
    o.revokeAll(personId);
  };

  /**
   * DELETE, THE DEFAULT: LOCKED AT ONCE, ERASED IN 24 HOURS (R6, Mike
   * 2026-10-27; it replaces 10-26's "at once, everywhere" as the default, which
   * stays as "delete everything now"). In order:
   *   1. the person and store turn `pending-delete` with a durable deadline,
   *      and every web session ends (one transaction);
   *   2. every grant is revoked, so every connection stops on its next call;
   *   3. the store's handle drains and closes and its worker is dropped. It
   *      isn't retired: the lock is the accounts row (`Tenants.locked`), so it
   *      holds across a restart and lifts with a keep.
   * The files, the key and the backups are untouched (the sidecar keeps the
   * store in its configuration), so a keep loses nothing. The erase is the
   * sequence below, begun by `finishPendingDeletes` once the deadline passes.
   */
  const scheduleDelete = async (personId: string): Promise<number | null> => {
    const deadline = accounts.markPendingDelete(personId);
    if (deadline === null) return null;
    // From here the delete has taken effect (durably). What follows can fail or
    // be cut short by a crash; each failure is audited, the person still gets
    // the done page, and `lockPending` (every tick, and a keep) heals it (#659 review).
    lockPending(personId, true);
    return deadline;
  };
  scheduleRef = scheduleDelete;

  /**
   * A pending delete's lock, made whole: every grant revoked, the store's handle
   * closed and its worker dropped. Idempotent and cheap; run at the delete,
   * before a keep, and for every pending person on each finish tick, so a revoke
   * that failed (or a process that died between the commit and the revoke)
   * never leaves a pending person's connections alive. The close isn't awaited:
   * a call holding the store while a slow body arrives is refused when it lands
   * (the door's gate and the queue's check), and the delete page doesn't wait for it.
   */
  const lockPending = (personId: string, closeAll = false): void => {
    try {
      revokeAll(personId);
    } catch {
      accounts.audit(personId, null, "delete.lock.revoke.failed", null);
    }
    for (const storeId of accounts.storesToDelete(personId)) {
      if (!closeAll && !tenants.isOpen(storeId)) continue; // the delete itself always closes (it drops the worker too)
      void tenants.close(storeId).catch(() => accounts.audit(personId, storeId, "delete.lock.close.failed", null));
    }
  };

  /**
   * Keep: the grants are revoked FIRST (again: a revoke that failed at the delete
   * must not come back to life with the account), then the account is kept. A
   * revoke that throws keeps nothing (the page says try again).
   */
  const keepAccount = (personId: string): boolean => {
    if (accounts.person(personId)?.state !== "pending-delete") return false;
    revokeAll(personId);
    return accounts.keep(personId);
  };
  keepRef = keepAccount;

  /**
   * DELETE EVERYTHING NOW, AND THE ERASE AT A DEADLINE (design §5.4). In order,
   * each step audited by code:
   *   1. every session and connection stops (the person is marked deleting —
   *      durably, the store turns `deleting` — and every grant is revoked),
   *      and a download under way ends, its file gone;
   *   2. the store is retired (never re-opened in this process) and its handle
   *      drains and closes;
   *   3. backups: out of the sidecar, the key file, the local wrapped DEK, the
   *      wrapped-key object in R2, the whole replica prefix in R2;
   *   4. the tenant dir is removed;
   *   5. the account: identities, sessions and links deleted, tombstones left.
   * Every step is idempotent. If one throws (a crash, R2 down), the store stays
   * `deleting`: it is never given a new key, and `finishPendingDeletes` runs the
   * whole sequence again at start-up and on a timer until it ends.
   */
  const inFlight = new Map<string, Promise<void>>();
  const runDelete = async (personId: string): Promise<void> => {
    accounts.markDeleting(personId);
    revokeAll(personId);
    // What is being downloaded is a copy of the memory: it stops, and the file goes with the rest.
    downloads.end(personId);
    const stores = accounts.storesToDelete(personId);
    // Retired before anything is awaited, so a move-in about to swap (`move-in.ts`, its last check) sees it.
    for (const storeId of stores) tenants.retire(storeId);
    for (const storeId of stores) {
      // THE MOVE-IN'S HOLD (UP1 review M2): a swap in progress finishes or stands down before the files go.
      const release = await tenants.hold(storeId);
      try {
        await tenants.close(storeId);
        // A store that was never backed up (a demo visitor's) has nothing in the bucket: no LIST, no tombstone object.
        if (backups !== null && !accounts.unbackedStore(storeId)) {
          const gone = await backups.removeStore(storeId);
          accounts.audit(personId, storeId, "delete.backups", String(gone));
        }
        rmSync(tenantDir(tenants.root, storeId), { recursive: true, force: true });
        accounts.audit(personId, storeId, "delete.store", null);
      } finally {
        release();
      }
    }
    accounts.markDeleted(personId);
  };
  const deleteAccount = (personId: string): Promise<void> => {
    const running = inFlight.get(personId);
    if (running !== undefined) return running;
    const p = runDelete(personId).finally(() => inFlight.delete(personId));
    inFlight.set(personId, p);
    return p;
  };
  deleteRef = deleteAccount;

  /** `App.nothingToRestore`: replica objects only (the key objects say nothing of what a restore would bring); false with backups off. */
  const nothingToRestore = async (storeId: string, rel?: string): Promise<boolean> => {
    if (!STORE_ID.test(storeId)) throw new Error("not a store id");
    if (rel !== undefined && !tenantDatabases.includes(rel)) throw new Error("not one of backup.tenantDatabases");
    // Backups off: there is no bucket to look in, so this can't tell, and "can't tell" never reads as "nothing to lose".
    if (backups === null) return false;
    return (await backups.objectsUnder(rel === undefined ? replicaPrefix(storeId) : tenantDatabasePrefix(storeId, rel))) === 0;
  };
  /**
   * A REVIEWER'S CODES ALL EXPIRED (DIR1 review): the account ends as `reviewer revoke` ends it, its
   * connections too, so a token made with the code stops at its next call. At start-up and every tick.
   */
  const endExpiredReviewers = (): string[] => {
    try {
      const ended = accounts.endExpiredReviewers();
      for (const personId of ended) revokeAll(personId);
      return ended;
    } catch {
      return []; // the next tick
    }
  };

  const finishPendingDeletes = async (): Promise<number> => {
    // Pending deletes whose deadline has passed begin their erase here: `due`
    // turns them `deleting` only if the deadline is still passed and nobody
    // kept the account, in one statement. A deadline still ahead is left alone,
    // whatever restarted or failed meanwhile: never early.
    for (const personId of accounts.dueDeletes()) accounts.markDeleting(personId, { due: true });
    // Every delete still pending: its lock made whole again (a revoke that failed, a crash between the two writes).
    for (const personId of accounts.pendingDeletePeople()) lockPending(personId);
    let done = 0;
    for (const personId of accounts.pendingDeletes()) {
      try {
        await deleteAccount(personId);
        done += 1;
      } catch {
        accounts.audit(personId, null, "delete.retry.failed", null);
      }
    }
    return done;
  };
  /**
   * A CHAT'S DELETES, ERASED AFTER THEIR HOLD (HD1, 2026-11-04). `remember`'s
   * `remove` only hides a memory (a `held` row); this erases each one whose
   * 24 hours have passed, with the console's own removal, in the store's
   * serial queue — the same door export takes. Only stores the control
   * database says have one due (`stores.removal_due_at`, set at the hold),
   * so an idle store is opened only when it must be: a worker-only sweep
   * would wait for a wake that a quiet person never brings. A locked store
   * (a pending account delete) is left: the account erase takes everything,
   * holds included, and a keep brings the deadline back to this timer.
   * Audited by counts, never an id of a memory. Returns how many were erased.
   */
  /**
   * Holds already said to be overdue, by store and memory, so the log line
   * comes once per hold, not every tick (ROADMAP 11:55). In memory: a restart
   * says each still-overdue one once more. Never logged itself.
   */
  const overdueSaid = new Set<string>();
  // What an erase leaves in the file beside the store while backups read it (`side-file.ts`).
  const sideFiles = new SideFiles({
    accounts,
    databaseOf: (id) => join(tenantDir(tenants.root, id), "store", DATABASE_FILE),
    aside: (id, fn) => tenants.aside(id, fn),
    now: opts.now ?? Date.now,
    onError: (id, err) => onError("tenant", storeTag(id), err),
    // An erase whose time was lost (an older build swept in between) in a store nobody opens: the sweep is given one.
    onFirstLook: (id, database) => {
      if (accounts.removalDueAt(id) === null && eraseOpen(database)) accounts.noteRemovalDue(id, (opts.now ?? Date.now)());
    },
    // An erase that waited only for that is complete now (`cli/removal.ts#finishBeside`). Its store is opened only when the timer
    // has one due there, which a waiting erase always leaves: a start looks at every store.
    onClear: async (id) => {
      if (accounts.removalDueAt(id) === null) return;
      await tenants.withTenant(id, { ours: true }, (t, server) =>
        // What is due stays: the sweep works out its next time itself.
        t.serial(async () => void finishBeside(server.counterpart.store, { overwritten: [paths.operational(server.counterpart.store.dir)] })),
      );
    },
    ...(opts.startClearing === undefined ? {} : { startHelper: opts.startClearing }),
  });
  // What an erase leaves in the store's files themselves (`rewrite.ts`).
  const rewrites = new Rewrites({
    accounts,
    fileOf: (id, file) => paths[file === "store" ? "operational" : "cache"](join(tenantDir(tenants.root, id), "store")),
    aside: (id, fn) => tenants.aside(id, fn),
    quietFor: (id) => tenants.quietFor(id),
    now: opts.now ?? Date.now,
    onError: (id, err) => onError("tenant", storeTag(id), err),
    onBeside: (id) => sideFiles.owe(id),
    onDone: (id, marks, rounds) =>
      tenants.withTenant(id, { ours: true }, (t, server) =>
        t.serial(async () => {
          const { store } = server.counterpart;
          // Cleared since the file was new: then nothing of it is left. Else the round it was written in, and never the one it
          // is in by now: nothing begins that one anew for it, and it would be waited for without end.
          const round = accounts.sideFile(id) === null ? null : rounds.store;
          finishFiles(store, { marks, at: (opts.now ?? Date.now)(), rounds: { ...(round === null ? {} : { store: round }), ...(rounds.index === null ? {} : { index: rounds.index }) } });
          // Another erase since, or words that sync took out meanwhile.
          if (filesWaiting(store).length > 0 || filesOwed(store) !== null || owingToSync(store.syncRead((s) => s.get(DELETE_KEY.RECLAIM))) !== null) return false;
          // The time of the next sweep, which had counted on this.
          if (indexOwedSince(store) === null) accounts.setRemovalDue(id, eraseWaitsAt(store));
          // In this turn: what comes in right after it may owe the files again (`afterTurn`).
          accounts.rewriteClear(id);
          return true;
        }),
      ),
    ...(opts.startRewriting === undefined ? {} : { startHelper: opts.startRewriting }),
  });
  /** One pass at a time: it lets other calls in between its steps, so the timer can come round before it is done. */
  let duePass: Promise<number> | null = null;
  const finishDueHolds = (): Promise<number> =>
    (duePass ??= eraseDueHolds().finally(() => {
      duePass = null;
    }));
  const eraseDueHolds = async (): Promise<number> => {
    let erased = 0;
    for (const storeId of accounts.removalsDue()) {
      const personId = accounts.personOfStore(storeId);
      // A store waiting for a restore can't open; it is left due, unaudited, until it is back.
      if (accounts.wasOpened(storeId) && !existsSync(join(tenantDir(tenants.root, storeId), "store", DATABASE_FILE))) continue;
      // A computer whose sign-in ran out told nobody. Nothing is opened for a store that has no log.
      if (personId !== null) await noteComputersLeft(personId);
      try {
        const report = await tenants.withTenant(storeId, { ours: true }, async (t, server) => {
          const now = (opts.now ?? Date.now)();
          // It never waits for a file the backup has open, or writes one anew here: everyone would wait (`wait`, `files`).
          const steps = sweepSteps(server.counterpart.store, { now, wait: false, files: "later" });
          const others = (): Promise<unknown> => new Promise((r) => setImmediate(r));
          const last = (swept: HoldSweepReport): HoldSweepReport => {
            // Only what was erased now begins it anew; a sweep that finds it owed already leaves it.
            if (swept.files && (swept.erased.length > 0 || accounts.rewrite(storeId) === null)) rewrites.owe(storeId);
            // `swept.beside`: the databases whose `-wal` still has an erased memory's words, by path. The store's own is
            // cleared by `sideFiles` (`onClear` then says `complete`). Owed once: an erase swept again while it waits doesn't
            // begin that wait anew.
            if (swept.beside.includes(paths.operational(server.counterpart.store.dir)) && (swept.erased.length > 0 || accounts.sideFile(storeId) === null)) sideFiles.owe(storeId);
            // Until then the sweep looks again by itself (`nextAt`), and an erase it keeps waiting for is told after a day.
            // A HOLD WHOSE ERASE KEEPS FAILING IS SEEN (ROADMAP 11:55): once
            // it is 48 h past its erase time, or claimed by an erase that
            // didn't finish (`overdueHolds`, R1-a), one codes-only log line
            // per hold — the store's tag and the event, never the memory.
            for (const h of overdueHolds(server.counterpart.store, now)) {
              const key = `${storeId}\u0000${h.id}`;
              if (overdueSaid.has(key)) continue;
              overdueSaid.add(key);
              opts.onEvent?.("removal.overdue", storeTag(storeId));
            }
            // INSIDE the store's queue, beside the sweep: a hold written by a
            // call queued behind it sets its own due time after this, never
            // before it — so this can't wipe a new hold's time and leave it
            // waiting for a wake.
            accounts.setRemovalDue(storeId, swept.nextAt);
            return swept;
          };
          // A PIECE AT A TIME, and each in this store's queue for itself: between two, everybody's calls get in, this
          // person's too. The last one and what it found are noted in one turn.
          try {
            for (;;) {
              // Before the first too: another person's sweep may have just ended.
              await others();
              const swept = await t.serial(async () => {
                const step = steps.next();
                return step.done === true ? last(step.value) : null;
              });
              if (swept !== null) return swept;
            }
          } finally {
            // Locked in between: what it was at stays claimed, and is taken up again.
            steps.return(null as never);
          }
        });
        erased += report.erased.length;
        if (report.erased.length > 0) {
          sideFiles.owe(storeId);
          const unchased = report.erased.reduce((n, e) => n + e.unchased, 0);
          accounts.audit(personId, storeId, "removal.erased", `${String(report.erased.length)} erased, ${String(unchased)} surfaces unchased`);
        }
        // A failed erase keeps its claim and is tried again after a backoff
        // (an hour, doubling, at most a day: `claimRetryAfter`), so this store
        // isn't reopened every tick; audited at its FIRST failure only (R8).
        const firsts = report.failed.filter((f) => f.attempt === 1);
        // Codes only (G1 L6): `why` is already a short constant (`failureCode`),
        // and anything else is written as "error", never its words.
        if (firsts.length > 0) accounts.audit(personId, storeId, "removal.failed", `${String(firsts.length)} failed: ${firsts.map((f) => (/^[A-Za-z0-9_.-]{1,40}$/.test(f.why) ? f.why : "error")).join(", ")}`);
      } catch {
        // Locked meanwhile, waiting for a restore, or a store that would not
        // open: left due, so the next tick tries again.
        accounts.audit(personId, storeId, "removal.sweep.failed", null);
      }
    }
    return erased;
  };
  /** The copy of a memory from before a move-in was put together with it goes after its day, whether or not move-ins are switched on now. */
  const sweepBeforeMerges = (): void => {
    try {
      sweepBefore(tenants.root, Date.now());
    } catch (err) {
      onError("tenant", null, err);
    }
  };
  /**
   * THE BACKUPS LET GO OF WHAT WAS ERASED (`backup.ts#LET_GO_STEPS`): each store with a write due gets it. Made first,
   * counted after: a crash between makes one twice, never loses one. One that can't be made now (locked, not streamed)
   * stays due. Returns how many stores got theirs.
   */
  let lettingGo = false;
  let controlLetGoAt: number | null = null;
  const letGo = async (): Promise<number> => {
    if (backups === null || lettingGo) return 0;
    lettingGo = true;
    let made = 0;
    try {
      for (const id of tenants.openIds()) oweLetGo(id);
      const now = (opts.now ?? Date.now)();
      if (controlLetGoAt === null || now - controlLetGoAt >= LET_GO_EVERY_MS) {
        try {
          backups.letGoControl();
          controlLetGoAt = now;
        } catch {
          /* the next tick */
        }
      }
      for (const id of accounts.letGoDue()) {
        // The list may be long after a deploy: the server answers between two.
        await new Promise<void>((r) => setImmediate(r));
        if (closing) break;
        try {
          if (!backups.letGo(id)) continue;
          accounts.letGoMade(id, LET_GO_EVERY_MS);
          made += 1;
        } catch {
          /* the next tick */
        }
      }
    } finally {
      lettingGo = false;
    }
    return made;
  };
  /**
   * At a start, before Litestream's (which moves the files' times): a store owed nothing that we know of may still have had
   * something erased, by a build from before this (or one rolled back to), or by a command run while the server was
   * stopped. Its first write is due now when it has no row; otherwise when its database isn't as the last clean stop left
   * it. After a stop that wasn't clean: when it changed after its last write here (Litestream's own checkpoint follows that
   * by a minute or so, hence the quarter hour).
   */
  const oweLetGoSince = (): void => {
    if (backups === null) return;
    for (const id of accounts.liveStoreIds()) {
      const changed = backups.changedAt(id);
      if (changed === null || !accounts.wasOpened(id)) continue;
      const had = accounts.letGoOwed(id);
      if (had === null) accounts.oweLetGo(id, LET_GO_STEPS, 0);
      else if (changed !== had.leftAt && changed > had.nextAt - LET_GO_EVERY_MS + 15 * 60_000) oweLetGo(id);
    }
  };
  let closing = false;
  let retryTimer: ReturnType<typeof setInterval> | null = null;
  let uploadsTimer: ReturnType<typeof setInterval> | null = null;
  let started = false;
  // Uploads landing, not only the sidecar running (G3; INTERFACE-GAPS §7).
  const uploads =
    opts.backup?.sidecar === undefined || opts.backup.sidecar === null
      ? null
      : new UploadWatch({
          objects: opts.backup.objects,
          heartbeat: () => accounts.heartbeat(),
          ...(backups === null ? {} : { prefix: () => backups.controlPrefix("accounts.sqlite") }),
          now: opts.now ?? Date.now,
          ...(opts.uploadsStaleMs === undefined ? {} : { staleAfterMs: opts.uploadsStaleMs }),
          ...(opts.onUploads === undefined ? {} : { onEvent: opts.onUploads }),
        });
  /**
   * AR1 (Mike, 2026-11-10): THE 12-MONTH LIMIT. Audit rows older than
   * `RETENTION_MS` go, live accounts' and deleted ones' alike. A deleted
   * account erased more than `RETENTION_MS` ago is forgotten: its stores'
   * `deleted/<id>` markers in the bucket first, then its audit rows and its
   * tombstone rows in one transaction (a marker that fails to go leaves the
   * rows that name it, for the next pass). Only when the marker is no longer
   * needed (CONTRACT §31c):
   *   - uploads are proven landing (`UploadWatch#rose`): the bucket's accounts
   *     database is then this one, with the delete in it, so no restore can
   *     bring the account back;
   *   - the bucket holds nothing of the store (a leftover is erased first, with
   *     the delete's own `removeStore`, and checked again).
   * Backups off: no bucket to prove anything against, so tombstones wait.
   */
  let pruning: Promise<RetentionReport> | null = null;
  /** The last pass's waiting count: `retention.waiting` is logged when it changes, not every tick. */
  let lastWaiting = 0;
  const runRetention = async (): Promise<RetentionReport> => {
    const audit = accounts.pruneAudit();
    let forgotten = 0;
    let waiting = 0;
    // Counts and codes only, never an id: a line naming the person would be a new trace of them.
    const failed = (code: "r2" | "leftover" | "forget"): void => {
      try {
        opts.onEvent?.("retention.failed", code);
      } catch {
        /* a log, not a gate */
      }
    };
    for (const t of accounts.expiredTombstones()) {
      if (backups === null || opts.backup === undefined || uploads === null || !uploads.rose()) {
        waiting += 1;
        continue;
      }
      // The guard BEFORE any bucket call: only a deleted person, a year past the erase, with no live store, ever reaches removeStore.
      if (!accounts.forgettable(t.personId)) continue;
      let step: "r2" | "leftover" = "r2";
      try {
        for (const id of t.storeIds) {
          if ((await backups.objectsLeft(id)) > 0) await backups.removeStore(id);
          if ((await backups.objectsLeft(id)) > 0) {
            step = "leftover";
            throw new Error("the bucket still holds some of it");
          }
          await opts.backup.objects.delete(tombstoneObject(id));
        }
      } catch {
        // R2 down, or a leftover that wouldn't go: tried again at the next pass. No audit row: it would name the person again.
        failed(step);
        waiting += 1;
        continue;
      }
      if (accounts.forget(t.personId)) forgotten += 1;
      else {
        failed("forget");
        waiting += 1;
      }
    }
    if (waiting !== lastWaiting) {
      try {
        if (waiting > 0) opts.onEvent?.("retention.waiting", String(waiting));
      } catch {
        /* a log, not a gate */
      }
      lastWaiting = waiting;
    }
    return { audit, forgotten, waiting };
  };
  const pruneRetention = (): Promise<RetentionReport> => {
    pruning ??= runRetention().finally(() => {
      pruning = null;
    });
    return pruning;
  };
  let retentionAt: number | null = null;
  /** The timer's daily pass. One with tombstones waiting is tried again at the next tick. */
  const retentionTick = (): void => {
    const now = (opts.now ?? Date.now)();
    if (pruning !== null || (retentionAt !== null && now - retentionAt < RETENTION_EVERY_MS)) return;
    retentionAt = now;
    void pruneRetention().then(
      (r) => {
        // Retried each tick only with an upload watch (a sidecar): without one nothing can be proven, so the next day.
        if (r.waiting > 0 && uploads !== null) retentionAt = null;
      },
      () => {
        retentionAt = null;
      },
    );
  };
  const limits = new McpLimits({
    ...opts.mcpLimits,
    // The person's memory only (`limits.ts#storeBytes`): never the derived cache, pre-upgrade snapshots or Litestream's files.
    sizeOf: (storeId) => storeBytes(tenantDir(tenants.root, storeId)),
    quotaOf: (storeId) => accounts.quotaOf(storeId),
    ...(opts.now === undefined ? {} : { now: opts.now }),
  });

  /** The checks `/livez` and `/readyz` share: start-up, and the control databases through the handles held open. */
  const coreChecks = (): Record<string, string> => {
    const checks: Record<string, string> = { started: started ? "ok" : "starting" };
    try {
      accounts.ping();
      o.store.ping();
      checks["control"] = "ok";
    } catch {
      checks["control"] = "down";
    }
    return checks;
  };
  // `waits` is said and stays ready: one store's database is held, which no restart helps, should a platform restart on `/readyz`.
  const report = (checks: Record<string, string>): Readiness => ({ ready: Object.values(checks).every((v) => v === "ok" || v === "off" || v === "waits"), checks });
  /**
   * `/livez`: Railway asks it all the time and restarts the server when it keeps failing (docs/hosted/RUNBOOK.md, "The
   * healthcheck"), so it is red only when this process doesn't answer or its control databases' handles don't work.
   * Left out, because a restart would make each worse:
   *   - backups: a restart doesn't bring R2 back, and a start needs R2;
   *   - the keys: with `keys.sqlite` damaged, people already signed in keep working, and the next start refuses;
   *   - a control database file damaged or gone: the process may still answer, and the next start wouldn't.
   * `/readyz` says the first two, for people and the alarm.
   */
  const liveness = (): Readiness => report(coreChecks());
  /** The error code each file's last fresh look failed with, so a lasting failure is one log line, not one per ask. */
  const lookFailed = new Map<string, string>();
  /** node:sqlite puts SQLite's number in `errcode` (its `code` is always ERR_SQLITE_ERROR); bun puts its name in `code`. */
  const sqliteCode = (err: unknown): string => {
    const e = err as { code?: unknown; errcode?: unknown } | null | undefined;
    const code = String(e?.errcode ?? e?.code ?? "");
    return /^\w{1,40}$/.test(code) ? code : "unknown";
  };
  /**
   * Can this database file still be opened and read? Opened anew, read-only, because the handles held open keep
   * answering from memory after the file is gone or damaged. It reads the schema and one table's root, so damage
   * elsewhere, or in a page the -wal still has a good copy of, isn't seen. `exec`, not `prepare`: under bun a statement
   * left to the collector keeps the closed file open.
   * Through SQLite, never `fs`: SQLite keeps a descriptor whose close would drop this process's locks on the file, and
   * `fs` wouldn't. A locked file is a busy moment, not a failure.
   * A failure is logged when it starts or its code changes: the check's name and the code, never the message (it can
   * hold a path).
   */
  const fileReads = (check: "control" | "keys", dir: string, name: string, table: string): boolean => {
    try {
      const db = openReadOnly(join(opts.dataRoot, dir, name), false);
      try {
        // A missing table throws, so an emptied file doesn't pass.
        db.exec(`SELECT 1 FROM ${table} LIMIT 1`);
      } finally {
        db.close();
      }
      lookFailed.delete(name);
      return true;
    } catch (err) {
      if (isLocked(err)) return true;
      const code = sqliteCode(err);
      if (lookFailed.get(name) !== code) {
        lookFailed.set(name, code);
        try {
          opts.onEvent?.("readyz.look.failed", check, `code=${code}`);
        } catch {
          /* a log, not a gate */
        }
      }
      return false;
    }
  };
  // `/readyz` alerts people and must restart nothing: the platform's healthcheck has to ask `/livez` (RUNBOOK).
  const readiness = async (): Promise<Readiness> => {
    const checks = coreChecks();
    if (keys === null) checks["keys"] = "off";
    else {
      try {
        keys.storeIds();
        // The ring opened every key at start-up (`ensureAll` refuses otherwise), so started ⇒ loaded.
        checks["keys"] = started ? "ok" : "starting";
      } catch {
        checks["keys"] = "down";
      }
    }
    if (!fileReads("control", "control", "accounts.sqlite", "people") || !fileReads("control", "control", "oauth.sqlite", "oidc")) checks["control"] = "down";
    if (keys !== null && !fileReads("keys", "keys", "keys.sqlite", "store_keys")) checks["keys"] = "down";
    const sidecar = opts.backup?.sidecar ?? null;
    // "waits": some database is left out of the backups until nothing holds it (`Backups.lookBeforeStart`).
    // "stale": the sidecar runs, and no upload has been seen landing in R2 for `uploadsStaleMs` (`UploadWatch`; cached, no R2 call here).
    checks["backups"] = sidecar === null ? "off" : sidecar.up?.() === false ? "down" : uploads?.state() === "stale" ? "stale" : backups?.waits() === true ? "waits" : "ok";
    return report(checks);
  };

  /**
   * A use of the memory (a tool call, a hooks wake): the day in `last_seen_on` (CN1), and (TRY-REVIEW part 4) the
   * demo's "first connect" count when it is the first use ever of an account whose sign-up came from the demo. A count,
   * never a gate: nothing here can change the call.
   */
  /** DIR1: people whose setup is already marked done in this process, so a remember reads the audit once per person. */
  const setupNoted = new Set<string>();
  const seen = (personId: string): void => {
    let first = false;
    try {
      first = accounts.lastSeenOn(personId) === null;
    } catch {
      /* a count, not a gate */
    }
    if (!accounts.noteSeen(personId) || !first) return;
    try {
      if (accounts.attributionOf(personId).source === "demo") accounts.dayCounts.add(DEMO_POT, new Date((opts.now ?? Date.now)()).toISOString().slice(0, 10), DEMO_COUNT.firstConnect);
    } catch {
      /* a count, not a gate */
    }
  };

  // PLG1: the hooks door (wake only), with the hooks keys; only with `hooksDoor` on. Its own rate budget.
  const hooks =
    opts.hooksDoor === true
      ? hooksDoor({
          accounts,
          tenants,
          ...(opts.hooksLimits === undefined ? {} : { limits: opts.hooksLimits }),
          ...(opts.now === undefined ? {} : { now: opts.now }),
          ...(opts.hooksMonotonic === undefined ? {} : { monotonic: opts.hooksMonotonic }),
          // The day of the last wake (LW1), written when the hook says the wake was shown, not before.
          onWakeGiven: (personId) => void accounts.noteWake(personId),
          // A wake answered is a use of the memory, as `/mcp`'s tool call is (the onboarding nudge reads it).
          onAnswered: (personId) => seen(personId),
          onError,
          onSettingUnreadable: (store) => opts.onEvent?.("hooks.setting-unreadable", store),
          // PL2: each wake request's one log line.
          ...(opts.onHooks === undefined ? {} : { onWakeDone: (e) => opts.onHooks?.({ what: "hooks.wake", ...e, at: (opts.now ?? Date.now)() }) }),
        })
      : null;
  if (hooks !== null) hooksForget = hooks.forget;
  const sync =
    opts.sync === true
      ? syncDoor({ authenticate: o.authenticateSync, nameKept: o.nameKept, replaced: o.connections.disconnect, tenants, room: limits, onError, ...(opts.syncLimits === undefined ? {} : { limits: opts.syncLimits }), ...(opts.now === undefined ? {} : { now: opts.now }) })
      : null;
  // DEMO D1: the /try/ demo's frame, only when the entry point hands in its options.
  const demo =
    opts.demo === undefined
      ? null
      : new Demo(
          {
            dataRoot: opts.dataRoot,
            publicOrigin,
            accounts,
            tenants,
            deleteAccount,
            mailer: opts.mailer,
            ...(opts.alerts?.to === undefined ? {} : { alertTo: opts.alerts.to }),
            ...(opts.trustProxy === undefined ? {} : { trustProxy: opts.trustProxy }),
            ...(opts.now === undefined ? {} : { now: opts.now }),
            onEvent: (name, detail) => {
              try {
                opts.onEvent?.(name, "", detail);
              } catch {
                /* a log, not a gate */
              }
            },
            // CRISIS-DOWN: a failed crisis check, by reason, in ERR1's counts (the digest, and the hourly line).
            countError: (kind) => errors.count(kind),
            onError: (err) => onError("route", null, err),
          },
          opts.demo,
        );
  demoRef = demo;
  // RES1a: the residents' frame, only when the entry point hands in its options.
  const residents =
    opts.residents === undefined
      ? null
      : new Residents(
          {
            accounts,
            tenants,
            mailer: opts.mailer,
            ...(opts.alerts?.to === undefined ? {} : { alertTo: opts.alerts.to }),
            ...(opts.now === undefined ? {} : { now: opts.now }),
            // RES1b: each resident's read-only work folder, on the volume.
            workRoot: residentWorkRoot(opts.dataRoot),
            onEvent: (name) => {
              try {
                opts.onEvent?.(name, "");
              } catch {
                /* a log, not a gate */
              }
            },
          },
          opts.residents,
        );
  // RES1c: the private chat's doors (`/resident/<name>/state|turn|close`), with the residents' frame. Every door
  // answers as an unknown path while residents are off (no key), for a resident that doesn't exist, or without a link.
  const residentChat =
    residents === null || opts.residents === undefined
      ? null
      : new ResidentChat(
          {
            residents,
            accounts,
            on: () => opts.residents?.model != null,
            ...(opts.now === undefined ? {} : { now: opts.now }),
            onError: (err) => onError("route", null, err),
          },
          { origins: opts.residents.chat?.origins ?? [DEMO_SITE_ORIGIN], ...(opts.residents.chat?.turnsPerHour === undefined ? {} : { turnsPerHour: opts.residents.chat.turnsPerHour }), ...(opts.residents.chat?.readsPerHour === undefined ? {} : { readsPerHour: opts.residents.chat.readsPerHour }) },
        );
  const server = createHostedServer({
    tenants,
    publicOrigin,
    authenticate: o.authenticate,
    // THE DASHBOARD (HD2): the local dashboard's page and views, read-only, for the signed-in owner.
    routes: [faviconRoute(), openaiChallengeRoute(opts.openaiChallenge), ...(hooks === null ? [] : [hooks]), ...(sync === null ? [] : [sync]), ...(demo === null ? [] : [demo.route]), ...(residentChat === null ? [] : [residentChat.route]), adminDemoRoute({ personOf: (req) => pages.personOf(req), isAdmin: adminAllowlist(opts.adminAccounts, (personId) => accounts.person(personId)?.email ?? null), demo, publicOrigin, ...(opts.now === undefined ? {} : { now: opts.now }) }), countsRoute({ accounts, token: opts.countsToken, ...(opts.now === undefined ? {} : { now: opts.now }), ...(opts.demo === undefined ? {} : { demo: (at: number) => demoCountsBlock(accounts.dayCounts, accounts.spend, at) }) }), unsubscribeRoute({ accounts, tokens: unsubscribeTokens }), o.route, pages.route, dashboardRoute({ pages, accounts, tenants, connections: (personId: string): Promise<ConnectionView[]> => oauth?.connections.list(personId) ?? Promise.resolve([]), onError: (storeId, err) => onError("route", storeId === null ? null : storeTag(storeId), err) }), notFoundRoute],
    limits,
    readiness,
    liveness,
    ...(opts.allowedOrigins === undefined ? {} : { allowedOrigins: opts.allowedOrigins }),
    ...(opts.onCall === undefined ? {} : { onCall: opts.onCall }),
    // The day of each person's last wake (LW1): a read, and a write once a day at most.
    onWake: (personId) => void accounts.noteWake(personId),
    // The day of each person's last tool call (CN1): the counts' "used" and "active". A write once a day at most.
    onToolCall: (personId) => seen(personId),
    // DIR1: the first remember that lands folds the account page's setup steps (one audit row, once per person).
    onRemember: (personId) => {
      if (setupNoted.has(personId)) return;
      accounts.noteSetupDone(personId, "remember");
      setupNoted.add(personId);
    },
    onError,
    ...(opts.onEvent === undefined ? {} : { onEvent: opts.onEvent }),
    ...(opts.logForwardedFor === undefined ? {} : { logForwardedFor: opts.logForwardedFor }),
  });
  return {
    server,
    accounts,
    pages,
    oauth: o,
    tenants,
    hooks,
    errors,
    keys,
    backups,
    async start(startOpts: StartOptions = {}): Promise<StartReport> {
      rmSync(scratchRoot, { recursive: true, force: true });
      const asideSwept = sweepAside(opts.dataRoot, tenants.root, (opts.now ?? Date.now)(), tenantDatabases, serverDatabases);
      // No sidecar until the restores are done (`Backups.hold`; the #653 review, L2).
      backups?.hold();
      // Every live store whose database is here has lived: mark it (a database
      // from before `opened_at`, or a mark whose write failed, heals here).
      // BEFORE the turn-on fact below (the #661 re-check, P7): a store marked
      // after it would never count as opened before backups were turned on.
      // Local, the accounts database only.
      const dbOf = (id: string): string => join(tenantDir(tenants.root, id), "store", DATABASE_FILE);
      for (const id of accounts.liveStoreIds()) if (existsSync(dbOf(id))) accounts.markOpened(id);
      // Turning backups on (R7): recorded before anything is made or put, so a
      // start cut short anywhere after it is still known as one.
      if (startOpts.firstBackup === true) keys?.recordFact("backups-turned-on");
      let tombstoned = 0;
      let leftovers = 0;
      if (backups !== null) {
        // A store the bucket says was deleted is deleted, whatever a restored
        // accounts database says (the #653 review, M1): its delete is finished.
        for (const id of await backups.tombstoned()) {
          const personId = accounts.personOfStore(id);
          if (personId === null) continue;
          accounts.markDeleting(personId);
          accounts.audit(personId, id, "delete.tombstone", null);
          tombstoned += 1;
        }
      }
      // Deletes first: a half-deleted store must be gone before backups look for live ones.
      await finishPendingDeletes();
      if (backups !== null) {
        // A delete that ran with backups off left its key object and replica in
        // the bucket (the #653 review, M2): removed now.
        // Only deletes that never cleaned the bucket (no `delete.backups`, no
        // earlier leftovers pass): the check doesn't grow with every delete (N4).
        // One that fails is audited and left for the next start, never a crash
        // loop for everyone (N2).
        for (const id of accounts.deletedStoreIds()) {
          if (accounts.storeAudited(id, ["delete.backups", "delete.leftovers"])) continue;
          try {
            if ((await backups.objectsLeft(id)) > 0) {
              await backups.removeStore(id);
              leftovers += 1;
            }
            accounts.audit(accounts.personOfStore(id), id, "delete.leftovers", null);
          } catch {
            accounts.audit(accounts.personOfStore(id), id, "delete.leftovers.failed", null);
          }
        }
      }
      let restored = 0;
      let restoreFailed = 0;
      let keyless = 0;
      let minted = 0;
      if (backups !== null) {
        // Keys first (this volume's, or brought back by recover-keys; minted for a store
        // that served with none, when nothing can be buried), then restores
        // while no sidecar runs, then the sidecar on the whole configuration.
        ({ keyless, minted } = await backups.ensureAll({ reload: false }));
        if (startOpts.restore !== undefined) {
          // Every missing live store, marked or not: `-if-replica-exists` makes a
          // store with no replica a no-op. One that fails is counted and left
          // waiting; it never stops the others' start.
          for (const id of backups.missingStores()) {
            try {
              const r = await backups.restore(id, startOpts.restore);
              // The STORE'S file landed, not only a host database (an empty store replica beside a host one): only then is it opened.
              const landed = r.restored > 0 && existsSync(backups.dbPaths(id)[0]!);
              // Per store, as the report counts: 1 (the store came back), `host` (only a host database did), 0 (nothing).
              accounts.audit(null, id, "store.restored", landed ? "1" : r.restored > 0 ? "host" : "0");
              if (landed) {
                accounts.markOpened(id);
                // The cache rebuild (a re-embed of every row) runs now, before
                // the server listens, not on some person's first call. Not for a
                // store locked by a pending delete: nothing opens it, and its
                // marker rebuilds the cache at its first open after a keep.
                if (!accounts.storeLocked(id)) await tenants.withTenant(id, {}, async () => undefined);
              }
              // Stores, not files (a host's own databases come back with their store).
              if (landed) restored += 1;
            } catch {
              accounts.audit(null, id, "store.restore.failed", null);
              restoreFailed += 1;
            }
          }
        }
        oweLetGoSince();
        await backups.release();
      }
      // The sidecar runs from here: the upload watch's grace starts now. Its first look (the baseline) isn't
      // awaited: a slow R2 must not add to the boot, and the grace clock doesn't need the baseline.
      if (uploads !== null) {
        uploads.begin();
        void uploads.look();
        if (uploadsTimer === null) {
          uploadsTimer = setInterval(() => void uploads.look(), opts.uploadsEveryMs ?? UPLOADS_EVERY_MS);
          uploadsTimer.unref?.();
        }
      }
      const waiting = accounts.liveStoreIds().filter((id) => accounts.wasOpened(id) && !existsSync(dbOf(id)));
      const needsRestore = waiting.length;
      // A WAITING STORE WITH NOTHING TO RESTORE waits forever: said, so an operator sees it (audited, logged by tag).
      // A LIST that fails is skipped (the next start looks again), never a failed start. Backups off: nothing to look in, nothing said.
      let waitingEmpty = 0;
      for (const id of backups === null ? [] : waiting) {
        try {
          if (!(await nothingToRestore(id))) continue;
        } catch {
          continue;
        }
        waitingEmpty += 1;
        // Audited once per store (the log line says it at every start).
        if (!accounts.storeAudited(id, ["store.waiting.empty"])) accounts.audit(accounts.personOfStore(id), id, "store.waiting.empty", null);
        try {
          opts.onEvent?.("store.waiting-empty", storeTag(id));
        } catch {
          /* a log, not a gate */
        }
      }
      // The briefings a stop cut off before their refresh (`refresh.ts`).
      tenants.resumeRefreshes(accounts.liveStoreIds(), (id) => (accounts.storeLocked(id) ? null : {}));
      const clientsSwept = o.store.sweepClients();
      endExpiredReviewers();
      sweepBeforeMerges();
      // Sync: every store with a log has a turn of its own soon, so none waits for its person after a time with the switch off.
      if (opts.sync === true) for (const id of accounts.liveStoreIds()) if (hasLog(dbOf(id))) accounts.noteRemovalDue(id, (opts.now ?? Date.now)() + SETTLE_RETRY_MS);
      // RES1e: open conversations that kept their lines come back after a restart (a resident with transcripts on).
      await residentChat?.reload();
      sideFiles.start(backups === null ? [] : accounts.liveStoreIds());
      rewrites.start();
      if (retryTimer === null) {
        retryTimer = setInterval(() => {
          void finishPendingDeletes();
          void finishDueHolds();
          // One that `main.ts sync-empty` noted, a process of its own.
          rewrites.wake();
          sweepBeforeMerges();
          void letGo().catch(() => undefined);
          // A new store whose backup set-up failed isn't backed up until this finishes it (`Backups.finishSetups`).
          void backups?.finishSetups().then(({ finished, failed }) => {
            for (const [ids, name] of [[finished, "backup.ensure.finished"], [failed, "backup.ensure.failed"]] as const)
              for (const id of ids) {
                if (name === "backup.ensure.finished") accounts.audit(accounts.personOfStore(id), id, name, null);
                try {
                  opts.onEvent?.(name, storeTag(id));
                } catch {
                  /* a log, not a gate */
                }
              }
          }).catch(() => undefined);
          // A host database made since the last tick (`Backups.refresh`): reloads only when the configuration changed.
          if (backups !== null && (backups.tenantDatabases.length > 0 || backups.serverDatabases.length > 0)) void backups.refresh().catch(() => {
              try {
                opts.onEvent?.("backup.refresh.failed", "");
              } catch {
                /* a log, not a gate */
              }
            });
          retentionTick();
          endExpiredReviewers();
          // AL1: a `spots set` from another process, and the volume filling, are seen here; ERR1: the error emails.
          void alerts?.check();
          // ERR1: the day's error counts kept across a deploy (without alerts too).
          if (alerts === null) errors.flush();
          // EM1: day-two nudges now due.
          void onboard?.sweep();
          // DEMO D1: visitors whose last message is 14 days old, erased.
          void demo?.sweep().catch(() => undefined);
          // RES1b: the residents' tick (idle closes, owed nights, due beats). A no-op unless RESIDENT_SCHEDULE=on.
          void residents?.tick().catch(() => undefined);
          // RES1c: idle private chats closed (their lines gone), whatever RESIDENT_SCHEDULE says.
          void residentChat?.sweep().catch(() => undefined);
          // RES1e: kept conversations forgotten a day ago, erased from their residents' diaries.
          void residents?.eraseForgotten().catch(() => undefined);
          try {
            o.store.sweepClients();
          } catch {
            /* the next tick */
          }
        }, opts.finishEveryMs ?? 10 * 60 * 1000);
        retryTimer.unref?.();
      }
      started = true;
      const legacyKeys = keys?.notOnCurrent() ?? 0;
      return { restored, restoreFailed, keyless, minted, needsRestore, waitingEmpty, clientsSwept, tombstoned, leftovers, asideSwept, legacyKeys };
    },
    readiness,
    liveness,
    storeWaiting: (storeId) => accounts.wasOpened(storeId) && !existsSync(join(tenantDir(tenants.root, storeId), "store", DATABASE_FILE)),
    nothingToRestore,
    lookAtUploads: async () => {
      await uploads?.look();
    },
    deleteAccount,
    scheduleDelete,
    keepAccount,
    finishPendingDeletes,
    finishDueHolds,
    clearSideFiles: () => sideFiles.run(),
    rewriteFiles: () => rewrites.run(),
    letGo,
    pruneRetention,
    endExpiredReviewers,
    checkAlerts: () => alerts?.check() ?? Promise.resolve(),
    sendDueNudges: () => onboard?.sweep() ?? Promise.resolve(0),
    demo,
    residents,
    residentChat,
    async close(): Promise<void> {
      started = false;
      closing = true;
      uploads?.stop();
      if (retryTimer !== null) clearInterval(retryTimer);
      retryTimer = null;
      await pruning?.catch(() => undefined);
      await rewrites.stop();
      await sideFiles.stop();
      if (uploadsTimer !== null) clearInterval(uploadsTimer);
      uploadsTimer = null;
      await tenants.closeAll();
      // A retry still waiting on the bucket must not start the sidecar again (`Backups.reload`).
      backups?.hold();
      await opts.backup?.sidecar?.stop();
      if (backups !== null) {
        try {
          accounts.letGoLeft(accounts.liveStoreIds().flatMap((id) => ((changed) => (changed === null ? [] : [{ id, changed }]))(backups.changedAt(id))));
        } catch {
          /* the next start goes by the times alone */
        }
      }
      demo?.close();
      o.close();
      keys?.close();
      errors.flush();
      accounts.close();
    },
  };
}

/** What decides whether this volume's control databases are the bucket's (`controlVolume`). */
export interface ControlVolume {
  /** The bucket has the control key object (`keys/control.sealed`, or `.wrapped` from before WB1): something has backed up control databases there. */
  readonly bucketKey: boolean;
  /** This volume's `keys.sqlite` holds the control key: it is the volume that wrote them. */
  readonly localKey: boolean;
  /** The control databases present here. */
  readonly present: readonly string[];
}

export async function controlVolume(dataRoot: string, backup: AppBackupOptions): Promise<ControlVolume> {
  const bucketKey = (await backup.objects.get(keyObject(CONTROL_KEY_ID))) !== null || (await backup.objects.get(legacyKeyObject(CONTROL_KEY_ID))) !== null;
  const keysPath = join(dataRoot, "keys", "keys.sqlite");
  let localKey = false;
  if (existsSync(keysPath)) {
    const keys = new KeyStore({ path: keysPath, wrapper: backup.wrapper });
    localKey = keys.wrapped(CONTROL_KEY_ID) !== null;
    keys.close();
  }
  return { bucketKey, localKey, present: CONTROL_DATABASES.filter((db) => existsSync(join(dataRoot, "control", db))) };
}

/** The refusal for a volume with control databases that aren't the bucket's, or null. */
export function foreignControlRefusal(dataRoot: string, v: ControlVolume): string | null {
  if (!v.bucketKey || v.localKey || v.present.length === 0) return null;
  return `refused: this volume has ${v.present.join(" and ")} but not the key that wrote the bucket's backups, so they aren't the bucket's. With the server stopped, run recover-keys --control-aside <new label> with the recovery private key (it moves control/ aside first), then deploy once with RESTORE_ON_BOOT=1 (docs/hosted/RUNBOOK.md, If a start refuses).`;
}

/**
 * THE CONTROL DATABASES, BACK FROM THE BUCKET (OL2b), before anything opens
 * them: `accounts.sqlite` and `oauth.sqlite`, under the `control` key, which
 * this volume holds (since WB1 `recover-keys` brings it back from its sealed copy
 * after a volume is lost; a `.wrapped` one from before WB1 is still adopted while
 * HOSTED_KEKS opens it). The entry point runs it for `restore control`,
 * `restore --all`, and at a RESTORE_ON_BOOT start.
 *
 * THE KEY IS ADOPTED ONLY WHEN NO CONTROL FILE HERE IS KEPT (the #653 review,
 * H1). A volume without the control key that holds a control database (made
 * by an `invite` on a lost volume) is refused, unless `force` replaces every
 * file: keeping that file and adopting the key would make it "the bucket's",
 * and the next serve would replicate it over the real one.
 */
export async function restoreControl(
  dataRoot: string,
  backup: AppBackupOptions,
  run: LitestreamRun,
  opts: { force?: boolean; missingOnly?: boolean; onServerDatabase?: (rel: string, what: "set-aside" | "outside") => void } = {},
): Promise<{ restored: number; empty: number; kept: number; server: { restored: number; empty: number; kept: number } }> {
  if (opts.force !== true) {
    const refusal = foreignControlRefusal(dataRoot, await controlVolume(dataRoot, backup));
    if (refusal !== null) throw new Error(refusal.replace(/^refused: /, ""));
  }
  const keys = new KeyStore({ path: join(dataRoot, "keys", "keys.sqlite"), wrapper: backup.wrapper });
  try {
    const b = new Backups({
      dataRoot,
      keys,
      objects: backup.objects,
      sealer: backup.sealer,
      bucket: backup.bucket,
      endpoint: backup.endpoint,
      sidecar: null,
      ...(backup.serverDatabases === undefined ? {} : { serverDatabases: backup.serverDatabases }),
      ...(opts.onServerDatabase === undefined ? {} : { onServerDatabase: opts.onServerDatabase }),
      liveStores: () => [],
    });
    // THE SERVER DATABASES FIRST, control's own LAST (as #834 put the store's file last): a restore cut short
    // leaves control missing, which every start refuses on. One here is kept, unless `force` (`restoreServer`).
    // `restore`'s own refusal of a control file in place, said before anything of the server's is touched.
    if (opts.force !== true && opts.missingOnly !== true && b.dbPaths(CONTROL_KEY_ID).some((p) => existsSync(p))) await b.restore(CONTROL_KEY_ID, run);
    const server = await b.restoreServer(run, opts.force === true ? { force: true } : {});
    const own = await b.restore(CONTROL_KEY_ID, run, { ...(opts.force === undefined ? {} : { force: opts.force }), ...(opts.missingOnly === undefined ? {} : { missingOnly: opts.missingOnly }) });
    return { ...own, server };
  } finally {
    keys.close();
  }
}

/** How long a copy set aside by a restore is kept: past the "purged within 24 hours" promise it would break. */
export const ASIDE_KEEP_MS = 24 * 60 * 60 * 1000;

/**
 * COPIES SET ASIDE, SWEPT AFTER A DAY (the #653 re-review, N5): `control.aside-*`
 * (the RUNBOOK's override moves `control/` there) and every `*.pre-restore-*`
 * (`--force` moves a file there). They hold addresses and memories outside the
 * 24 h purge, so they go a day after they were set aside: by the time in the
 * name for a `pre-restore` copy, by the change time (a rename sets it) for an
 * `aside` dir. Returns how many went. `overrides/` (CONTROL_ASIDE's used
 * labels, `main.ts#controlAside`) is never listed: a guard swept with its copy
 * would re-arm a forgotten override (R3).
 */
export function sweepAside(dataRoot: string, tenantsRoot: string, now: number, tenantDatabases: readonly string[] = [], serverDatabases: readonly string[] = []): number {
  let swept = 0;
  const gone = (path: string, at: number): void => {
    if (!Number.isFinite(at) || now - at < ASIDE_KEEP_MS) return;
    rmSync(path, { recursive: true, force: true });
    swept += 1;
  };
  const stampOf = (name: string): number => {
    const m = /\.pre-restore-(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z$/.exec(name);
    return m === null ? Number.NaN : Date.parse(`${m[1]!}T${m[2]!}:${m[3]!}:${m[4]!}.${m[5]!}Z`);
  };
  const list = (dir: string): string[] => {
    try {
      return readdirSync(dir);
    } catch {
      return [];
    }
  };
  for (const name of list(dataRoot)) {
    if (!name.startsWith("control.aside")) continue;
    try {
      gone(join(dataRoot, name), statSync(join(dataRoot, name)).ctimeMs);
    } catch {
      /* gone already */
    }
  }
  // The host's own databases' folders too (`AppBackupOptions.tenantDatabases`): a restore sets their copies aside there.
  const hostDirs = [...new Set(tenantDatabases.map((rel) => dirname(rel)))];
  // And the server databases' folders (`AppBackupOptions.serverDatabases`): a forced control restore sets theirs aside there.
  // A folder that is a link, or resolves outside the data root or into hosted's own part, is never swept through.
  const serverDirs = [...new Set(serverDatabases.map((rel) => join(dataRoot, dirname(rel))))].filter((d) => serverPathInside(dataRoot, join(d, ".sweep")));
  const dirs = [join(dataRoot, "control"), ...serverDirs, ...list(tenantsRoot).flatMap((id) => [join(tenantsRoot, id, "store"), ...hostDirs.map((d) => join(tenantsRoot, id, d))])];
  for (const dir of dirs) for (const name of list(dir)) if (name.includes(".pre-restore-")) gone(join(dir, name), stampOf(name));
  return swept;
}
