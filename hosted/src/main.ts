#!/usr/bin/env node
/**
 * THE HOSTED SERVER'S ENTRY POINT (OL2 step 4). Run on Node 24:
 *
 *   node --import ./src/adapters/node-hooks.mjs hosted/src/main.ts serve
 *   node --import ./src/adapters/node-hooks.mjs hosted/src/main.ts invite [--uses N] [--note TEXT] [--expires DAYS]
 *   node --import ./src/adapters/node-hooks.mjs hosted/src/main.ts spots [set N | emails M]   (SU1: how many accounts hosted takes in all; shows N,
 *                                         people and spots left; `set` takes effect at once, no restart. Sign-up never closes
 *                                         (WARM2): N only drives the 80/95/100% alerts and the public count.
 *                                         EC1: `emails M`, the sign-in emails an hour; never set: 100)
 *   node --import ./src/adapters/node-hooks.mjs hosted/src/main.ts demo [on | off | cap <dollars> | share on|off]   (DEMO D1: the /try/ demo's switch and
 *                                         daily cap, default $5; shows today's spend and counts; at once, no restart)
 *   (RES1a: `import resident:<name> <file> --starter-notes keep|hosted` moves a store into a resident's, the server stopped, as for an account)
 *   node --import ./src/adapters/node-hooks.mjs hosted/src/main.ts resident [<name> add | on | pause | cap <dollars> | nights after-day|off | model <id> | night-model <id>|own]
 *                                         (RES1a: the residents' switches and monthly caps, default $20; at once, no restart)
 *                                         (RES1c: `resident <name> chat-link mike|etienne [--rotate]` prints a private chat link once)
 *   node --import ./src/adapters/node-hooks.mjs hosted/src/main.ts quota <email> <MB|default>   (one store's size limit; default 100 MB)
 *   node --import ./src/adapters/node-hooks.mjs hosted/src/main.ts unsubscribe <email>   (EM2: a "please stop" reply honoured: that address gets no
 *                                         welcome or day-two email, now or after a delete and sign-up again)
 *   node --import ./src/adapters/node-hooks.mjs hosted/src/main.ts signups   (people and sign-ups per week, counts only; reads, safe beside the running server)
 *   node --import ./src/adapters/node-hooks.mjs hosted/src/main.ts funnel [--include-ours]   (how far each sign-up got, per week, and which AI; counts only, reads, safe beside the running server)
 *   node --import ./src/adapters/node-hooks.mjs hosted/src/main.ts admin-id <email>   (TRY-REVIEW: that one account's person id, for
 *                                         HOSTED_ADMIN_ACCOUNTS; nothing else printed; reads, safe beside the running server)
 *   node --import ./src/adapters/node-hooks.mjs hosted/src/main.ts demo-digest [--day YYYY-MM-DD]   (TRY-REVIEW: one UTC day of the /try/ demo's counts, default today; counts only, reads, safe beside the running server)
 *   node --import ./src/adapters/node-hooks.mjs hosted/src/main.ts mail [--include-ours]   (MAIL1: per account, masked address, sign-up date, connected, opted out, every mail we sent it from the audit; reads, safe beside the running server)
 *   node --import ./src/adapters/node-hooks.mjs hosted/src/main.ts restore <storeId|control|--all> [--force]   (server stopped)
 *   node --import ./src/adapters/node-hooks.mjs hosted/src/main.ts start-over <storeId>   (a store that never reached the bucket)
 *   node --import ./src/adapters/node-hooks.mjs hosted/src/main.ts import <email> <file>   (UP1: a `counterparts export --move-up` file on the volume
 *                                         into that account's EMPTY store; server stopped; `quota` first for a big one)
 *   node --import ./src/adapters/node-hooks.mjs hosted/src/main.ts sync-empty   (every word out of the sync logs, after HOSTED_SYNC is switched off)
 *
 * Write-only backups (WB1; keys.ts, keyops.ts; docs/hosted/RUNBOOK.md, Write-only backups):
 *
 *   … main.ts recovery-keygen   (on Mike's Mac: a recovery keypair; the private key printed to the terminal once, no file)
 *   … main.ts recovery-fingerprint [--key-file <path>]   (a private key's fingerprint, the key read from stdin, not shown)
 *   … main.ts migrate-keys --recovery-fingerprint <fp> [--dry-run] [--abort-control-rekey]   (server stopped, HOSTED_KEKS still
 *                                         set: the keys onto the volume KEK, the bucket's sealed, control re-keyed)
 *   … main.ts recover-keys [--dry-run] [--key-file <path>] [--control-aside <label>] [--adopt-unproven]   (after a volume is lost:
 *                                         the private key from stdin, not shown, or the file; never from the environment)
 *   … main.ts litestream-ops   (LS1: the sidecar's bucket ops, summed over every database, from its metrics on
 *                                         127.0.0.1:9090; aggregates only, never a path or a store id; litestream-ops.ts)
 *   … main.ts hold   (a start-command override: answers /livez and /readyz and nothing else, so `railway ssh` reaches a stopped server)
 *
 * Everything comes from the environment, and nothing falls back to a default:
 *
 *   HOSTED_DATA_ROOT   absolute path of the volume (required; refused inside a live store)
 *   PUBLIC_ORIGIN      https://app.counterparts.ai (required; every published URL is built from it)
 *   PORT               the port to bind on 0.0.0.0 (serve; default 8080)
 *   TRUST_PROXY        how many proxy hops are in front (X-Forwarded-For / -Proto): "2" on Railway (its edge
 *                      adds a hop; RUNBOOK §5.3); unset or "0" trusts neither header; anything else is refused
 *   RESEND_API_KEY     the mail provider's key (serve; required unless MAIL=log)
 *   MAIL_FROM          e.g. "Counterparts <memory@counterparts.ai>"
 *   MAIL               "log" prints login links to stderr instead of sending (local runs only)
 *   COOKIE_KEYS        comma-separated keys for the OAuth library's cookies, newest first, each 32+ characters
 *                      (optional); the first also seeds the forms' CSRF key, so open forms survive a restart.
 *                      Unset: both are random per process, and every open form expires on a restart
 *   HOSTED_RECOVERY_PUBKEY  the recovery key's PUBLIC half (recovery-keygen prints it): every key object put in the
 *                      bucket is sealed to it (WB1). Required with backups on. The private half never goes in the env
 *   HOSTED_KEKS, HOSTED_KEK_CURRENT   the env KEK ring from before WB1, read only to open keys still under it, until
 *                      migrate-keys has moved them onto the volume KEK (keys/volume.kek); then removed
 *   R2_ENDPOINT, R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY   one bucket, objects only
 *   LITESTREAM_BIN     the sidecar binary (default: litestream on PATH)
 *   BACKUPS            "off" for a local run with no bucket
 *   LOG_FORWARDED_FOR  "1": log the raw X-Forwarded-For of each /readyz request (first deploy's hop check; unset after)
 *   RESTORE_ON_BOOT    "1": serve restores what this volume is missing from the bucket before it starts
 *                      (the control databases, then every store that lived and has no files here)
 *   CONTROL_ASIDE      a label (letters, digits, - and _): serve moves control/ to control.aside-<label>
 *                      before anything opens it, ONCE per label (the guard overrides/control-aside-<label>.used
 *                      stays), and only on a volume refused as "not the key that wrote the bucket's backups";
 *                      with RESTORE_ON_BOOT=1
 *   HOSTED_COUNTS_TOKEN   the bearer token for GET /ops/counts (counts.ts: accounts, used, active, spots,
 *                      sign-ups by source, referrer and landing page; counts only). Unset: that path is a 404
 *   HOSTED_OPENAI_APPS_CHALLENGE  the token OpenAI gives to prove the domain is ours, answered as plain text at
 *                      /.well-known/openai-apps-challenge (openai-challenge.ts). Unset or blank: that path is a 404
 *   HOSTED_ALERT_EMAIL the operator's address for alerts (alerts.ts): spots at 80%, 95%, 100% of the total, and the
 *                      data volume at 70% and 90% used. Unset: no alert is checked or sent
 *   HOSTED_STORAGE_ALERT_BYTES   optional: the first storage alert at this many used bytes, not 70% of the volume
 *   HOSTED_ERROR_ALERT_PER_HOUR  optional (ERR1): one error kind this many times within an hour emails
 *                      HOSTED_ALERT_EMAIL at once (default 20; 0: off). The daily error digest goes regardless
 *                      (these four: a malformed value turns its feature off with a warning; the start goes on)
 *   MOVE_IN            "1": the account page's "Bring your local memory" (UP1, move-in.ts). Unset: no section, no door
 *   HOSTED_ARRIVAL_PAGE  "all", or comma-separated email globs (`*gauntlet3*`): after Allow, a claude.ai connect from
 *                      outside the site whose setup isn't finished sees steps 2 and 3 before going back (DIR1,
 *                      oauth.ts#arrivalPage), for everyone or those accounts. Unset or "off": straight back, as before
 *   HOSTED_SAME_LINKS  "1": the nights link one thing told twice "same as", and a relay (relayedFrom) links at birth
 *                      (S2). Unset: neither; a relay keeps only its provenance
 *   HOSTED_WELCOME_CONNECTING  "1": a sign-up inside a claude.ai connect gets the welcome for someone already
 *                      connecting (DIR1, email.ts#connectingWelcomeMail). Unset: the welcome as before (DIR3's)
 *   HOSTED_SYNC        "1": a person's computers can sync with their online memory (sync-door.ts, /sync/*). Unset: a 404
 *   HOSTED_HOOKS_DOOR  "1": the hooks door (/hooks/wake) and the account page's hooks keys (PLG1). Unset: both a 404
 *   HOSTED_HOOKS_PLUGIN_DOWNLOAD  "1": the account page's "Download the plugin" (the claude.ai cloud plugin with a
 *                      new hooks key inside, counted against the five; cloud-plugin.ts) for every account
 *   HOSTED_HOOKS_PLUGIN_DOWNLOAD_ONLY  comma-separated emails (any case) or person ids: the download for those
 *                      accounts only, set alone or beside the one above (the list wins). Either does NOTHING
 *                      without HOSTED_HOOKS_DOOR=1 (a warning says so). Everyone else: no button, the form a 404
 *   DEMO_ANTHROPIC_API_KEY  the /try/ demo's own Anthropic key (DEMO D1; never printed). Unset: the demo is off
 *   HOSTED_DEMO        "off": the demo off, beside `main.ts demo off`
 *   HOSTED_DEMO_ORIGINS  comma-separated browser origins the demo answers; unset: https://counterparts.ai
 *   HOSTED_ADMIN_ACCOUNTS  comma-separated person ids (main.ts admin-id <email> prints one) or emails: the accounts that may open /admin/demo, the demo's
 *                      review page (admin-demo.ts; chat text, read on the server only). Unset: a 404 for everyone
 *   RESIDENT_ANTHROPIC_API_KEY  the residents' own Anthropic key (RES1a; never printed). Unset: residents are off
 *   NEW_BUCKET         <R2_ENDPOINT's host>/<R2_BUCKET>: this volume has lived (a person or a store) and the
 *                      bucket has no control key ON PURPOSE (a move to a new bucket, or turning backups on after
 *                      BACKUPS=off). Without it such a start is refused (R7). One deploy, then unset
 *
 * No secret is ever printed. `invite` prints the new code once, to stdout.
 */
import { createReadStream, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";

import { withEmbedderDefault } from "../../src/adapters/config.js";
import { openDb } from "../../src/core/store/db.js";
import { Store } from "../../src/core/store/index.js";
import { DATABASE_FILE } from "../../src/core/store/paths.js";
import { openEmbedder } from "../../src/adapters/claude-code/embed-client.js";
import { isEntryPoint } from "../../src/adapters/mcp/bin/serve.js";
import { livePathRefusal } from "../../src/adapters/remote/bin/serve-http.js";
import { Accounts, DEMO_MAX_CAP_CENTS, MAX_EMAILS_PER_HOUR, MAX_SPOTS, PUBLIC_SPOTS_WINDOW, REVIEWER_DEFAULT_DAYS, normalizeEmail, publicSpots } from "./accounts.js";
import { OidcStore } from "./oauth-adapter.js";
import { controlVolume, createApp, foreignControlRefusal, restoreControl } from "./app.js";
import type { AppBackupOptions, AppOptions, ControlVolume, HooksLogEvent } from "./app.js";
import { allowlistEntries, cloudPluginPresent } from "./cloud-plugin.js";
import { errorLine } from "./server.js";
import type { HostedCallRecord } from "./server.js";
import { Backups, CONTROL_DATABASES, CONTROL_KEY_ID, keyObjectId, LitestreamSidecar, litestreamRunner, replicaPrefix, SERVER_DATABASES_META, serverDatabasePaths, serverPathInside, TENANT_DATABASES_BASE, tenantDatabasePaths, tenantDatabasePrefix, tombstoneObject } from "./backup.js";
import type { KeylessReason, LitestreamRun, UploadsEvent } from "./backup.js";
import { DEMO_CALL_TIMEOUT_MS, DEMO_SITE_ORIGIN, DEMO_SWITCH_SHARE, dropDemoShares } from "./demo.js";
import { adminEnv, adminIdCommand } from "./admin-demo.js";
import type { DemoOptions } from "./demo.js";
import { RESIDENT_CALL_TIMEOUT_MS, residentCommand, residentStoreHooks } from "./residents.js";
import { RESIDENT_ORIGIN } from "./resident-chat.js";
import { residentWorkRoot } from "./resident-files.js";
import type { ResidentsOptions } from "./residents.js";
import { funnelCommand, patternsFrom } from "./funnel.js";
import { demoDigestCommand } from "./demo-counts.js";
import { AnthropicModel } from "./model.js";
import { mailCommand } from "./mail.js";
import { openReadOnly, signupsCommand } from "./signups.js";
import { litestreamOpsCommand } from "./litestream-ops.js";
import { STORE_ID, Tenants, storeTag, tenantDir } from "./tenants.js";
import type { SharedEmbedder } from "./tenants.js";
import { MoveIn } from "./move-in.js";
import type { MoveInResult } from "./move-in.js";
import { livedMemories } from "./move-in-stage.js";
import { LOOK_APART_MS, SideFiles } from "./side-file.js";
import { emptyLog, hasLog } from "./sync-copy.js";
import { STORE_QUOTA_BYTES } from "./limits.js";
import { KEK_ENV, KeyStore, generateRecoveryKey, recoveryOpenerFromText, recoverySealerFromEnv, volumeWrapperFromEnv } from "./keys.js";
import { SERVING_EVERY_MS, SERVING_MARK, migrateKeys, recoverKeys, refuseWhileServing } from "./keyops.js";
import { memoryMailer, phoneOrigin, r2ObjectStore, resendMailer } from "./egress.js";
import type { Mailer } from "./egress.js";

/**
 * DEMO D1 (2026-12-15): the /try/ demo's options from the environment. Never refuses a start (Mike's guards
 * loose-first): a bad value turns the demo off or keeps the default, with a warning. The key is read from its OWN
 * variable and handed to the model as an argument; it is never printed, and nothing else reads it.
 *
 *   DEMO_ANTHROPIC_API_KEY   the demo's Anthropic key (Mike's, in its own Console workspace with a monthly limit).
 *                            Unset or empty: the demo doors answer "off" and no model is ever called
 *   HOSTED_DEMO              "off": a second off switch beside `main.ts demo off`
 *   HOSTED_DEMO_ORIGINS      comma-separated browser origins the demo answers (CORS with credentials, and the
 *                            Origin every POST must carry). Unset: https://counterparts.ai only. A local walk of
 *                            the site adds its own, e.g. http://localhost:3000
 */
export function demoEnv(env: Record<string, string | undefined>): { options: DemoOptions; keySet: boolean; warnings: string[] } {
  const warnings: string[] = [];
  const key = (env["DEMO_ANTHROPIC_API_KEY"] ?? "").trim();
  const keySet = key.length > 0;
  const rawOrigins = (env["HOSTED_DEMO_ORIGINS"] ?? "").split(",").map((o) => o.trim()).filter((o) => o.length > 0);
  const good = rawOrigins.filter((o) => /^https?:\/\/[A-Za-z0-9.-]+(:\d{1,5})?$/.test(o));
  if (good.length !== rawOrigins.length) warnings.push("HOSTED_DEMO_ORIGINS has an entry that isn't an origin (scheme://host[:port], no path); it is left out");
  const origins = good.length === 0 ? [DEMO_SITE_ORIGIN] : good;
  return {
    options: { model: keySet ? new AnthropicModel({ apiKey: key, timeoutMs: DEMO_CALL_TIMEOUT_MS, maxRetries: 0, serverFallback: false }) : null, origins, ...(env["HOSTED_DEMO"] === "off" ? { off: true } : {}) },
    keySet,
    warnings,
  };
}

/**
 * RES1a (2026-12-17): the residents' options from the environment. Never refuses a start. The key is read from its
 * OWN variable (Mike's, in its own Console workspace with a monthly limit: decision 1) and handed to the model as an
 * argument; never printed, and nothing else reads it. No server-side fallback: a resident's words are its own
 * model's, never another's mid-conversation.
 *
 *   RESIDENT_ANTHROPIC_API_KEY   unset or empty: residents are off (nothing they start runs; `main.ts resident` still works)
 *
 * RES1b (2026-12-17), each OFF unless set:
 *   RESIDENT_SCHEDULE=on         the app-wide switch: the 10-minute timer runs the residents' tick (idle closes, owed
 *                                nights, and beats for residents whose `beats` is on). Anything else: nothing scheduled.
 *   RESIDENT_PHONE_KEY_<NAME>    a resident's own AI Phone key (`cp_...`; <NAME> its name, upper-case, `-` as `_`).
 *                                Unset: it has no phone tools. Never printed.
 *   RESIDENT_PHONE_ORIGIN        where AI Phone answers (default https://counterparts.ai)
 *   RESIDENT_STEWARD_EMAIL       where a beat's digest goes (default HOSTED_ALERT_EMAIL)
 *
 * RES1c (2026-12-17):
 *   RESIDENT_ORIGINS             comma-separated browser origins the private chat's doors answer (CORS, and the Origin
 *                                every POST must carry); default https://counterparts.ai. Exact origins only
 *                                (scheme://host[:port]): a wildcard, `null` or a path is left out with a warning. A
 *                                local copy of the site page (e.g. http://localhost:3100, the site's npm run dev) may be added for a while; a
 *                                valid link is still needed from any origin.
 */
export function residentsEnv(env: Record<string, string | undefined>): { options: ResidentsOptions; keySet: boolean; phones: string[]; schedule: boolean; warnings: string[] } {
  const key = (env["RESIDENT_ANTHROPIC_API_KEY"] ?? "").trim();
  const keySet = key.length > 0;
  const warnings: string[] = [];
  const keys = new Map<string, string>();
  for (const [k, v] of Object.entries(env)) {
    const m = /^RESIDENT_PHONE_KEY_([A-Z][A-Z0-9_]{0,31})$/.exec(k);
    const value = (v ?? "").trim();
    if (m === null || value === "") continue;
    keys.set(m[1]!.toLowerCase().replace(/_/g, "-"), value);
  }
  let origin = "https://counterparts.ai";
  const asked = (env["RESIDENT_PHONE_ORIGIN"] ?? "").trim();
  if (asked !== "") {
    try {
      origin = phoneOrigin(asked);
    } catch (err) {
      warnings.push(`RESIDENT_PHONE_ORIGIN ignored (${err instanceof Error ? err.message : "not an origin"}); the residents have no phone`);
      keys.clear();
    }
  }
  const schedule = (env["RESIDENT_SCHEDULE"] ?? "").trim() === "on";
  const steward = (env["RESIDENT_STEWARD_EMAIL"] ?? "").trim();
  const chatOrigins = residentOrigins(env, warnings);
  return {
    options: {
      model: keySet ? new AnthropicModel({ apiKey: key, timeoutMs: RESIDENT_CALL_TIMEOUT_MS, maxRetries: 0, serverFallback: false }) : null,
      ...(keys.size === 0 ? {} : { phone: { origin, keys } }),
      ...(schedule ? { schedule: true } : {}),
      ...(steward === "" ? {} : { stewardTo: steward }),
      chat: { origins: chatOrigins },
    },
    keySet,
    phones: [...keys.keys()].sort(),
    schedule,
    warnings,
  };
}

/** RES1c: `RESIDENT_ORIGINS`, exact origins only (never `*` or `null`); unset or nothing good: the site's own. */
export function residentOrigins(env: Record<string, string | undefined>, warnings: string[] = []): string[] {
  const raw = (env["RESIDENT_ORIGINS"] ?? "").split(",").map((o) => o.trim()).filter((o) => o.length > 0);
  const good = raw.filter((o) => RESIDENT_ORIGIN.test(o));
  if (good.length !== raw.length) warnings.push("RESIDENT_ORIGINS has an entry that isn't an exact origin (scheme://host[:port]; no wildcard, null or path); it is left out");
  return good.length === 0 ? [DEMO_SITE_ORIGIN] : [...new Set(good)];
}

export function readEnv(env: Record<string, string | undefined>, command: string): { ok: true; dataRoot: string; origin: string; port: number; trustProxy: number } | { ok: false; refusal: string } {
  const dataRoot = env["HOSTED_DATA_ROOT"];
  if (dataRoot === undefined || !isAbsolute(dataRoot)) return { ok: false, refusal: "refused: set HOSTED_DATA_ROOT to the volume's absolute path. This server never picks a default." };
  const origin = env["PUBLIC_ORIGIN"]?.replace(/\/+$/, "");
  if (origin === undefined || !/^https?:\/\/[^/]+$/.test(origin)) return { ok: false, refusal: "refused: set PUBLIC_ORIGIN (e.g. https://app.counterparts.ai), with no path." };
  if (command === "serve" && origin.startsWith("http://") && env["MAIL"] !== "log") return { ok: false, refusal: "refused: PUBLIC_ORIGIN must be https outside a local run (MAIL=log)." };
  // MAIL=log prints sign-in links to stderr: a local run only. With an https
  // origin it would put links into the host's logs (review of #646).
  if (command === "serve" && origin.startsWith("https://") && env["MAIL"] === "log") return { ok: false, refusal: "refused: MAIL=log is for a local http run; an https PUBLIC_ORIGIN must send real email." };
  const port = Number(env["PORT"] ?? "8080");
  if (command === "serve" && (!Number.isInteger(port) || port <= 0 || port > 65535)) return { ok: false, refusal: "refused: PORT is a whole number from 1 to 65535." };
  // A hop count, refused rather than ignored when it isn't one: "true" or "yes"
  // quietly meaning "no proxy" would put every client in one rate-limit bucket.
  const hopsRaw = env["TRUST_PROXY"] ?? "";
  if (command === "serve" && hopsRaw !== "" && !/^[0-9]$/.test(hopsRaw)) return { ok: false, refusal: "refused: TRUST_PROXY is how many proxy hops are in front of the server, 0 to 9 (2 on Railway; unset or 0 means none)." };
  const trustProxy = /^[0-9]$/.test(hopsRaw) ? Number(hopsRaw) : 0;
  const live = livePathRefusal(dataRoot, "HOSTED_DATA_ROOT");
  if (live !== null) return { ok: false, refusal: live.replace(/^\[counterparts\] /, "") };
  return { ok: true, dataRoot, origin, port, trustProxy };
}

function mailerFrom(env: Record<string, string | undefined>): Mailer | string {
  if (env["MAIL"] === "log") {
    const mem = memoryMailer();
    return {
      async send(mail) {
        await mem.send(mail);
        // Named by its subject: a sign-in link, or one of a delete's emails (R9).
        process.stderr.write(`[hosted] (MAIL=log) an email for ${mail.to}, "${mail.subject}":\n${mail.text}\n`);
      },
    };
  }
  const key = env["RESEND_API_KEY"];
  const from = env["MAIL_FROM"];
  if (key === undefined || key.length === 0 || from === undefined || from.length === 0) return "refused: set RESEND_API_KEY and MAIL_FROM (or MAIL=log for a local run).";
  return resendMailer({ apiKey: key, from });
}

/**
 * The backup pieces from the environment, or a refusal, or null for a local
 * run that said `BACKUPS=off`. R2's token is its own, scoped to one bucket's
 * objects (the runbook); its credentials reach the Litestream child and the
 * object client, and nothing else.
 */
export function backupFromEnv(env: Record<string, string | undefined>, dataRoot: string): AppBackupOptions | null | { refusal: string } {
  if (env["BACKUPS"] === "off") return null;
  // The volume KEK (WB1): a file on the volume, made at the first wrap; HOSTED_KEKS only while keys are still under it.
  const wrapper = volumeWrapperFromEnv(env, dataRoot);
  if ("refusal" in wrapper) return { refusal: `refused: ${wrapper.refusal}` };
  const sealer = recoverySealerFromEnv(env);
  if ("refusal" in sealer) return { refusal: `refused: ${sealer.refusal} (or BACKUPS=off for a local run)` };
  const endpoint = env["R2_ENDPOINT"];
  const bucket = env["R2_BUCKET"];
  const accessKeyId = env["R2_ACCESS_KEY_ID"];
  const secretAccessKey = env["R2_SECRET_ACCESS_KEY"];
  if (endpoint === undefined || !/^https:\/\/[^/]+$/.test(endpoint) || bucket === undefined || bucket.length === 0 || accessKeyId === undefined || secretAccessKey === undefined) {
    return { refusal: "refused: set R2_ENDPOINT (https, no path), R2_BUCKET, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY (or BACKUPS=off for a local run)." };
  }
  // A host's own per-tenant databases (`AppBackupOptions.tenantDatabases`), comma-separated, so
  // `restore` (and a serve) run from here cover them too. Unset: none.
  const listed = (env["HOSTED_TENANT_DATABASES"] ?? "").split(",").map((s) => s.trim()).filter((s) => s.length > 0);
  try {
    tenantDatabasePaths(listed);
  } catch (err) {
    return { refusal: `refused: HOSTED_TENANT_DATABASES: ${err instanceof Error ? err.message : String(err)}` };
  }
  // A host's own server-level databases (`AppBackupOptions.serverDatabases`), relative to the data root, comma-separated:
  // `restore control` (and a serve) run from here cover them too. Unset: none.
  const server = (env["HOSTED_SERVER_DATABASES"] ?? "").split(",").map((s) => s.trim()).filter((s) => s.length > 0);
  try {
    serverDatabasePaths(server);
  } catch (err) {
    return { refusal: `refused: HOSTED_SERVER_DATABASES: ${err instanceof Error ? err.message : String(err)}` };
  }
  const configPath = `${dataRoot}/litestream.yml`;
  const sidecar = new LitestreamSidecar({
    binary: litestreamBinary(env),
    configPath,
    env: litestreamEnv(env, accessKeyId, secretAccessKey),
    onEvent: (name, code) => process.stderr.write(name === "sidecar.launch.failed" ? `[hosted] error ${name} code=${code ?? "unknown"}: Litestream couldn't be started, so nothing is backed up until sidecar.start. A running server keeps trying (up to a minute apart) and /readyz says backups: down\n` : `[hosted] ${name}\n`),
  });
  return { wrapper, sealer, objects: r2ObjectStore({ endpoint, bucket, accessKeyId, secretAccessKey }), bucket, endpoint, sidecar, ...(listed.length === 0 ? {} : { tenantDatabases: listed }), ...(server.length === 0 ? {} : { serverDatabases: server }) };
}

const litestreamBinary = (env: Record<string, string | undefined>): string => env["LITESTREAM_BIN"] ?? "litestream";

/**
 * The Litestream child's whole environment: PATH and the R2 credentials, nothing
 * else of the server's. And SSL_CERT_FILE when it is set (not a secret: the
 * drill's local S3 has its own certificate; production never sets it).
 */
function litestreamEnv(env: Record<string, string | undefined>, accessKeyId: string, secretAccessKey: string): Record<string, string> {
  const ca = env["SSL_CERT_FILE"];
  return { PATH: env["PATH"] ?? "/usr/local/bin:/usr/bin:/bin", LITESTREAM_ACCESS_KEY_ID: accessKeyId, LITESTREAM_SECRET_ACCESS_KEY: secretAccessKey, ...(ca === undefined || ca === "" ? {} : { SSL_CERT_FILE: ca }) };
}

/** `restore`'s runner, from the same environment as the sidecar's. */
function restoreRunner(env: Record<string, string | undefined>): LitestreamRun {
  return litestreamRunner(litestreamBinary(env), litestreamEnv(env, env["R2_ACCESS_KEY_ID"] ?? "", env["R2_SECRET_ACCESS_KEY"] ?? ""));
}

/**
 * `restore <storeId|control|--all> [--force]`, with the server stopped. `--all`
 * is the volume's disaster recovery: the control databases (when missing),
 * then every live store whose database is missing. Prints counts, never an
 * address or a key; a store id is printed only when the operator named it.
 */
export { storeTag };

/**
 * `start-over <storeId>` (the #653 review, L8): the way out for a store that
 * was opened and never reached the bucket (its person signed up, the volume died
 * within seconds), which otherwise answers 503 forever. Refused unless its
 * database is missing here AND the bucket holds no replica object of it; then
 * its next open starts it as a new install.
 */
export async function startOverCommand(dataRoot: string, backup: AppBackupOptions, storeId: string | undefined): Promise<string> {
  if (storeId === undefined || !STORE_ID.test(storeId)) throw new Error("start-over needs a store id");
  const accounts = new Accounts({ path: join(dataRoot, "control", "accounts.sqlite") });
  const keys = new KeyStore({ path: join(dataRoot, "keys", "keys.sqlite"), wrapper: backup.wrapper });
  try {
    if (!accounts.liveStoreIds().includes(storeId)) throw new Error("that store isn't a live store in the accounts database");
    // A store set to be deleted (R6) is left as it is (the #659 re-check): kept, it can be started over then.
    if (accounts.storeLocked(storeId)) throw new Error("that store is set to be deleted: start it over only if its person keeps it");
    const backups = new Backups({ dataRoot, keys, objects: backup.objects, sealer: backup.sealer, bucket: backup.bucket, endpoint: backup.endpoint, sidecar: null, tenantDatabases: backup.tenantDatabases ?? [], liveStores: () => [storeId] });
    if (existsSync(backups.dbPaths(storeId)[0]!)) throw new Error("its database is here: nothing to start over");
    // The store's OWN replica only: a host database's (`tenants/<id>/host/…`, `tenantDatabasePrefix`) is the product's, and stays.
    const own = (await backup.objects.list(replicaPrefix(storeId))).filter((k) => !k.startsWith(`${replicaPrefix(storeId)}${TENANT_DATABASES_BASE}/`));
    if (own.length > 0) throw new Error("the bucket has a replica of it: restore it instead (RESTORE_ON_BOOT=1)");
    // A product's database missing here with a replica in the bucket would start over without it: brought back first.
    const dbs = backups.dbPaths(storeId);
    for (const [i, rel] of backups.tenantDatabases.entries()) {
      if (existsSync(dbs[i + 1]!)) continue;
      if ((await backup.objects.list(tenantDatabasePrefix(storeId, rel))).length > 0) {
        throw new Error(`the bucket has a replica of its ${rel}, which is missing here: run restore <id> first so it comes back (the store's own file stays missing; then start-over)`);
      }
    }
    // A deleted store is never started over (the #653 re-review, N3): the next start finishes its delete.
    if ((await backup.objects.get(tombstoneObject(storeId))) !== null) throw new Error("the bucket has its tombstone: it was deleted, and the next start finishes the delete");
    accounts.clearOpened(storeId);
    return `store ${storeTag(storeId)}: starts over as a new, empty store at its next open`;
  } finally {
    keys.close();
    accounts.close();
  }
}

/**
 * A warning, or null: HOSTED_SERVER_DATABASES is unset here, and the bucket has server databases' replicas under
 * control (`control/host/…`, or a re-keyed base's `control/<key id>/host/…`), which this run then leaves alone.
 */
export async function unnamedServerReplicas(backup: AppBackupOptions, what: string): Promise<string | null> {
  if ((backup.serverDatabases ?? []).length > 0) return null;
  const any = (await backup.objects.list("control/")).some((k) => /^control\/(?:[A-Za-z0-9_-]{22}\/)?host\//.test(k));
  return any ? `warning: the bucket has server databases' replicas under control (…/host/), and HOSTED_SERVER_DATABASES is unset here, so they ${what}. Run it again with the same HOSTED_SERVER_DATABASES the server has.` : null;
}

export async function restoreCommand(dataRoot: string, backup: AppBackupOptions, run: LitestreamRun, args: string[], embedder: SharedEmbedder): Promise<{ text: string; failed: number }> {
  const force = args.includes("--force");
  const target = args.find((a) => !a.startsWith("--")) ?? (args.includes("--all") ? "--all" : undefined);
  if (target === undefined || (target !== "--all" && target !== CONTROL_KEY_ID && !STORE_ID.test(target))) throw new Error("restore needs a store id, control, or --all");
  const lines: string[] = [];
  if (target === CONTROL_KEY_ID || target === "--all") {
    // One control database at a time: the one in place is kept unless --force.
    // The server databases with it (`AppBackupOptions.serverDatabases`): the missing ones only, unless --force.
    const said = (rel: string, what: "set-aside" | "outside"): void => {
      lines.push(`server database ${rel}: ${what === "set-aside" ? "the one in place was moved aside (*.pre-restore-*, swept after a day) and replaced by the bucket's" : "its folder resolves outside the data root, or into hosted's own part of it: not restored"}`);
      process.stderr.write(eventLine(`backup.server.${what}`, ""));
    };
    const r = await restoreControl(dataRoot, backup, run, { ...(force ? { force } : { missingOnly: true }), onServerDatabase: said });
    lines.push(`control: ${String(r.restored)} restored, ${String(r.kept)} already here, ${String(r.empty)} with no backup`);
    if ((backup.serverDatabases ?? []).length > 0) lines.push(`server databases: ${String(r.server.restored)} restored, ${String(r.server.kept)} already here, ${String(r.server.empty)} with no backup`);
    const unnamed = await unnamedServerReplicas(backup, "were not restored");
    if (unnamed !== null) lines.push(unnamed);
    if (target === CONTROL_KEY_ID) return { text: lines.join("\n"), failed: 0 };
  }
  const accountsPath = join(dataRoot, "control", "accounts.sqlite");
  if (!existsSync(accountsPath)) throw new Error("no accounts database here: restore control first (or --all)");
  const keys = new KeyStore({ path: join(dataRoot, "keys", "keys.sqlite"), wrapper: backup.wrapper });
  const accounts = new Accounts({ path: accountsPath });
  // Opens each restored store once, so its cache is rebuilt here, offline, not on the person's first call.
  // A store locked by a pending delete (R6) is restored but never opened: its marker rebuilds the cache at its first open after a keep.
  const tenants = new Tenants({ root: join(dataRoot, "tenants"), embedder, spawner: () => ({ pid: 0 }), locked: (id) => accounts.storeLocked(id) });
  try {
    const backups = new Backups({ dataRoot, keys, objects: backup.objects, sealer: backup.sealer, bucket: backup.bucket, endpoint: backup.endpoint, sidecar: null, tenantDatabases: backup.tenantDatabases ?? [], serverDatabases: backup.serverDatabases ?? [], liveStores: () => accounts.liveStoreIds(), openedBefore: (id) => accounts.wasOpened(id), locked: (id) => accounts.storeLocked(id),
      // `--force` moved a product's database aside, or one's folder resolves outside its tenant's dir: said, by tag, and audited.
      onHostDatabase: (id, what) => {
        accounts.audit(accounts.personOfStore(id), id, `backup.host.${what}`, null);
        lines.push(`store ${storeTag(id)}: ${what === "set-aside" ? "a product database in place was moved aside (*.pre-restore-*, swept after a day) and replaced by the bucket's" : "a product database's folder resolves outside its tenant's dir: not restored"}`);
      },
    });
    const live = accounts.liveStoreIds();
    if (target !== "--all" && !live.includes(target)) throw new Error("that store isn't a live store in the accounts database");
    const ids = target === "--all" ? (force ? live : backups.missingStores()) : [target];
    let restored = 0;
    let empty = 0;
    let hostOnly = 0;
    let failed = 0;
    const deleted = new Set(await backups.tombstoned());
    for (const id of ids) {
      if (deleted.has(id)) {
        // The bucket says it was deleted: never restored; the next start finishes its delete.
        lines.push(`store ${storeTag(id)}: deleted (the bucket has its tombstone); not restored, and the next start finishes the delete`);
        continue;
      }
      try {
        const r = await backups.restore(id, run, { force });
        // The STORE'S file landed, not only a host database (an empty store replica beside a host one): only then is it opened.
        const landed = r.restored > 0 && existsSync(backups.dbPaths(id)[0]!);
        if (landed) {
          accounts.markOpened(id);
          if (!accounts.storeLocked(id)) await tenants.withTenant(id, {}, async () => undefined);
        }
        // Stores, not files (a host's own databases come back with their store).
        if (landed) restored += 1;
        else if (r.restored > 0) hostOnly += 1;
        else if (r.empty > 0) empty += 1;
      } catch (err) {
        failed += 1;
        // A tag, not the id (the #653 review, L5): matchable against the audit by whoever has the id, nothing more.
        // The message too: Litestream's own `Error:` lines name the database's path, and so the id.
        const message = err instanceof Error ? err.message : String(err);
        lines.push(`store ${storeTag(id)}: ${message.split(id).join(storeTag(id))}`);
      }
    }
    lines.push(`stores: ${String(restored)} restored, ${hostOnly > 0 ? `${String(hostOnly)} with only a product database back, ` : ""}${String(empty)} with no backup yet, ${String(failed)} failed, ${String(live.length - ids.length)} already here`);
    return { text: lines.join("\n"), failed };
  } finally {
    await tenants.closeAll();
    keys.close();
    accounts.close();
  }
}

/**
 * `main.ts import <email> <file>` (UP1): a `counterparts export --move-up` file, already on the volume, moved
 * into that account's EMPTY store by the operator: for a memory too big to upload through the account page
 * comfortably (raise its limit first with `quota`). RUN WITH THE SERVER STOPPED (`hold`), as `restore` is:
 * the swap's hold lives in one process, and a running server would still have the store open. The same code as
 * the page (`move-in.ts`): the same caps (the store's own limit), checks, staging and swap; with backups on, the
 * store's old replica goes and the configuration is rewritten, and the next `serve` replicates the new file.
 * Says a store's tag, never its id or the address; never the file's contents.
 * Into a store that already holds memories it is refused. With `HOSTED_SYNC=1` and `--together` (the person's own
 * choice, asked for) the two are put together; `import <email> --undo` takes that back, for a day, switch or no switch.
 */
/** A little over the time between two looks, so each finds the next one due. */
const LOOK_MS = LOOK_APART_MS + 5_000;

/**
 * `main.ts sync-empty`: every word out of every account's sync log, now. For after `HOSTED_SYNC` is switched off, when
 * nothing of sync runs and so nothing empties them in time. Beside a running server or without one. The memories stay, and
 * so does each entry's place, and every delete; with sync on again a computer that had missed some is sent them from its online memory.
 * With backups running the write-ahead files beside the stores are cleared as after an erase (`side-file.ts`), by this process:
 * it waits for that, `LOOKS` looks at most, about six minutes. One still owed then is the server's from its next start. Says counts, and a store by its tag.
 */
export async function syncEmptyCommand(dataRoot: string, time: { readonly now: () => number; readonly aLook: () => Promise<unknown> } = { now: Date.now, aLook: () => new Promise((r) => setTimeout(r, LOOK_MS)) }): Promise<{ text: string; ok: boolean }> {
  const LOOKS = 12;
  const accountsPath = join(dataRoot, "control", "accounts.sqlite");
  if (!existsSync(accountsPath)) return { text: "refused: no accounts database here.", ok: false };
  const accounts = new Accounts({ path: accountsPath, now: time.now });
  let emptied = 0;
  const inUse: string[] = [];
  const filesOwed: string[] = [];
  const unread: string[] = [];
  const beside = new Set<string>();
  const failed: string[] = [];
  const dirOf = (storeId: string): string => join(tenantDir(join(dataRoot, "tenants"), storeId), "store");
  const sideFiles = new SideFiles({
    accounts,
    databaseOf: (id) => join(dirOf(id), DATABASE_FILE),
    // No queue here: a running server's calls are another process's, which wait for the lock (`clear-file.ts#BOUNDS`).
    aside: (_id, fn) => fn(),
    now: time.now,
    // Still owed, and said below.
    onError: () => undefined,
  });
  try {
    for (const storeId of accounts.liveStoreIds()) {
      const dir = dirOf(storeId);
      // One set to be deleted is never opened, and goes whole within the day.
      if (accounts.storeLocked(storeId)) continue;
      try {
        if (!hasLog(join(dir, DATABASE_FILE))) continue;
        const store = Store.open({ dir, now: time.now });
        try {
          const got = await emptyLog(store, () => sideFiles.owe(storeId));
          if (got === "in use") inUse.push(storeTag(storeId));
          if (got === "files owed") {
            filesOwed.push(storeTag(storeId));
            // The server's, in a while: it looks for these every ten minutes.
            if (accounts.rewrite(storeId) === null) accounts.rewriteOwed(storeId);
          }
          if (got === "unread") unread.push(storeTag(storeId));
          // Also what the last run of this, or an erase, left.
          if (accounts.sideFile(storeId) !== null) {
            beside.add(storeId);
            // Now, whenever the server would have come back to it.
            accounts.sideFileLater(storeId, time.now());
          }
          emptied += 1;
        } finally {
          store.close();
        }
      } catch {
        failed.push(storeTag(storeId));
      }
    }
    for (let n = 0; n < LOOKS && beside.size > 0; n += 1) {
      if (n > 0) await time.aLook();
      await sideFiles.run();
      for (const id of beside) if (accounts.sideFile(id) === null) beside.delete(id);
    }
  } finally {
    accounts.close();
  }
  const text = [
    `emptied the words of ${String(emptied)} sync log${emptied === 1 ? "" : "s"}; the memories are as they were`,
    ...(inUse.length === 0 ? [] : [`in use just now, so their files still hold what was taken out (run this again): ${inUse.join(", ")}`]),
    ...(filesOwed.length === 0 ? [] : [`something was erased there just before, and its files still hold what was taken out, until the running server has written them anew, within about an hour (run this again then): ${filesOwed.join(", ")}`]),
    ...(beside.size === 0 ? [] : [`cleared, but the write-ahead files beside them still hold what was taken out, because backups are reading from them (run this again in a few minutes): ${[...beside].map((id) => storeTag(id)).join(", ")}`]),
    ...(unread.length === 0 ? [] : [`kept whole, entries their online memory was sent and hasn't read yet (HOSTED_SYNC on reads them): ${unread.join(", ")}`]),
    ...(failed.length === 0 ? [] : [`couldn't be opened (run this again): ${failed.join(", ")}`]),
  ].join("\n");
  return { text, ok: inUse.length + filesOwed.length + unread.length + beside.size + failed.length === 0 };
}

/** The page's question, as the operator meets it. */
const CHOOSE_TOGETHER =
  "this online memory is in use already. Ask its person whether the two should be put together; if so, run this again with --together (they can undo it for up to a day). Nothing was changed.";

export async function importCommand(dataRoot: string, backup: AppBackupOptions | null, given: string[], embedder: SharedEmbedder, sync = false): Promise<{ text: string; ok: boolean }> {
  const together = given.includes("--together");
  const args = given.filter((a) => a !== "--together");
  // RES1a: `resident:<name>` names a resident (`main.ts resident <name> add` first), which has no email: Reel's
  // store moves in through the same checks, staging, swap and backup configuration as an account's.
  // A resident's starter notes must be chosen (`--starter-notes keep|hosted`): hosted's first open would otherwise put
  // its own words over the store's (Mike's and Étienne's call, not a default).
  const resident = /^resident:([a-z][a-z0-9-]{0,31})$/.exec(args[0] ?? "")?.[1] ?? null;
  const email = resident === null ? normalizeEmail(args[0]) : null;
  const file = args[1];
  const notesAt = args.indexOf("--starter-notes");
  const notes = notesAt === 2 ? args[3] : undefined;
  const shapeOk = resident === null ? args.length === 2 : args.length === 4 && (notes === "keep" || notes === "hosted");
  if ((email === null && resident === null) || file === undefined || !shapeOk) {
    return {
      text:
        resident !== null && args.length === 2
          ? "refused: a resident's import needs --starter-notes keep|hosted (keep: its own starter words stay; hosted: hosted's replace them at its first open). That choice is Mike's and Étienne's."
          : "refused: import takes an account's email and the path of a counterparts export --move-up file on this volume (for a resident: resident:<name> <file> --starter-notes keep|hosted).",
      ok: false,
    };
  }
  const undo = resident === null && file === "--undo";
  if (!undo && (!existsSync(file) || !statSync(file).isFile())) return { text: "refused: there is no file at that path.", ok: false };
  // A running server holds stores open and would never see this process's hold (UP1 review M4).
  try {
    refuseWhileServing(dataRoot, "import");
  } catch (err) {
    return { text: `refused: ${String((err as Error).message)}.`, ok: false };
  }
  const accountsPath = join(dataRoot, "control", "accounts.sqlite");
  if (!existsSync(accountsPath)) return { text: "refused: no accounts database here.", ok: false };
  const accounts = new Accounts({ path: accountsPath });
  const keys = backup === null ? null : new KeyStore({ path: join(dataRoot, "keys", "keys.sqlite"), wrapper: backup.wrapper });
  // A resident's store opens here as it will on the server (`residentStoreHooks`): its nights, place, budget, starters.
  const hooks = residentStoreHooks(accounts);
  let putBack = (): void => undefined;
  let kept = false;
  const tenants = new Tenants({
    root: join(dataRoot, "tenants"),
    embedder,
    spawner: () => ({ pid: 0 }),
    locked: (id) => accounts.storeLocked(id),
    openedBefore: (id) => accounts.wasOpened(id),
    newStore: hooks.newStore,
    nightsFor: hooks.nightsFor,
    placeFor: hooks.placeFor,
    wakeBudgetFor: hooks.wakeBudgetFor,
    keepToldWords: hooks.keepToldWords,
  });
  try {
    // The choice is in effect before anything opens the store, so the import's own open honours it, and put back as
    // it was if the import is refused or fails (`kept` stays false): a refused import changes nothing.
    const was = resident === null ? undefined : accounts.residents.get(resident)?.starterNotes;
    if (resident !== null && was !== undefined && (notes === "keep" || notes === "hosted")) {
      accounts.residents.set(resident, { starterNotes: notes });
      putBack = () => accounts.residents.set(resident, { starterNotes: was });
    }
    const personId = resident === null ? accounts.personByIdentity("email", email as string) : accounts.residents.get(resident)?.personId ?? null;
    if (personId === null) return { text: resident === null ? "refused: no account has that email." : "refused: no resident by that name (main.ts resident <name> add first).", ok: false };
    const backups =
      backup === null || keys === null
        ? null
        : new Backups({ dataRoot, keys, objects: backup.objects, sealer: backup.sealer, bucket: backup.bucket, endpoint: backup.endpoint, sidecar: null, tenantDatabases: backup.tenantDatabases ?? [], serverDatabases: backup.serverDatabases ?? [], liveStores: () => accounts.liveStoreIds(), openedBefore: (id) => accounts.wasOpened(id), locked: (id) => accounts.storeLocked(id) });
    const moveIn = new MoveIn({ merging: sync, dataRoot, accounts, tenants, backups, defaultQuota: STORE_QUOTA_BYTES, embed: embedder !== undefined && embedder !== null });
    // A failure says where (`stage=wal error=busy`), as the server's log line does.
    const said = (r: MoveInResult): string => (r.ok ? `imported: ${String(r.memories)} memories${r.cards === undefined ? "" : `; ${String(r.cards)} person cards left behind`}` : `refused: ${r.why === "choose-together" ? CHOOSE_TOGETHER : r.words}${r.status === 500 && r.why !== undefined ? ` (${r.why})` : ""}`);
    if (undo) {
      const back = await moveIn.undo(personId);
      return { text: back.ok ? `put back as it was before the last import: ${String(back.memories)} memories; start the server to replicate it` : said(back), ok: back.ok };
    }
    // Two memories are put together for a person, who can undo it. A resident's import has no undo, so one in use refuses.
    const own = resident === null ? null : (accounts.person(personId)?.storeId ?? null);
    const ownDb = own === null ? null : join(dataRoot, "tenants", own, "store", DATABASE_FILE);
    if (ownDb !== null && existsSync(ownDb) && livedMemories(ownDb) > 0) {
      return { text: "refused: this resident's memory is in use already, and an import would mix the two. Nothing was changed.", ok: false };
    }
    const size = statSync(file).size;
    const pre = await moveIn.precheck(personId, size, { together });
    if (pre !== null) return { text: said(pre), ok: false };
    const r = await moveIn.take(personId, createReadStream(file) as AsyncIterable<Buffer>, size, { together });
    kept = r.ok;
    const storeId = accounts.person(personId)?.storeId;
    return { text: `${said(r)}${r.ok && storeId !== null && storeId !== undefined ? ` (store ${storeTag(storeId)}); start the server to replicate it` : ""}`, ok: r.ok };
  } finally {
    await tenants.closeAll();
    if (!kept) {
      try {
        putBack();
      } catch {
        /* the row is as the import left it; said nowhere, so nothing claims otherwise */
      }
    }
    keys?.close();
    accounts.close();
  }
}

/**
 * `MCP_ALLOWED_ORIGINS` (DIR1, 2026-11-10): the exact browser origins `/mcp` answers, comma-separated, for
 * a browser-based client such as MCP Inspector's web page (`http://localhost:6274`). Unset or empty: none,
 * as before, so claude.ai (which calls server to server, with no Origin) is unchanged. Each must be a bare
 * origin (scheme, host, port), never `*`, so a typo can't open the door to every page.
 */
export function mcpAllowedOrigins(raw: string | undefined): string[] & { refusal?: never } | { refusal: string } {
  const out: string[] = [];
  for (const part of (raw ?? "").split(",").map((p) => p.trim()).filter((p) => p.length > 0)) {
    let origin: string | null = null;
    try {
      const u = new URL(part);
      origin = (u.protocol === "http:" || u.protocol === "https:") && u.origin === part ? u.origin : null;
    } catch {
      origin = null;
    }
    if (origin === null) return { refusal: `refused: MCP_ALLOWED_ORIGINS takes exact origins like http://localhost:6274, comma-separated; "${part.slice(0, 80)}" isn't one.` };
    out.push(origin);
  }
  return out;
}

/** One `/mcp` message for the container log: ids and codes only (CONTRACT §6). The record's strings are already cut to codes (`http.ts#code`). */
export function callLine(r: HostedCallRecord): string {
  const parts = [`store=${r.store}`, `method=${r.method}`];
  if (r.tool !== undefined) parts.push(`tool=${r.tool}`);
  parts.push(`ok=${String(r.ok)}`);
  if (r.reason !== undefined) parts.push(`reason=${r.reason}`);
  parts.push(`ms=${String(Math.round(r.ms))}`);
  if (r.connection !== null) parts.push(`conn=${r.connection.slice(0, 8)}`);
  if (r.client !== undefined && r.client !== null) parts.push(`client=${JSON.stringify(r.client)}`);
  if (r.clientVersion !== undefined && r.clientVersion !== null) parts.push(`clientVersion=${JSON.stringify(r.clientVersion)}`);
  if (r.protocolVersion !== undefined) parts.push(`protocol=${r.protocolVersion}`);
  return `[hosted] mcp ${parts.join(" ")}\n`;
}

/**
 * PL2 (2026-12-09): the hooks door's and the plugin download's log line, on stdout:
 *
 *   [hosted] hooks.wake status=200 acct=3f9a0c1e2b4d5a67 ms=41 at=2026-12-09T17:02:11.123Z
 *   [hosted] plugin.zip acct=3f9a0c1e2b4d5a67 at=2026-12-09T17:02:11.123Z
 *
 * `acct=` is `storeTag` (the first 16 hex of the store id's SHA-256, as `restore`, `start-over` and the
 * `storeTag=` lines name a store), stable across restarts; `none` when no key named an account (a 401, a query
 * string). `status=aborted`: a request dropped with no answer (a hang-up mid-body). Never a key, a body or text.
 */
export function hooksLine(e: HooksLogEvent): string {
  const at = new Date(e.at).toISOString();
  const acct = /^[0-9a-f]{16}$/.test(e.acct) ? e.acct : "none";
  if (e.what === "plugin.zip") return `[hosted] plugin.zip acct=${acct} at=${at}\n`;
  return `[hosted] hooks.wake status=${String(e.status)} acct=${acct} ms=${String(Math.round(e.ms))} at=${at}\n`;
}

/** `serve`'s writer for `hooksLine`: stdout, one line each. */
export function writeHooksLine(e: HooksLogEvent): void {
  process.stdout.write(hooksLine(e));
}

/**
 * `serve`'s log line for an app event: limit refusals, stores waiting on a
 * restore, a new store's failed backup set-up (R3), a delete's email that
 * didn't send (R9). The event and the hashed
 * store tag, nothing else: never an id, an address or an error's text.
 */
/**
 * The optional operator variables (CN1, AL1), each trimmed. A malformed one is left OFF with a warning, never a
 * refused start: `HOSTED_COUNTS_TOKEN` (24+ characters, no whitespace inside), `HOSTED_ALERT_EMAIL` (one address),
 * `HOSTED_STORAGE_ALERT_BYTES` (a whole number of bytes; malformed, the alerts run on 70% of the volume). A warning
 * never echoes a value.
 */
export function opsEnv(env: Record<string, string | undefined>): { countsToken?: string; openaiChallenge?: string; alerts?: { to: string; storageBytes?: number; errorsPerHour?: number }; warnings: string[] } {
  const warnings: string[] = [];
  const token = (env["HOSTED_COUNTS_TOKEN"] ?? "").trim();
  let countsToken: string | undefined;
  if (token !== "") {
    if (token.length < 24 || /\s/.test(token)) warnings.push("HOSTED_COUNTS_TOKEN is malformed (24+ characters, no spaces: openssl rand -hex 32 makes one), so /ops/counts is OFF (a 404)");
    else countsToken = token;
  }
  const to = (env["HOSTED_ALERT_EMAIL"] ?? "").trim();
  let alerts: { to: string; storageBytes?: number; errorsPerHour?: number } | undefined;
  if (to !== "") {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) warnings.push("HOSTED_ALERT_EMAIL isn't one email address, so the alerts are OFF");
    else alerts = { to };
  }
  const bytesRaw = (env["HOSTED_STORAGE_ALERT_BYTES"] ?? "").trim();
  if (bytesRaw !== "") {
    const n = /^\d{1,16}$/.test(bytesRaw) ? Number(bytesRaw) : NaN;
    if (!Number.isSafeInteger(n) || n <= 0) warnings.push("HOSTED_STORAGE_ALERT_BYTES isn't a whole number of bytes, so the storage alert uses 70% of the volume");
    else if (alerts !== undefined) alerts = { ...alerts, storageBytes: n };
  }
  // OpenAI's domain token: its format is theirs, so only what can't be one token (spaces, control or non-ASCII characters) is refused.
  const challengeRaw = (env["HOSTED_OPENAI_APPS_CHALLENGE"] ?? "").trim();
  if (challengeRaw !== "" && !/^[\x21-\x7e]+$/.test(challengeRaw)) warnings.push("HOSTED_OPENAI_APPS_CHALLENGE is malformed (one token, no spaces), so /.well-known/openai-apps-challenge is OFF (a 404)");
  const openaiChallenge = challengeRaw !== "" && /^[\x21-\x7e]+$/.test(challengeRaw) ? challengeRaw : undefined;
  // ERR1: the hourly error alert's line.
  const perHourRaw = (env["HOSTED_ERROR_ALERT_PER_HOUR"] ?? "").trim();
  if (perHourRaw !== "") {
    if (!/^\d{1,6}$/.test(perHourRaw)) warnings.push("HOSTED_ERROR_ALERT_PER_HOUR isn't a whole number, so the hourly error alert uses its default (20)");
    else if (alerts !== undefined) alerts = { ...alerts, errorsPerHour: Number(perHourRaw) };
  }
  return { ...(countsToken === undefined ? {} : { countsToken }), ...(openaiChallenge === undefined ? {} : { openaiChallenge }), ...(alerts === undefined ? {} : { alerts }), warnings };
}

/**
 * PLG1, PLG1-Q1 (2026-12-04): the hooks door and the cloud plugin's download, each off unless set.
 * `HOSTED_HOOKS_DOOR=1` turns on the door and the account page's keys. `HOSTED_HOOKS_PLUGIN_DOWNLOAD=1` offers the
 * download to every account; `HOSTED_HOOKS_PLUGIN_DOWNLOAD_ONLY` (comma-separated emails or person ids) to those
 * accounts only, on its own or beside `=1` (the list wins), and set but naming no account it offers it to nobody.
 * The download does nothing without the door, or without the plugin's files beside the server (`pluginPresent`):
 * each of those is a warning, as is a list naming no account. A warning never echoes a value.
 */
/**
 * DIR1: `HOSTED_ARRIVAL_PAGE`: unset, empty or "off" is off; "all" is everyone; anything else a comma-separated list of
 * email globs. An entry with neither "@" nor "*" (a "1", say) can match no address: kept, and warned about at boot.
 */
export function arrivalPageEnv(raw: string | undefined): { options: Pick<AppOptions, "arrivalPage">; warnings: string[] } {
  const v = (raw ?? "").trim();
  if (v === "" || v.toLowerCase() === "off") return { options: {}, warnings: [] };
  if (v.toLowerCase() === "all") return { options: { arrivalPage: true }, warnings: [] };
  const globs = v.split(",").map((e) => e.trim()).filter((e) => e !== "");
  const dead = globs.filter((g) => !g.includes("@") && !g.includes("*"));
  const warnings = dead.length === 0 ? [] : [`HOSTED_ARRIVAL_PAGE: ${String(dead.length)} entries have neither "@" nor "*" and match no address (it takes "all", "off", or email globs such as *gauntlet3*)`];
  return { options: globs.length === 0 ? {} : { arrivalPage: globs }, warnings };
}

export function hooksEnv(env: Record<string, string | undefined>, pluginPresent: boolean = cloudPluginPresent()): { options: Pick<AppOptions, "hooksDoor" | "hooksPluginDownload" | "hooksPluginOnly">; warnings: string[] } {
  const warnings: string[] = [];
  const door = env["HOSTED_HOOKS_DOOR"] === "1";
  const onlyRaw = env["HOSTED_HOOKS_PLUGIN_DOWNLOAD_ONLY"];
  const only = onlyRaw === undefined ? undefined : onlyRaw.split(",").map((e) => e.trim()).filter((e) => e !== "");
  const download = env["HOSTED_HOOKS_PLUGIN_DOWNLOAD"] === "1" || only !== undefined;
  if (download) {
    const which = only === undefined ? "HOSTED_HOOKS_PLUGIN_DOWNLOAD" : "HOSTED_HOOKS_PLUGIN_DOWNLOAD_ONLY";
    if (!door) warnings.push(`${which} does nothing without HOSTED_HOOKS_DOOR=1: no account is offered the plugin download`);
    if (!pluginPresent) warnings.push(`${which} is set but the plugin's files aren't beside the server (hosted/plugin/counterparts-cloud): no account is offered the plugin download`);
    if (only !== undefined) {
      const { ids, emails } = allowlistEntries(only);
      const dropped = only.filter((e) => {
        const one = allowlistEntries([e]);
        return one.ids.size + one.emails.size === 0;
      }).length;
      if (ids.size + emails.size === 0) warnings.push("HOSTED_HOOKS_PLUGIN_DOWNLOAD_ONLY names no account (an email, or a person's 32-hex id), so the plugin download is offered to NOBODY");
      else if (dropped > 0) warnings.push(`HOSTED_HOOKS_PLUGIN_DOWNLOAD_ONLY: ${String(dropped)} entries are neither an email nor a person id, and match nobody`);
    }
  }
  return {
    options: {
      ...(door ? { hooksDoor: true } : {}),
      ...(download ? { hooksPluginDownload: true } : {}),
      ...(only === undefined ? {} : { hooksPluginOnly: only }),
    },
    warnings,
  };
}

/** ERR1: the server's version for the error emails: the package's, and Railway's deployed commit when it says. */
export function serverVersion(env: Record<string, string | undefined>): string {
  let version = "unknown";
  try {
    const v = (JSON.parse(readFileSync(fileURLToPath(new URL("../../package.json", import.meta.url)), "utf8")) as { version?: unknown }).version;
    if (typeof v === "string" && /^[0-9A-Za-z.+-]{1,40}$/.test(v)) version = v;
  } catch {
    /* unknown */
  }
  const sha = (env["RAILWAY_GIT_COMMIT_SHA"] ?? "").trim();
  return /^[0-9a-f]{7,40}$/.test(sha) ? `${version} (${sha.slice(0, 8)})` : version;
}

export function eventLine(name: string, store: string, detail?: string): string {
  // UP1: a move-in, by `storeTag` (`none` before a store is known). The detail is ours: a refusal's check
  // (`too-big`, `staged-500 child`), a failure's `stage=<step> error=<class>` (a code or an error's name).
  const said = detail === undefined || !/^[\w .:=-]{1,160}$/.test(detail) ? "" : ` ${detail}`;
  if (name === "store.import.failed") return `[hosted] ${name} storeTag=${store}${said}: a move-in (UP1) failed at this step and answered 500, the person's online memory as it was; but stage=resume is the store's return to the sidecar after the files moved (the answer stood; its backup restarts at the next start). The audit has it\n`;
  // `/readyz`'s fresh look at a database file: which check (`control`, `keys`) and the error's code, nothing else.
  if (name === "readyz.look.failed") return `[hosted] error ${name} check=${store}${said}\n`;
  if (name === "store.import.refused") return `[hosted] ${name} storeTag=${store}${said}\n`;
  if (name === "store.imported") return `[hosted] ${name} storeTag=${store}: a local memory moved in (UP1); the audit has its counts\n`;
  // AL1: which alert (`spots-80`, `storage`), never an address.
  if (name === "alert.sent") return `[hosted] ${name} which=${store}: an alert went to HOSTED_ALERT_EMAIL\n`;
  // DEMO D1: the demo's own, names only (never a visitor, an address or words).
  if (name === "demo.cap") return `[hosted] ${name}: the /try/ demo reached today's spend cap and rests until 00:00 UTC (main.ts demo)\n`;
  if (name === "demo.alert.failed") return `[hosted] ${name}: the demo's cap email to HOSTED_ALERT_EMAIL didn't send; the next cap hit tries again\n`;
  if (name === "demo.retry") return `[hosted] ${name}${said}: a /try/ model call lost its connection before any answer and was made once more\n`;
  if (name === "demo.disk-low") return `[hosted] ${name}: the /try/ demo refused a new visitor, the data volume has under 1 GB free\n`;
  if (name === "demo.erased" || name === "demo.erase.failed") return `[hosted] ${name}\n`;
  // CRISIS-DOWN (12-19): the demo's crisis check, codes only (`reason=`, an error's class, counts and minutes). Each
  // failure is an ERROR line (the `[hosted] error` shape `errorLine` uses), so it reads as one beside the server's.
  if (name === "demo.crisis.failed") return `[hosted] error ${name}${said}: the /try/ demo's crisis check gave no answer; the turn was answered and saving is held in that conversation\n`;
  if (name === "demo.crisis.down") return `[hosted] error ${name}${said}: the /try/ demo's crisis check is DOWN (3 failures in a row, or a 5-minute failure streak); an email is sent to HOSTED_ALERT_EMAIL unless one went in the last hour or none is set. Visitors are answered and saving is held where it failed\n`;
  if (name === "demo.crisis.ok") return `[hosted] ${name}${said}: the /try/ demo's crisis check works again after the failures named\n`;
  if (name === "demo.crisis.alert.failed") return `[hosted] error ${name}: the crisis check's down email to HOSTED_ALERT_EMAIL didn't send; the streak's next failure tries again\n`;
  // GAUNTLET-R4 E: a /mcp call answered 401 — this process's count, why, and the client's name (`server.ts#clientWord`); never a token.
  if (name === "door.unauthorized") return `[hosted] ${name}${said}: a /mcp call was answered 401 (no token, or one that didn't check); n counts this process's since it started\n`;
  // A client connecting (`server.ts#noteClient`): beside the `mcp` line, which has its version but not how the sign-in was recognised.
  if (name === "mcp.client") return `[hosted] ${name} store=${store}${said}\n`;
  // A connection's end at the token doors, and a refresh refused: the app's word and the OAuth error's (`oauth.ts#ConnectionEvent`).
  if (name === "oauth.refresh.reused") return `[hosted] ${name}${said}: a refresh token was used a second time, so its connection ended; the app has to connect again\n`;
  if (name === "oauth.revoked") return `[hosted] ${name}${said}: an app cancelled its own token\n`;
  if (name === "oauth.refresh.refused") return `[hosted] ${name}${said}: the token door refused a refresh; n counts this process's since it started, apps it knows and unknown ones apart (said at 1, 10, 100, then every 1,000th)\n`;
  if (name === "oauth.refused") return `[hosted] ${name}${said}: connecting an AI was refused, or stopped, at this step; n counts this step, app and reason within an hour (the first 5 said, then 10, 100 and every 1,000th). docs/hosted/RUNBOOK.md, Errors, has the reasons\n`;
  if (name === "oauth.recovered") return `[hosted] ${name}${said}: a connect whose emailed link was opened elsewhere was finished with the code where it started; pairs with oauth.refused reason=link-elsewhere\n`;
  if (name === "hooks.setting-unreadable") return `[hosted] error ${name} storeTag=${store}: this store's memory setting (scopes.json) is there and can't be read, so a hook wake carried no memories and said so. Its person can't repair the file. Said once until it reads again\n`;
  if (name === "alert.failed") return `[hosted] ${name} which=${store}: an alert to HOSTED_ALERT_EMAIL didn't send; the next check (ten minutes) tries again\n`;
  // `storeTag=` is `storeTag` (SHA-256, the restore CLI's tag); `store=` is server.ts's per-process HMAC tag.
  // AR1: counts and codes only; the second argument is never an id here.
  if (name === "retention.failed") return `[hosted] ${name} code=${store}: a deleted account past its 365 days couldn't be forgotten this pass (r2: the bucket didn't answer; leftover: something of its store is still in the bucket; forget: its rows didn't go). It waits and is tried again\n`;
  if (name === "retention.waiting") return `[hosted] ${name} n=${store}: deleted accounts past their 365 days are waiting to be forgotten (uploads not proven landing yet, or the bucket not clean). A stale-uploads line is the thing to fix\n`;
  if (name === "backup.ensure.failed") return `[hosted] ${name} storeTag=${store}: this store is NOT backed up yet (its key or its place in litestream.yml failed; the audit has it). It is tried again every ten minutes once it has a key, and at the next restart, which retries it, and gives it a key if the bucket holds nothing of it\n`;
  if (name === "backup.ensure.finished") return `[hosted] ${name} storeTag=${store}: a store whose backup set-up had failed is backed up now\n`;
  if (name === "removal.overdue") return `[hosted] ${name} storeTag=${store}: a memory deleted in chat is overdue: more than 48 h past its erase, or claimed by an erase that didn't finish (it keeps failing, or the timer never reached it), or erased with its words still in the store's write-ahead file a day later. It stays hidden; the audit has removal.failed. Said once per hold\n`;
  if (name === "mail.welcome.failed" || name === "mail.nudge.failed") return `[hosted] ${name} storeTag=${store}: a new account's ${name === "mail.welcome.failed" ? "welcome" : "day-two nudge"} (EM1) didn't send. It is not tried again (each goes at most once). The audit has it\n`;
  if (name === "delete.mail.failed") return `[hosted] ${name} storeTag=${store}: a delete's email (R9) didn't send. The delete stands; the person saw its page. The audit has it\n`;
  if (name === "backup.key.minted") return `[hosted] ${name} storeTag=${store}: this store served with no backup key, here or in the bucket, and the bucket holds nothing of it. It has a key now; backed up once this start is serving\n`;
  if (name === "backup.waits") return `[hosted] ${name} storeTag=${store}: a database of this store is held, and has to be folded before Litestream reads it (read on as it is, its copy could go wrong), so it is left out of the backups for now. Tried again every 15 seconds and said again every hour; /readyz says backups: waits. If it lasts, something holds it open: a restart of the server lets go of it\n`;
  if (name === "backup.back") return `[hosted] ${name} storeTag=${store}: the database that was left out of the backups is streamed again, from a full copy\n`;
  if (name === "backup.host.set-aside") return `[hosted] ${name} storeTag=${store}: a forced restore moved a product database aside (*.pre-restore-*, swept after a day) and put the bucket's in its place. The audit has it\n`;
  if (name === "backup.host.outside") return `[hosted] ${name} storeTag=${store}: a product database's folder resolves outside its tenant's dir (a symlink): it is NOT backed up or restored. Said once per start\n`;
  if (name === "backup.server.set-aside") return `[hosted] ${name}: a forced control restore moved a server database aside (*.pre-restore-*, swept after a day) and put the bucket's in its place. The restore's output names its path\n`;
  if (name === "backup.server.outside") return `[hosted] ${name}: a server database's folder resolves outside the data root, or into hosted's own part of it (a symlink): it is NOT backed up or restored. The audit has its path. Said once per start\n`;
  if (name === "store.waiting-empty") return `[hosted] ${name} storeTag=${store}: this store lived, its files are missing here, and the bucket has nothing of it to restore: it waits forever. Its person's account delete works; start-over gives it a new store (docs/hosted/RUNBOOK.md)\n`;
  if (name === "export.readable") return `[hosted] ${name} storeTag=${store}: a person downloaded their memory as readable files (OWN1)\n`;
  if (name === "export.readable.failed") return `[hosted] ${name} storeTag=${store}: a readable download (OWN1) failed; nothing was sent and its scratch copy is removed. The person can try again\n`;
  if (name === "backup.refresh.failed") return `[hosted] ${name}: regenerating litestream.yml for the products' databases failed this tick; the next tick tries again\n`;
  if (name === "links.count.failed") return `[hosted] ${name}: a sign-in link asked for or used couldn't be added to the daily totals (funnel's "sign-in emails"); the sign-in went on. Said once until a restart, so the totals may be short from here\n`;
  if (name.startsWith("backup.keyless.")) {
    const reason = name.slice("backup.keyless.".length) as KeylessReason;
    return `[hosted] backup.keyless storeTag=${store} reason=${reason}: this store is NOT backed up, and no key was made: ${KEYLESS_WORDS[reason]}\n`;
  }
  return `[hosted] ${name} store=${store}\n`;
}

/**
 * The upload watch's log line (G3; `backup.ts#UploadWatch`), codes and minutes
 * only, one fixed shape for monitoring to match on `backup.uploads.stale`:
 *
 *   [hosted] backup.uploads.stale minutes=40 reason=no-rise
 *   [hosted] backup.uploads.ok after=50
 */
export function uploadsLine(e: UploadsEvent): string {
  return e.state === "stale" ? `[hosted] backup.uploads.stale minutes=${String(e.minutes)} reason=${e.reason}\n` : `[hosted] backup.uploads.ok after=${String(e.minutes)}\n`;
}

/** What each `backup.keyless` reason says to the operator (docs/hosted/RUNBOOK.md, If a start refuses). */
const KEYLESS_WORDS: Record<KeylessReason, string> = {
  "no-database": "its database isn't on this volume. It waits for a restore (RESTORE_ON_BOOT=1), or for start-over if it never reached the bucket",
  "replica-in-bucket": "the bucket holds backup objects of it under a key that is gone, and a new key would bury them. Tell the coordinator",
  tombstone: "the bucket has its tombstone: it was deleted, and the delete is finished at a start",
  "bucket-unproven": "the bucket had no control key before this start (NEW_BUCKET said it is new on purpose), so it isn't proven to be this volume's. If R2_BUCKET or R2_ENDPOINT is wrong after all, fix it before anything else; if it is right, the next start checks again (this start put the control key there)",
  "keys-newer": "this volume's keys (keys/keys.sqlite) were made after the store was first opened, so an older key of it may exist. Tell the coordinator",
  "bucket-unreadable": "the bucket didn't answer one of the checks. The next restart tries again",
  locked: "its account is set to be deleted (a pending delete), and a store set to be erased is never given a new key. It is erased at its deadline; if its person keeps it, the next start checks it like any store that lived with no key",
  sealed: "its key isn't on this volume (keys/keys.sqlite lost?), and the bucket has it sealed to the recovery key, which the server never holds. Stop the server and run recover-keys with the recovery private key (docs/hosted/RUNBOOK.md, Restore)",
};

/** CONTROL_ASIDE's label: what goes into the aside dir's and the guard's names. */
export const CONTROL_ASIDE_LABEL = /^[A-Za-z0-9_-]{1,32}$/;

/** Where a used CONTROL_ASIDE label is remembered: a dir the start-up sweep (`app.ts#sweepAside`) never lists. */
export const overrideGuard = (dataRoot: string, label: string): string => join(dataRoot, "overrides", `control-aside-${label}.used`);

/**
 * CONTROL_ASIDE=<label> (R3; the #653 final check's LOW): `serve` moves
 * `control/` to `control.aside-<label>` before anything opens it, so a
 * RESTORE_ON_BOOT start restores the bucket's control databases in its place.
 * The RUNBOOK's recovery for "…but not the key that wrote the bucket's backups".
 *
 * ONLY ON A VOLUME IN THAT STATE (the #655 review): the bucket has the control
 * key, this volume doesn't, and it holds a control database
 * (`foreignControlRefusal`). On any other volume `control/` may be the only
 * copy of every account (a bucket with no control backups has nothing to put
 * in its place, and the sweep deletes the aside a day later), so nothing moves
 * and no guard is written; the start goes on. A bucket that can't be read
 * throws: the start doesn't happen, and nothing moved.
 *
 * AT MOST ONCE PER LABEL, until a human sets a new one. The guard
 * (`overrides/control-aside-<label>.used`) is created exclusively as
 * `claimed <time>` BEFORE the move and rewritten `moved <time>` after it;
 * nothing ever deletes it (not the day-old sweep, which deletes the aside copy
 * itself, so a guard that was the copy's existence re-armed a forgotten
 * override a day later; not a crash-restart). A crash between the claim and
 * the move leaves `control/` where it was, the label used, and says so.
 * Re-arm on purpose with a new label.
 */
export async function controlAsideAtStart(dataRoot: string, label: string, backup: AppBackupOptions, now: number = Date.now()): Promise<{ line: string } | { refusal: string }> {
  if (!CONTROL_ASIDE_LABEL.test(label)) return { refusal: "refused: CONTROL_ASIDE must be a label of letters, digits, - and _ (at most 32), e.g. CONTROL_ASIDE=1." };
  const used = guardState(dataRoot, label);
  if (used !== null) return { line: used };
  if (foreignControlRefusal(dataRoot, await controlVolume(dataRoot, backup)) === null) {
    return { line: `CONTROL_ASIDE=${label}: this volume isn't refusing for the control key (or the bucket has no control backups to restore in its place): nothing moved. Unset CONTROL_ASIDE.` };
  }
  return controlAside(dataRoot, label, now, backup.serverDatabases ?? []);
}

/** What a guard already there says, or null for a label never used. */
function guardState(dataRoot: string, label: string): string | null {
  const guard = overrideGuard(dataRoot, label);
  if (!existsSync(guard)) return null;
  const claimedOnly = readFileSync(guard, "utf8").startsWith("claimed") && !existsSync(join(dataRoot, `control.aside-${label}`));
  return claimedOnly
    ? `CONTROL_ASIDE=${label} was claimed but the move didn't finish: nothing moved. Set a new label (CONTROL_ASIDE=<new label>) to try again.`
    : `CONTROL_ASIDE=${label} was used once already: nothing moved. Unset CONTROL_ASIDE (or set a new label to move control/ aside again).`;
}

/** The move itself, once the volume's state is checked (`controlAsideAtStart`). */
export function controlAside(dataRoot: string, label: string, now: number = Date.now(), serverDatabases: readonly string[] = []): { line: string } | { refusal: string } {
  if (!CONTROL_ASIDE_LABEL.test(label)) return { refusal: "refused: CONTROL_ASIDE must be a label of letters, digits, - and _ (at most 32), e.g. CONTROL_ASIDE=1." };
  const used = guardState(dataRoot, label);
  if (used !== null) return { line: used };
  const control = join(dataRoot, "control");
  const aside = join(dataRoot, `control.aside-${label}`);
  if (!existsSync(control)) return { line: `CONTROL_ASIDE=${label}: there is no control/ to move: nothing moved. Unset CONTROL_ASIDE.` };
  if (existsSync(aside)) return { line: `CONTROL_ASIDE=${label}: control.aside-${label} is already here, so nothing moved. Set a new label to move control/ aside.` };
  const guard = overrideGuard(dataRoot, label);
  mkdirSync(join(dataRoot, "overrides"), { recursive: true });
  try {
    writeFileSync(guard, `claimed ${new Date(now).toISOString()}\n`, { flag: "wx" });
  } catch (err) {
    // Only a guard already there means "used"; anything else (EACCES, ENOSPC) stops the start, saying so.
    if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
    return { line: guardState(dataRoot, label)! };
  }
  // The server databases (`AppBackupOptions.serverDatabases`) go with it: written beside control databases that
  // aren't the bucket's, they aren't the bucket's either, and kept here they would be streamed over its copies.
  // INTO control/ FIRST (`control/server-databases/<path>`), then control/ moves as one rename: a crash part-way
  // leaves those moved inside control/, and the next aside (a new label, as for any cut-short one) carries them
  // and finishes the rest. Each file and its -wal on its own, so a half-moved pair finishes too. Never through a
  // link (a link, dangling or not, or a folder resolving out of the product's part, stays and isn't counted); their
  // Litestream position goes.
  let moved = 0;
  for (const rel of serverDatabases) {
    const file = join(dataRoot, rel);
    if (!serverPathInside(dataRoot, file)) continue;
    const to = join(control, "server-databases", rel);
    let main = false;
    for (const [from, dest] of [[file, to], [`${file}-wal`, `${to}-wal`]] as const) {
      let plain = false;
      try {
        plain = !lstatSync(from).isSymbolicLink();
      } catch {
        /* not here */
      }
      if (!plain) continue;
      mkdirSync(dirname(to), { recursive: true, mode: 0o700 });
      renameSync(from, dest);
      if (from === file) main = true;
    }
    if (!main) continue;
    rmSync(`${file}-shm`, { force: true });
    rmSync(join(dataRoot, SERVER_DATABASES_META, rel), { recursive: true, force: true });
    moved += 1;
  }
  renameSync(control, aside);
  writeFileSync(guard, `moved ${new Date(now).toISOString()}\n`);
  return { line: `CONTROL_ASIDE=${label}: moved control/ to control.aside-${label}${moved > 0 ? ` with ${String(moved)} server databases` : ""} (deleted a day from now). Unset CONTROL_ASIDE now; it won't move anything again under this label.` };
}

/** What `prepareVolume` found: a refusal, or the start goes on (with what it restored, and a line to log). */
export interface Prepared {
  readonly refusal?: string;
  readonly restored?: string;
  /** A line for the log: NEW_BUCKET was used, or is set and changed nothing. */
  readonly note?: string;
  /**
   * NEW_BUCKET was used to turn backups on for a volume that ran with
   * `BACKUPS=off` (or to finish such a start that was cut short): `serve`
   * passes it to `app.start`, which records `backups-turned-on` in
   * `keys.sqlite` before anything else (`Backups#mintRefusal` reads it).
   */
  readonly firstBackup?: boolean;
}

/**
 * NEW_BUCKET's value for the bucket this server is pointed at (R7; the #661
 * review): R2_ENDPOINT's host, a slash, R2_BUCKET. Bound to both, so a variable
 * left set never vouches for another bucket, by name or by account.
 */
export function newBucketValue(backup: AppBackupOptions): string {
  return `${new URL(backup.endpoint).host}/${backup.bucket}`;
}

/** Any store's key file on this volume (`tenants/<id>/litestream.key`): a store was given a backup key here. */
function storeKeyFiles(dataRoot: string): boolean {
  const root = join(dataRoot, "tenants");
  if (!existsSync(root)) return false;
  return readdirSync(root).some((id) => STORE_ID.test(id) && existsSync(join(root, id, "litestream.key")));
}

/** Anything on this volume that says it has been backed up (the M2 refusal of BACKUPS=off; R7's T3). */
export function backupTraces(dataRoot: string): boolean {
  return existsSync(join(dataRoot, "keys", "keys.sqlite")) || existsSync(join(dataRoot, "control", "litestream.key")) || storeKeyFiles(dataRoot);
}

/**
 * Did this volume LIVE: is there anyone or anything a start against the wrong
 * bucket could lose (R7; the #661 review's HIGH 2)? A person or a store in the
 * accounts database (any state: a deleted one leaves its row), or a store's dir.
 * A deleted account FORGOTTEN after 365 days (AR1, CONTRACT §31c) leaves no row,
 * so a volume whose only people were forgotten reads as never lived. Harmless:
 * the question is what a wrong-bucket start could lose, and a forgotten account
 * has nothing left to lose (no store, no key, nothing in the bucket: the pass
 * proved that before it forgot).
 * Not a control key, a key file or an invite alone: a first start cut short
 * leaves those, with nothing to lose. An accounts database that can't be read
 * is its own case ("unreadable", the #661 re-check's A3): never new, never
 * NEW_BUCKET.
 */
function volumeLived(dataRoot: string): "no" | "yes" | "unreadable" {
  const people = accountRows(dataRoot);
  if (people === null) return "unreadable";
  const root = join(dataRoot, "tenants");
  return people > 0 || (existsSync(root) && readdirSync(root).some((id) => STORE_ID.test(id))) ? "yes" : "no";
}

/**
 * People and stores in the accounts database, any state; 0 when the file is missing or empty; null when it can't be read.
 * READ-ONLY, so the look changes nothing the start (or a person helping) finds after it. An empty file is never opened:
 * SQLite deletes the `-wal` beside one, which may be the last copy of the accounts. A read-only open can fail where
 * the server's own wouldn't (a `-wal` left without its `-shm`), so that one is tried before "can't be read".
 */
function accountRows(dataRoot: string): number | null {
  const path = join(dataRoot, "control", "accounts.sqlite");
  if (!existsSync(path) || statSync(path).size === 0) return 0;
  const TABLES = "SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name IN ('people', 'stores')";
  const ROWS = "SELECT (SELECT COUNT(*) FROM people) + (SELECT COUNT(*) FROM stores) AS n";
  try {
    const db = openReadOnly(path, !existsSync(`${path}-wal`));
    const n = (sql: string): number => {
      const st = db.prepare(sql);
      try {
        return (st.all() as { n: number }[])[0]?.n ?? 0;
      } finally {
        (st as { finalize?: () => void }).finalize?.(); // bun: one left to the collector keeps the closed file open
      }
    };
    try {
      return n(TABLES) < 2 ? 0 : n(ROWS);
    } finally {
      db.close();
    }
  } catch {
    try {
      const db = openDb(path, { wal: true });
      try {
        return (db.get<{ n: number }>(TABLES)?.n ?? 0) < 2 ? 0 : (db.get<{ n: number }>(ROWS)?.n ?? 0);
      } finally {
        db.close();
      }
    } catch {
      return null;
    }
  }
}

/**
 * AN EMPTY ACCOUNTS DATABASE WHERE THERE SHOULD BE ONE (2026-12-22): the file is missing, empty or holds nobody, and
 * people's stores are on this volume, their keys are in the bucket, or a -wal with something in it was left behind. Started, the server would run with no accounts,
 * and the sidecar would stream that over the real ones' backup. The refusal, or null.
 *
 *   - Anyone in the database (any state): null, and the bucket is never asked. A server with accounts can't be stopped
 *     by this.
 *   - The control key or the control replicas in the bucket are NOT evidence: a new server puts both there at its first
 *     start, before anyone signs up.
 *   - The bucket doesn't answer: refused, since an empty database can't be told from a lost one. Such a start fails
 *     anyway (INTERFACE-GAPS §9), and the next one asks again.
 *   - A file that can't be read is not this case: the start fails opening it.
 */
export async function emptyAccountsRefusal(dataRoot: string, backup: AppBackupOptions | null): Promise<string | null> {
  if (accountRows(dataRoot) !== 0) return null;
  const file = join(dataRoot, "control", "accounts.sqlite");
  const wal = existsSync(`${file}-wal`) && (!existsSync(file) || statSync(file).size === 0) && statSync(`${file}-wal`).size > 0;
  const tenants = join(dataRoot, "tenants");
  const here = existsSync(tenants) ? readdirSync(tenants).filter((id) => STORE_ID.test(id) && existsSync(join(tenants, id, "store", DATABASE_FILE))).length : 0;
  let evidence = here > 0 ? `this volume has the memory of ${String(here)} account${here === 1 ? "" : "s"}` : null;
  // SQLite writes the file before its first -wal, so this one belonged to a file that was emptied; opening the empty file deletes it.
  if (evidence === null && wal) evidence = "a -wal with something in it is beside it, which may be the last copy of the accounts";
  if (evidence === null && backup !== null) {
    try {
      const kept = new Set((await backup.objects.list("keys/")).map((k) => keyObjectId(k)?.id).filter((id) => id !== undefined && STORE_ID.test(id))).size;
      if (kept > 0) evidence = `the bucket has the backup keys of ${String(kept)} account${kept === 1 ? "" : "s"}`;
    } catch {
      return "refused: the accounts database (control/accounts.sqlite) is empty, and the bucket didn't answer, so whether this server had accounts can't be told. Nothing was changed. Deploy again once the bucket answers.";
    }
  }
  if (evidence === null) return null;
  return `refused: the accounts database (control/accounts.sqlite) is missing or empty, but ${evidence}. The server refuses to start on an empty accounts database when there should be one: its backup would be replaced by the empty one. Nothing was changed. How to bring the accounts back: docs/hosted/RUNBOOK.md, If a start refuses, "The accounts database is missing or empty".`;
}

/** `keys.sqlite`'s backup facts (R7), read only when the file is here. */
function volumeFacts(dataRoot: string, backup: AppBackupOptions): { turnedOn: boolean; controlInBucket: boolean } {
  const path = join(dataRoot, "keys", "keys.sqlite");
  if (!existsSync(path)) return { turnedOn: false, controlInBucket: false };
  const keys = new KeyStore({ path, wrapper: backup.wrapper });
  try {
    return { turnedOn: keys.fact("backups-turned-on") !== null, controlInBucket: keys.fact("control-key-in-bucket") !== null };
  } finally {
    keys.close();
  }
}

/**
 * BEFORE ANYTHING OPENS A CONTROL DATABASE (`serve`, `invite`, `rewrap`,
 * `start-over`; `restore` asks `emptyBucketGate`): is this volume the one that
 * wrote the bucket's backups? (The #OL2b review, H2; R7.)
 *
 *   - The bucket has no `keys/control.wrapped`: a volume with nothing to lose
 *     (no person, no store) starts as a new server. One that LIVED is refused
 *     unless NEW_BUCKET names this bucket (`emptyBucket`): otherwise the start
 *     would make the volume a control key in that bucket and back the control
 *     databases up there, and with a wrong R2_BUCKET every control write from
 *     then on goes to the wrong bucket.
 *   - This volume holds the control key too: it is the bucket's. A control
 *     database missing from it (a control restore cut short) is restored alone
 *     with a runner, refused without one. Never made empty: an empty one would
 *     be replicated over the real one.
 *   - The bucket has the key and this volume doesn't: the volume lost its data
 *     (or is new). With no control database here, restore them (a runner) or
 *     refuse, saying how. With one here (made by an `invite`, a `BACKUPS=off`
 *     run, …), always refuse: it isn't the real one, and it would replace it.
 *
 * And, whichever of these let it go on: an accounts database that is empty
 * where there should be one is refused (`emptyAccountsRefusal`).
 */
export async function prepareVolume(dataRoot: string, backup: AppBackupOptions, run: LitestreamRun | null, opts: { newBucket?: string | undefined } = {}): Promise<Prepared> {
  const prepared = await prepareControl(dataRoot, backup, run, opts);
  if (prepared.refusal !== undefined) return prepared;
  // Last, so a control database restored just now is looked at too.
  const empty = await emptyAccountsRefusal(dataRoot, backup);
  if (empty === null) return prepared;
  return { refusal: prepared.restored === undefined ? empty : `${empty} (It was restored from the bucket just now, so the bucket's newest copy is empty too.)` };
}

async function prepareControl(dataRoot: string, backup: AppBackupOptions, run: LitestreamRun | null, opts: { newBucket?: string | undefined }): Promise<Prepared> {
  const v = await controlVolume(dataRoot, backup);
  const newBucket = opts.newBucket === undefined || opts.newBucket === "" ? undefined : opts.newBucket;
  if (!v.bucketKey) return emptyBucket(dataRoot, backup, v, newBucket);
  const unused = newBucket === undefined ? {} : { note: "NEW_BUCKET is set, but the bucket already has the control key: it changed nothing. Unset NEW_BUCKET." };
  if (v.localKey && v.present.length === CONTROL_DATABASES.length) {
    // Control is whole; a server database may still be missing (`AppBackupOptions.serverDatabases`).
    const server = await serverDatabasesAtStart(dataRoot, backup, run);
    return { ...server, ...unused, ...(server.note === undefined || unused.note === undefined ? {} : { note: `${unused.note} ${server.note}` }) };
  }
  const foreign = foreignControlRefusal(dataRoot, v);
  if (foreign !== null) return { refusal: foreign };
  if (run === null) {
    return {
      refusal: v.localKey
        ? `refused: ${String(CONTROL_DATABASES.length - v.present.length)} of the control databases are missing from this volume, and the bucket has their backups. Set RESTORE_ON_BOOT=1 and deploy again to restore them (docs/hosted/RUNBOOK.md, Restore).`
        : "refused: this volume has no accounts database, but the bucket has backups. Set RESTORE_ON_BOOT=1 and deploy again to restore them (docs/hosted/RUNBOOK.md, Restore), or point R2_BUCKET at an empty bucket for a new server.",
    };
  }
  const outside: string[] = [];
  const r = await restoreControl(dataRoot, backup, run, { missingOnly: true, onServerDatabase: (rel) => void outside.push(rel) });
  if (r.restored + r.kept < CONTROL_DATABASES.length) return { refusal: `refused: the bucket's key object is there, but ${String(r.empty)} control databases have no replica to restore from. Nothing was started.` };
  const note = [unused.note, outsideNote(outside)].filter((n) => n !== undefined).join(" ");
  return { restored: `${String(r.restored)} restored, ${String(r.kept)} already here${serverWords(backup, r.server)}`, ...(note === "" ? {} : { note }) };
}

/** "; server databases: …" when the host named any, else nothing (the line is as before). */
function serverWords(backup: AppBackupOptions, s: { restored: number; empty: number; kept: number }): string {
  return (backup.serverDatabases ?? []).length === 0 ? "" : `; server databases: ${String(s.restored)} restored, ${String(s.kept)} already here, ${String(s.empty)} with no backup`;
}

const outsideNote = (outside: readonly string[]): string | undefined =>
  outside.length === 0 ? undefined : `server databases NOT backed up or restored, their folder resolving outside the data root or into hosted's own part of it (a symlink): ${outside.join(", ")}.`;

/**
 * A START WITH CONTROL WHOLE, AND A SERVER DATABASE MISSING (`AppBackupOptions.serverDatabases`): one the bucket
 * has a replica of is restored with a runner (RESTORE_ON_BOOT), and refused without one, as a missing control
 * database is: the product would make an empty one at its start, and the sidecar would stream it over the backup.
 * One the bucket has nothing of is the product's to make. One here is never touched.
 */
async function serverDatabasesAtStart(dataRoot: string, backup: AppBackupOptions, run: LitestreamRun | null): Promise<Prepared> {
  if ((backup.serverDatabases ?? []).length === 0) return {};
  const keys = new KeyStore({ path: join(dataRoot, "keys", "keys.sqlite"), wrapper: backup.wrapper });
  let missing: string[];
  try {
    const b = new Backups({ dataRoot, keys, objects: backup.objects, sealer: backup.sealer, bucket: backup.bucket, endpoint: backup.endpoint, sidecar: null, serverDatabases: backup.serverDatabases ?? [], liveStores: () => [] });
    missing = await b.serverMissingWithReplica();
  } finally {
    keys.close();
  }
  if (missing.length === 0) return {};
  if (run === null) {
    return { refusal: `refused: the server database${missing.length === 1 ? "" : "s"} ${missing.join(", ")} ${missing.length === 1 ? "is" : "are"} missing from this volume, and the bucket has ${missing.length === 1 ? "its backup" : "their backups"}. Set RESTORE_ON_BOOT=1 and deploy again to restore (docs/hosted/RUNBOOK.md, Restore): started without it, the product would make an empty one and back it up over the bucket's.` };
  }
  const outside: string[] = [];
  const r = await restoreControl(dataRoot, backup, run, { missingOnly: true, onServerDatabase: (rel) => void outside.push(rel) });
  const note = outsideNote(outside);
  return { restored: `${String(r.restored)} restored, ${String(r.kept)} already here${serverWords(backup, r.server)}`, ...(note === undefined ? {} : { note }) };
}

/** R7's check alone, for `restore` (whose own control rules are `restoreControl`'s): {} when the bucket has the control key. */
export async function emptyBucketGate(dataRoot: string, backup: AppBackupOptions, newBucket: string | undefined): Promise<Prepared> {
  const v = await controlVolume(dataRoot, backup);
  return v.bucketKey ? {} : emptyBucket(dataRoot, backup, v, newBucket === "" ? undefined : newBucket);
}

/**
 * A BUCKET WITH NO CONTROL KEY (R7). The case is read from what the volume
 * holds, in this order:
 *
 *   - nothing to lose (`volumeLived`): a new server, whatever keys a first
 *     start cut short left (a GET or PUT that failed, an invite made first);
 *   - `backups-turned-on` without `control-key-in-bucket`: a NEW_BUCKET start
 *     turning backups on was cut short. NEW_BUCKET again finishes it;
 *   - the control key here: backed up to some bucket, so R2_BUCKET (or
 *     R2_ENDPOINT) is most likely wrong. NEW_BUCKET moves it, on purpose;
 *   - a key file (`control/` or a store's) but no control key: backed up, and
 *     `keys.sqlite` lost. NEW_BUCKET never counts here: the stores' keys are
 *     in the old bucket, and a new one could only hold them keyless;
 *   - none of those: it ran with BACKUPS=off. NEW_BUCKET turns backups on.
 *
 * NEW_BUCKET counts only as `newBucketValue` (endpoint host and bucket).
 */
function emptyBucket(dataRoot: string, backup: AppBackupOptions, v: ControlVolume, newBucket: string | undefined): Prepared {
  const value = newBucketValue(backup);
  const unset = " Unset NEW_BUCKET once it is serving.";
  const lived = volumeLived(dataRoot);
  if (lived === "no") {
    return newBucket === undefined ? {} : { note: "NEW_BUCKET is set, but this volume has no person and no store yet, so it starts as a new server without it: it changed nothing. Unset NEW_BUCKET." };
  }
  if (lived === "unreadable") {
    // Never NEW_BUCKET here: the start would only fail opening it (the #661 re-check, A3).
    return { refusal: `refused: control/accounts.sqlite is on this volume but isn't a database this server can read (a damaged file, or one copied in by hand), and the bucket R2_ENDPOINT and R2_BUCKET name ("${newBucketValue(backup)}") has no control key. Nothing was made or put. Point R2_BUCKET and R2_ENDPOINT at the bucket that has this volume's backups and deploy once with CONTROL_ASIDE=<new label> and RESTORE_ON_BOOT=1, or tell the coordinator (docs/hosted/RUNBOOK.md, If a start refuses).` };
  }
  const vouched = newBucket === value;
  const mismatch = newBucket === undefined || vouched ? "" : ` (NEW_BUCKET is set, but not to "${value}", so it doesn't count.)`;
  const optIn = `set NEW_BUCKET=${value} (R2_ENDPOINT's host and R2_BUCKET) for one deploy, then unset it`;
  const where = `the bucket R2_ENDPOINT and R2_BUCKET name ("${value}")`;
  const runbook = " (docs/hosted/RUNBOOK.md, If a start refuses).";
  const facts = volumeFacts(dataRoot, backup);
  if (facts.turnedOn && !facts.controlInBucket) {
    if (vouched) return { note: `NEW_BUCKET=${value}: finishing a start that turned backups on and was cut short before this volume's control key reached the bucket.${unset}`, firstBackup: true };
    return { refusal: `refused: a start that turned backups on (NEW_BUCKET) was cut short before this volume's control key reached the bucket, and ${where} has no control key. If that is the bucket you are turning backups on into, ${optIn}; if R2_BUCKET or R2_ENDPOINT changed since, fix it${runbook}${mismatch}` };
  }
  if (v.localKey) {
    if (vouched) return { note: `NEW_BUCKET=${value}: this volume was backed up to another bucket, and starts on this one, which has no control key, on purpose. Its control key, its databases and its stores' keys are backed up here from this start.${unset}` };
    return { refusal: `refused: this volume has been backed up (its control key is in keys/keys.sqlite), but ${where} has no control key: R2_BUCKET or R2_ENDPOINT is most likely wrong. Fix it and deploy again. Only if this is a new, empty bucket on purpose (a move to a new bucket), ${optIn}${runbook}${mismatch}` };
  }
  if (existsSync(join(dataRoot, "control", "litestream.key")) || storeKeyFiles(dataRoot)) {
    // Never a NEW_BUCKET here (the #661 review): the stores' keys went with keys.sqlite and are in the old bucket only.
    return { refusal: `refused: this volume has been backed up (a backup key file is here) but has lost keys/keys.sqlite, and ${where} has no control key: R2_BUCKET or R2_ENDPOINT is most likely wrong. Fix it and deploy again; the right bucket then needs recover-keys with the recovery private key (with --control-aside <new label> when control databases are here), then RESTORE_ON_BOOT=1, which bring the keys and databases back. A new bucket can't take this volume: its stores' keys are only in the old one. If the old bucket is gone, tell the coordinator${runbook}` };
  }
  if (vouched) return { note: `NEW_BUCKET=${value}: this volume ran without backups (BACKUPS=off) and starts on this bucket, which has no control key, on purpose. Its control databases and every store are backed up here from this start.${unset}`, firstBackup: true };
  return { refusal: `refused: this volume has people or stores but has never been backed up: it ran with BACKUPS=off. ${where[0]!.toUpperCase()}${where.slice(1)} has no control key. To turn backups on into this bucket, ${optIn}; this start then backs up the control databases and every store. If R2_BUCKET or R2_ENDPOINT is wrong, fix it instead${runbook}${mismatch}` };
}

/** The M2 refusal (the #653 review; store key files counted since the #661 review). */
const BACKUPS_OFF_REFUSAL = "refused: BACKUPS=off on a volume that has been backed up (keys/keys.sqlite, control/litestream.key or a store's litestream.key is here). Name the bucket instead.";

/**
 * A secret for a command (WB1: the recovery private key): from `--key-file
 * <path>`, or stdin. On a terminal it is read with the echo off, so a pasted key
 * never shows; piped, the whole of stdin. Never from the environment, never
 * printed or logged.
 */
async function readSecret(args: readonly string[], what: string): Promise<string> {
  if (args.includes("--key-file")) {
    const path = args[args.indexOf("--key-file") + 1];
    if (path === undefined || path.startsWith("--")) throw new Error("--key-file needs a path");
    return readFileSync(path, "utf8");
  }
  const stdin = process.stdin;
  // Piped: read fd 0 to its end, synchronously (a stream already ended before
  // anything listened would leave nothing to keep the process alive under bun).
  if (stdin.isTTY !== true) return readFileSync(0, "utf8");
  process.stderr.write(`${what} (paste it, then Enter; it isn't shown): `);
  stdin.setRawMode(true);
  stdin.resume();
  return new Promise<string>((done, fail) => {
    let text = "";
    const onData = (d: Buffer | string): void => {
      for (const ch of d.toString("utf8")) {
        if (ch === "\r" || ch === "\n" || ch === "\u0004") {
          stdin.off("data", onData);
          stdin.setRawMode(false);
          stdin.pause();
          process.stderr.write("\n");
          done(text);
          return;
        }
        if (ch === "\u0003") {
          stdin.off("data", onData);
          stdin.setRawMode(false);
          stdin.pause();
          process.stderr.write("\n");
          fail(new Error("cancelled"));
          return;
        }
        if (ch === "\u007f" || ch === "\b") text = text.slice(0, -1);
        else text += ch;
      }
    };
    stdin.on("data", onData);
  });
}

/**
 * `hold` (WB1): a start-command override for a stopped server. It opens nothing
 * on the volume and reads no key: it answers `/livez` and `/readyz` (so the platform keeps
 * the container, and `railway ssh` reaches it for `recover-keys`) and `503` to
 * everything else, until it is stopped.
 */
async function hold(env: Record<string, string | undefined>): Promise<void> {
  const port = Number(env["PORT"] ?? "8080");
  const server = createServer((req, res) => {
    // /livez for Railway's healthcheck (/readyz while the setting still names it), /healthz for the image's own (Dockerfile HEALTHCHECK).
    const path = (req.url ?? "").split("?")[0];
    if (path === "/livez" || path === "/readyz" || path === "/healthz") {
      res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" }).end(`${JSON.stringify({ ready: true, holding: true })}\n`);
      return;
    }
    res.writeHead(503, { "content-type": "text/plain; charset=utf-8", "retry-after": "300" }).end("Down for maintenance. Back soon.\n");
  });
  await new Promise<void>((r) => server.listen(port, "0.0.0.0", () => r()));
  process.stderr.write(`[hosted] holding on port ${String(port)}: nothing is served and nothing on the volume is open. Clear the start-command override to serve again.\n`);
  await new Promise<void>((resolveStop) => {
    process.once("SIGINT", () => resolveStop());
    process.once("SIGTERM", () => resolveStop());
  });
  await new Promise<void>((r) => server.close(() => r()));
}

/** The commands that need no volume, no bucket and no environment but their arguments (WB1's recovery key; `hold`). */
async function keyCommand(command: string, rest: readonly string[], env: Record<string, string | undefined>): Promise<boolean> {
  if (command === "recovery-keygen") {
    // To the terminal only, no file (the #768 delta review: `rm -P` does nothing on APFS, and a Desktop is often
    // synced and backed up). Shown once; nothing keeps it.
    if (rest.length > 0) throw new Error("recovery-keygen takes no argument: it prints the new private key to this terminal once and writes no file");
    const k = generateRecoveryKey();
    process.stdout.write(
      [
        `HOSTED_RECOVERY_PUBKEY=${k.publicText}`,
        `fingerprint ${k.fingerprint}`,
        "",
        "The PRIVATE key, shown this once and saved nowhere. Copy the line below to the password manager and to paper now,",
        "check each copy with `recovery-fingerprint` (it must print the fingerprint above), write the fingerprint beside",
        "both, then clear this terminal. It never goes into Railway, a chat, a commit or a log.",
        "",
        k.privateText,
        "",
      ].join("\n"),
    );
    return true;
  }
  if (command === "recovery-fingerprint") {
    const opener = recoveryOpenerFromText(await readSecret(rest, "recovery private key"));
    if ("refusal" in opener) {
      process.stderr.write(`[hosted] refused: ${opener.refusal}\n`);
      process.exitCode = 1;
      return true;
    }
    process.stdout.write(`fingerprint ${opener.fingerprint}\n`);
    const sealer = recoverySealerFromEnv(env);
    if (!("refusal" in sealer)) process.stdout.write(sealer.fingerprint === opener.fingerprint ? "it is the key HOSTED_RECOVERY_PUBKEY names\n" : `NOT the key HOSTED_RECOVERY_PUBKEY names (${sealer.fingerprint})\n`);
    return true;
  }
  if (command === "hold") {
    await hold(env);
    return true;
  }
  return false;
}

async function main(): Promise<void> {
  const env = process.env as Record<string, string | undefined>;
  const [command = "serve", ...rest] = process.argv.slice(2);
  if (await keyCommand(command, rest, env)) return;
  if (command === "litestream-ops") {
    // Before everything else on purpose: it reads the sidecar's metrics on loopback, no file, no key,
    // no bucket, and prints aggregates only (litestream-ops.ts).
    const out = await litestreamOpsCommand();
    if ("refusal" in out) {
      process.stderr.write(`[hosted] ${out.refusal}\n`);
      process.exitCode = 1;
      return;
    }
    process.stdout.write(`${out.text}\n`);
    return;
  }
  const read = readEnv(env, command);
  if (!read.ok) {
    process.stderr.write(`[hosted] ${read.refusal}\n`);
    process.exitCode = 1;
    return;
  }
  if (command === "signups") {
    // Before the backup checks on purpose: it reads one file, and needs no key
    // and no bucket. Nothing below this line runs for it (signups.ts).
    const out = signupsCommand(join(read.dataRoot, "control", "accounts.sqlite"));
    if ("refusal" in out) {
      process.stderr.write(`[hosted] ${out.refusal}\n`);
      process.exitCode = 1;
      return;
    }
    process.stdout.write(`${out.text}\n`);
    return;
  }
  if (command === "admin-id") {
    // TRY-REVIEW: the one account's person id for HOSTED_ADMIN_ACCOUNTS, read-only, as `signups` (admin-demo.ts).
    const out = rest.length === 1 ? adminIdCommand(join(read.dataRoot, "control", "accounts.sqlite"), rest[0] ?? "") : { refusal: "usage: admin-id <email>" };
    if ("refusal" in out) {
      process.stderr.write(`[hosted] ${out.refusal}\n`);
      process.exitCode = 1;
      return;
    }
    process.stdout.write(`${out.text}\n`);
    return;
  }
  if (command === "demo-digest") {
    // TRY-REVIEW part 4: as `signups`, one control file read, no key, no bucket (demo-counts.ts). Counts only.
    const day = rest.length === 0 ? new Date().toISOString().slice(0, 10) : rest.length === 2 && rest[0] === "--day" ? (rest[1] ?? "") : "";
    const out = demoDigestCommand(join(read.dataRoot, "control", "accounts.sqlite"), day);
    if ("refusal" in out) {
      process.stderr.write(`[hosted] ${out.refusal}\n`);
      process.exitCode = 1;
      return;
    }
    process.stdout.write(`${out.text}\n`);
    return;
  }
  if (command === "funnel") {
    // The same place and the same reasons as `signups`: two control files read, no key, no bucket (funnel.ts).
    if (rest.some((a) => a !== "--include-ours")) {
      process.stderr.write("[hosted] usage: funnel [--include-ours]\n");
      process.exitCode = 1;
      return;
    }
    const out = funnelCommand(
      { accounts: join(read.dataRoot, "control", "accounts.sqlite"), oauth: join(read.dataRoot, "control", "oauth.sqlite") },
      { includeOurs: rest.includes("--include-ours"), env },
    );
    if ("refusal" in out) {
      process.stderr.write(`[hosted] ${out.refusal}\n`);
      process.exitCode = 1;
      return;
    }
    process.stdout.write(`${out.text}\n`);
    return;
  }
  if (command === "mail") {
    // The sibling of `funnel`: the same two control files read-only, no key, no bucket (mail.ts).
    if (rest.some((a) => a !== "--include-ours")) {
      process.stderr.write("[hosted] usage: mail [--include-ours]\n");
      process.exitCode = 1;
      return;
    }
    const out = mailCommand(
      { accounts: join(read.dataRoot, "control", "accounts.sqlite"), oauth: join(read.dataRoot, "control", "oauth.sqlite") },
      { includeOurs: rest.includes("--include-ours"), env },
    );
    if ("refusal" in out) {
      process.stderr.write(`[hosted] ${out.refusal}\n`);
      process.exitCode = 1;
      return;
    }
    process.stdout.write(`${out.text}\n`);
    return;
  }
  if (command === "invite" || command === "spots" || command === "demo" || command === "migrate-keys" || command === "start-over" || command === "reviewer" || command === "quota" || command === "unsubscribe" || command === "import" || command === "sync-empty" || command === "resident") {
    // None may make a control database on a volume that isn't the bucket's
    // (prepareVolume); `invite` needs the backups named or BACKUPS=off said
    // (the #653 review, L6), so it can never skip that check by accident.
    const configured = backupFromEnv(env, read.dataRoot);
    // BACKUPS=off on a volume backed up (M2), for these commands too (the #661 review).
    if (configured === null && backupTraces(read.dataRoot)) {
      process.stderr.write(`[hosted] ${BACKUPS_OFF_REFUSAL}\n`);
      process.exitCode = 1;
      return;
    }
    if (configured !== null && "refusal" in configured) {
      process.stderr.write(`[hosted] ${configured.refusal}\n`);
      process.exitCode = 1;
      return;
    }
    if (configured !== null) {
      const prepared = await prepareVolume(read.dataRoot, configured, null, { newBucket: env["NEW_BUCKET"] });
      if (prepared.refusal !== undefined) {
        process.stderr.write(`[hosted] ${prepared.refusal}\n`);
        process.exitCode = 1;
        return;
      }
      if (prepared.note !== undefined) process.stderr.write(`[hosted] ${prepared.note}\n`);
    } else {
      const empty = await emptyAccountsRefusal(read.dataRoot, null);
      if (empty !== null) {
        process.stderr.write(`[hosted] ${empty}\n`);
        process.exitCode = 1;
        return;
      }
    }
    if (command === "import") {
      // UP1: a big local memory moved in by the operator, the server stopped (`hold`), as `restore` runs.
      const out = await importCommand(read.dataRoot, configured, rest, openEmbedder(withEmbedderDefault({})), process.env["HOSTED_SYNC"] === "1");
      process.stdout.write(`${out.text}\n`);
      if (!out.ok) process.exitCode = 1;
      return;
    }
    if (command === "sync-empty") {
      const out = await syncEmptyCommand(read.dataRoot);
      process.stdout.write(`${out.text}\n`);
      if (!out.ok) process.exitCode = 1;
      return;
    }
    if (command === "start-over") {
      if (configured === null) {
        process.stderr.write("[hosted] refused: start-over needs the bucket (not BACKUPS=off).\n");
        process.exitCode = 1;
        return;
      }
      process.stdout.write(`${await startOverCommand(read.dataRoot, configured, rest[0])}\n`);
      return;
    }
  }
  if (command === "spots") {
    // SU1: N is accounts in all, every person counted (invited ones and the
    // operator's own too), so `spots set 10` with 4 accounts opens 6. Lowering
    // it removes nobody. A bad N is refused, never read as a default.
    // EC1: `spots emails M` sets the hourly email cap while open, a sibling of
    // `set N` so either changes without restating the other.
    let set: number | null = null;
    let emails: number | null = null;
    if (rest.length > 0) {
      const n = Number(rest[1]);
      const max = rest[0] === "emails" ? MAX_EMAILS_PER_HOUR : MAX_SPOTS;
      if ((rest[0] !== "set" && rest[0] !== "emails") || rest.length !== 2 || !/^\d+$/.test(rest[1] ?? "") || !Number.isInteger(n) || n > max) {
        process.stderr.write(
          `[hosted] refused: spots takes nothing (show), \`set N\` (N a whole number from 0 to ${String(MAX_SPOTS)}) or \`emails M\` (M a whole number from 0 to ${String(MAX_EMAILS_PER_HOUR)}).\n`,
        );
        process.exitCode = 1;
        return;
      }
      if (rest[0] === "set") set = n;
      else emails = n;
    }
    const accounts = new Accounts({ path: `${read.dataRoot}/control/accounts.sqlite` });
    if (set !== null) accounts.setSpots(set);
    if (emails !== null) accounts.setEmailsPerHour(emails);
    const s = accounts.spots();
    const shown = publicSpots(s);
    const cap = accounts.emailCap();
    accounts.close();
    process.stdout.write(
      `spots: ${String(s.total)} (accounts in all)\npeople: ${String(s.people)} (accounts that exist now)\nleft: ${String(s.left)} (sign-up stays open at 0: the spots only count and alert); /spots shows ${String(shown.left)} left of a public window of ${String(shown.total)} (windows of ${String(PUBLIC_SPOTS_WINDOW)})\n` +
        `emails: ${String(cap.perHour)} an hour (${String(cap.thisHour)} this hour${cap.reached ? ": reached, new addresses wait for the next hour" : ""})\n`,
    );
    return;
  }
  if (command === "demo") {
    // DEMO D1 (2026-12-15): the /try/ demo's switch and daily cap. `demo` shows them, today's spend and counts;
    // `demo on`, `demo off`, `demo cap <dollars>` (e.g. 5 or 7.50) change them at the next request, no restart.
    // Safe beside the running server (one small write). HOSTED_DEMO=off, or no DEMO_ANTHROPIC_API_KEY, is off too.
    // TRY6-D (12-17): `demo share on|off`, "Continue on another device" (the share link); off until turned on.
    const sub = rest[0];
    const dollars = sub === "cap" && rest.length === 2 && /^\d{1,3}(\.\d{1,2})?$/.test(rest[1] ?? "") ? Math.round(Number(rest[1]) * 100) : null;
    const share = sub === "share" && rest.length === 2 && (rest[1] === "on" || rest[1] === "off") ? rest[1] === "on" : null;
    if (!(rest.length === 0 || (rest.length === 1 && (sub === "on" || sub === "off")) || dollars !== null || share !== null) || (dollars !== null && dollars > DEMO_MAX_CAP_CENTS)) {
      process.stderr.write(`[hosted] refused: demo takes nothing (show), \`on\`, \`off\`, \`cap <dollars>\` (0 to ${String(DEMO_MAX_CAP_CENTS / 100)}, cents allowed) or \`share on|off\`.\n`);
      process.exitCode = 1;
      return;
    }
    const accounts = new Accounts({ path: `${read.dataRoot}/control/accounts.sqlite` });
    if (sub === "on" || sub === "off") accounts.setDemoSwitch({ on: sub === "on" });
    if (dollars !== null) accounts.setDemoSwitch({ capCents: dollars });
    if (share !== null) accounts.setDemoSwitch({ share });
    // Off ends every share link and every joined browser now (the server also does at its next request); on revives none.
    const dropped = share === false ? dropDemoShares(read.dataRoot) : null;
    const sw = accounts.demoSwitch();
    const day = new Date().toISOString().slice(0, 10);
    const spend = accounts.spend.row("demo", day);
    const counts = accounts.dayCounts.since("demo", day).filter((c) => c.name !== "spent-micros");
    accounts.close();
    process.stdout.write(
      `demo: ${sw.on ? "on" : "off"}${env["HOSTED_DEMO"] === "off" ? " (but HOSTED_DEMO=off on the server keeps it off)" : ""}\n` +
        `share link (continue on another device): ${sw.share ? "on" : "off"}${dropped === null ? "" : ` (${String(dropped)} link and joined-browser rows deleted)`}\n` +
        `cap: $${(sw.capCents / 100).toFixed(2)} a UTC day (the cheaper model from ${String(Math.round(DEMO_SWITCH_SHARE * 100))}% of it)\n` +
        `today (${day}): $${(spend.spent / 1e6).toFixed(4)} spent, $${(spend.reserved / 1e6).toFixed(4)} held by calls out, ${String(spend.calls)} model calls\n` +
        (counts.length === 0 ? "" : `${counts.map((c) => `  ${c.name}: ${String(c.n)}`).join("\n")}\n`),
    );
    return;
  }
  if (command === "resident") {
    // RES1a (2026-12-17): the residents' switches (`residents.ts#residentCommand`). Safe beside the running server.
    const accounts = new Accounts({ path: `${read.dataRoot}/control/accounts.sqlite` });
    try {
      // RES1c: a chat link opens the site's page; the site's own origin when RESIDENT_ORIGINS names it, else its first.
      const origins = residentOrigins(env);
      const siteOrigin = origins.includes(DEMO_SITE_ORIGIN) ? DEMO_SITE_ORIGIN : (origins[0] ?? DEMO_SITE_ORIGIN);
      const out = residentCommand(accounts, rest, Date.now(), { workRoot: residentWorkRoot(read.dataRoot), siteOrigin });
      (out.ok ? process.stdout : process.stderr).write(`${out.ok ? "" : "[hosted] "}${out.text}\n`);
      if (!out.ok) process.exitCode = 1;
    } finally {
      accounts.close();
    }
    return;
  }
  if (command === "unsubscribe") {
    // EM2 (the review of #912): what the emails' stop link does, for an address that asked by reply. At once, no
    // restart; safe beside the running server (one small write). Kept through a delete (`Accounts#unsubscribe`).
    const email = normalizeEmail(rest[0]);
    if (email === null || rest.length !== 1) {
      process.stderr.write("[hosted] refused: unsubscribe takes one email address.\n");
      process.exitCode = 1;
      return;
    }
    const accounts = new Accounts({ path: `${read.dataRoot}/control/accounts.sqlite` });
    const added = accounts.unsubscribe(email);
    const held = accounts.personByIdentity("email", email) !== null;
    accounts.close();
    process.stdout.write(`unsubscribed: ${added ? "done" : "already"}; ${held ? "an account has this address" : "no account has this address now (kept for a sign-up later)"}\n`);
    return;
  }
  if (command === "quota") {
    // 2026-11-17: one store's own size limit (`stores.quota_bytes`), for a person whose memory is full and asked
    // for more. `quota <email> <MB>` sets it; `quota <email> default` clears it (100 MB, limits.ts). At once, no
    // restart (the server reads it at each write; a measured size is trusted a minute). Never touches the store.
    const email = normalizeEmail(rest[0]);
    const raw = rest[1] ?? "";
    const mbs = /^\d{1,6}$/.test(raw) ? Number(raw) : null;
    if (email === null || rest.length !== 2 || (raw !== "default" && (mbs === null || mbs < 1))) {
      process.stderr.write("[hosted] refused: quota takes an account's email and a size in MB (1 to 999999), or `default`.\n");
      process.exitCode = 1;
      return;
    }
    const accounts = new Accounts({ path: `${read.dataRoot}/control/accounts.sqlite` });
    const personId = accounts.personByIdentity("email", email);
    const storeId = personId === null ? null : (accounts.person(personId)?.storeId ?? null);
    if (storeId === null) {
      accounts.close();
      process.stderr.write("[hosted] refused: no live account has that email.\n");
      process.exitCode = 1;
      return;
    }
    accounts.setQuota(storeId, mbs === null ? null : mbs * 1024 * 1024);
    accounts.close();
    process.stdout.write(mbs === null ? "quota: the default (100 MB)\n" : `quota: ${String(mbs)} MB\n`);
    return;
  }
  if (command === "reviewer") {
    // DIR1 (2026-11-10): the directory reviewer's test account. `reviewer <email> [--days N] [--tz Zone]`
    // makes a NEW account at an address the operator controls (refused for one that has an account),
    // whose store fills with the sample at its first open (`sample.ts`), and prints its sign-in code
    // once: typed in "Password or invite code" under that email on /login?invite=1 (the box shows there, and on a connector's sign-in), it signs in with no email.
    // `reviewer revoke <email>` ends every code and web session of that account.
    if (rest[0] === "revoke") {
      const accounts = new Accounts({ path: `${read.dataRoot}/control/accounts.sqlite` });
      const { revoked: n, personId } = accounts.revokeReviewer(rest[1]);
      // PLG1: and every hooks key, so a plugin made with the account stops at its next wake.
      if (personId !== null) accounts.hooksKeys.revokeAll(personId);
      accounts.close();
      if (personId === null) {
        process.stderr.write("[hosted] refused: no reviewer account has that email (revoke never touches a member's account).\n");
        process.exitCode = 1;
        return;
      }
      // Its connections too: every grant ends, so a token made with the code is refused at its next call.
      const oidc = new OidcStore(join(read.dataRoot, "control", "oauth.sqlite"));
      oidc.revokeAccount(personId);
      oidc.close();
      process.stdout.write(`${String(n)} reviewer code${n === 1 ? "" : "s"} revoked; its web sessions and connected apps ended\n`);
      return;
    }
    const email = rest[0];
    const days = rest.includes("--days") ? Number(rest[rest.indexOf("--days") + 1]) : REVIEWER_DEFAULT_DAYS;
    const tz = rest.includes("--tz") ? rest[rest.indexOf("--tz") + 1] : undefined;
    if (email === undefined || email.startsWith("--")) {
      process.stderr.write("[hosted] refused: reviewer takes the account's email first (an address you control: delete emails go to it), then optionally --days N (1 to 365, default 90) and --tz <IANA zone>; or `reviewer revoke <email>`.\n");
      process.exitCode = 1;
      return;
    }
    const accounts = new Accounts({ path: `${read.dataRoot}/control/accounts.sqlite` });
    const made = accounts.createReviewer({ email, days, ...(tz === undefined ? {} : { timeZone: tz }) });
    accounts.close();
    if ("refusal" in made) {
      process.stderr.write(`[hosted] refused: ${made.refusal}.\n`);
      process.exitCode = 1;
      return;
    }
    process.stdout.write(`${made.code}\n`);
    process.stderr.write(`[hosted] reviewer account made for ${email}: sign in at /login?invite=1 with that email and this code (in "Password or invite code", then Continue). The code expires ${new Date(made.expiresAt).toISOString()}; its memory fills with the sample at the first connection.\n`);
    return;
  }
  if (command === "invite") {
    const uses = Number(rest[rest.indexOf("--uses") + 1] ?? "1");
    const note = rest.includes("--note") ? rest[rest.indexOf("--note") + 1] : undefined;
    // --expires <days> (G1 L4): whole days, 1 to 365; without it, 7. A bad value is refused
    // rather than read as the default, so a typo never makes a code live longer than meant.
    let expiresAt: number | undefined;
    if (rest.includes("--expires")) {
      const days = Number(rest[rest.indexOf("--expires") + 1]);
      if (!Number.isInteger(days) || days < 1 || days > 365) {
        process.stderr.write("[hosted] refused: --expires takes whole days, 1 to 365 (the default is 7).\n");
        process.exitCode = 1;
        return;
      }
      expiresAt = Date.now() + days * 24 * 60 * 60 * 1000;
    }
    const accounts = new Accounts({ path: `${read.dataRoot}/control/accounts.sqlite` });
    const { code, expiresAt: until } = accounts.createInvite({
      maxUses: rest.includes("--uses") && Number.isInteger(uses) && uses > 0 ? uses : 1,
      ...(note === undefined ? {} : { note }),
      ...(expiresAt === undefined ? {} : { expiresAt }),
    });
    accounts.close();
    process.stdout.write(`${code}\n`);
    process.stderr.write(`[hosted] the code expires ${new Date(until).toISOString()}\n`);
    return;
  }
  if (command !== "serve" && command !== "migrate-keys" && command !== "recover-keys" && command !== "restore") {
    process.stderr.write(`[hosted] commands: serve, invite, reviewer, spots, quota, signups, funnel, mail, litestream-ops, restore, start-over, import, sync-empty, migrate-keys, recover-keys, recovery-keygen, recovery-fingerprint, hold, demo, resident${command === "rewrap" ? " (rewrap is gone since WB1: the KEK is on the volume, and migrate-keys moves the keys from ${KEK_ENV} onto it)" : ""}\n`);
    process.exitCode = 1;
    return;
  }
  const backup = backupFromEnv(env, read.dataRoot);
  // BACKUPS=off ON A VOLUME THAT WAS BACKED UP (the #653 review, M2): a delete
  // then would leave its key object and replica in the bucket for good, and
  // nothing would know to remove them. Off is for a volume that never had them.
  if (backup === null && backupTraces(read.dataRoot)) {
    process.stderr.write(`[hosted] ${BACKUPS_OFF_REFUSAL}\n`);
    process.exitCode = 1;
    return;
  }
  if (backup !== null && "refusal" in backup) {
    process.stderr.write(`[hosted] ${backup.refusal}\n`);
    process.exitCode = 1;
    return;
  }
  if (command === "migrate-keys") {
    // WB1: the keys from HOSTED_KEKS onto the volume KEK, the bucket's key
    // objects sealed to the recovery key, the old ones deleted (keyops.ts).
    // Server stopped. Idempotent; --dry-run writes nothing.
    if (backup === null) {
      process.stderr.write("[hosted] refused: migrate-keys needs the keys and the bucket (not BACKUPS=off).\n");
      process.exitCode = 1;
      return;
    }
    // The control re-key runs a Litestream of its own, on the same binary and environment as the sidecar.
    const litestream = { run: restoreRunner(env), sidecar: (configPath: string) => new LitestreamSidecar({ binary: litestreamBinary(env), configPath, env: litestreamEnv(env, env["R2_ACCESS_KEY_ID"] ?? "", env["R2_SECRET_ACCESS_KEY"] ?? ""), onEvent: (name) => process.stderr.write(`[hosted] re-key ${name}\n`) }) };
    const fpAt = rest.indexOf("--recovery-fingerprint");
    const recoveryFingerprint = fpAt < 0 ? undefined : rest[fpAt + 1];
    const out = await migrateKeys(read.dataRoot, backup, { dryRun: rest.includes("--dry-run"), abortControlRekey: rest.includes("--abort-control-rekey"), litestream, ...(recoveryFingerprint === undefined ? {} : { recoveryFingerprint }) });
    process.stdout.write(`${out.text}\n`);
    if (out.left > 0) process.exitCode = 1;
    return;
  }
  if (command === "recover-keys") {
    // WB1: after a volume is lost, the bucket's sealed keys opened with the
    // private key (stdin or --key-file, never the environment), wrapped here.
    // Server stopped (`hold`, on Railway). Then RESTORE_ON_BOOT=1.
    if (backup === null) {
      process.stderr.write("[hosted] refused: recover-keys needs the bucket (not BACKUPS=off).\n");
      process.exitCode = 1;
      return;
    }
    const dryRun = rest.includes("--dry-run");
    const gate = await emptyBucketGate(read.dataRoot, backup, env["NEW_BUCKET"]);
    if (gate.refusal !== undefined) {
      process.stderr.write(`[hosted] ${gate.refusal}\n`);
      process.exitCode = 1;
      return;
    }
    // Control databases here without the control key aren't the bucket's: the
    // key is never adopted beside them (the #653 review, H1). --control-aside
    // moves them aside first, once per label, as CONTROL_ASIDE does at a start.
    const foreign = foreignControlRefusal(read.dataRoot, await controlVolume(read.dataRoot, backup));
    const label = rest.includes("--control-aside") ? rest[rest.indexOf("--control-aside") + 1] : undefined;
    if (foreign !== null && !dryRun) {
      if (label === undefined) {
        process.stderr.write(`[hosted] ${foreign}\n`);
        process.exitCode = 1;
        return;
      }
      const moved = controlAside(read.dataRoot, label, Date.now(), backup.serverDatabases ?? []);
      if ("refusal" in moved) {
        process.stderr.write(`[hosted] ${moved.refusal.replace("CONTROL_ASIDE", "--control-aside")}\n`);
        process.exitCode = 1;
        return;
      }
      process.stderr.write(`[hosted] ${moved.line.replace(/ Unset CONTROL_ASIDE now; it won't/, " It won't").replace(/^CONTROL_ASIDE=/, "--control-aside ")}\n`);
      const unnamed = await unnamedServerReplicas(backup, "were not moved aside with control/ (a server database here may not be the bucket's)");
      if (unnamed !== null) process.stderr.write(`[hosted] ${unnamed}\n`);
    }
    const text = await readSecret(rest, "recovery private key");
    const opener = recoveryOpenerFromText(text);
    if ("refusal" in opener) {
      process.stderr.write(`[hosted] refused: ${opener.refusal}\n`);
      process.exitCode = 1;
      return;
    }
    const out = await recoverKeys(read.dataRoot, backup, opener, { dryRun, adoptUnproven: rest.includes("--adopt-unproven") });
    process.stdout.write(`${out.text}\n`);
    if (out.failed > 0) process.exitCode = 1;
    return;
  }
  if (command === "restore") {
    if (backup === null) {
      process.stderr.write("[hosted] refused: restore needs the keys and the bucket (not BACKUPS=off).\n");
      process.exitCode = 1;
      return;
    }
    // R7's check stands in front of restore too (the #661 review): a forced
    // restore beside a wrong, empty bucket would put the control key there.
    const gate = await emptyBucketGate(read.dataRoot, backup, env["NEW_BUCKET"]);
    if (gate.refusal !== undefined) {
      process.stderr.write(`[hosted] ${gate.refusal}\n`);
      process.exitCode = 1;
      return;
    }
    if (gate.note !== undefined) process.stderr.write(`[hosted] ${gate.note}\n`);
    const out = await restoreCommand(read.dataRoot, backup, restoreRunner(env), rest, openEmbedder(withEmbedderDefault({})));
    process.stdout.write(`${out.text}\n`);
    if (out.failed > 0) process.exitCode = 1;
    return;
  }
  // CONTROL_ASIDE: control/ moved aside once per label, before anything opens
  // it. Never with BACKUPS=off: the aside copy would be the only one, and the
  // sweep deletes it a day later.
  const asideLabel = env["CONTROL_ASIDE"];
  if (asideLabel !== undefined && asideLabel !== "") {
    if (backup === null) {
      process.stderr.write("[hosted] refused: CONTROL_ASIDE needs the bucket (not BACKUPS=off): the copy it sets aside would be the only one.\n");
      process.exitCode = 1;
      return;
    }
    const moved = await controlAsideAtStart(read.dataRoot, asideLabel, backup);
    if ("refusal" in moved) {
      process.stderr.write(`[hosted] ${moved.refusal}\n`);
      process.exitCode = 1;
      return;
    }
    process.stderr.write(`[hosted] ${moved.line}\n`);
  }
  // AN EMPTY VOLUME BESIDE A BUCKET THAT HAS BACKUPS: starting would make new,
  // empty control databases and replicate them over the real ones. So either
  // restore them first (RESTORE_ON_BOOT=1) or refuse, saying how. And (R7) a
  // volume that lived beside a bucket with NO control key: refused unless
  // NEW_BUCKET names the bucket.
  const restoreOnBoot = env["RESTORE_ON_BOOT"] === "1";
  let firstBackup = false;
  if (backup !== null) {
    const prepared = await prepareVolume(read.dataRoot, backup, restoreOnBoot ? restoreRunner(env) : null, { newBucket: env["NEW_BUCKET"] });
    if (prepared.refusal !== undefined) {
      process.stderr.write(`[hosted] ${prepared.refusal}\n`);
      process.exitCode = 1;
      return;
    }
    if (prepared.restored !== undefined) process.stderr.write(`[hosted] restored the control databases: ${prepared.restored}\n`);
    if (prepared.note !== undefined) process.stderr.write(`[hosted] ${prepared.note}\n`);
    firstBackup = prepared.firstBackup === true;
  } else {
    // BACKUPS=off: no backup to replace, but the stores here would belong to nobody.
    const empty = await emptyAccountsRefusal(read.dataRoot, null);
    if (empty !== null) {
      process.stderr.write(`[hosted] ${empty}\n`);
      process.exitCode = 1;
      return;
    }
  }
  const mailer = mailerFrom(env);
  if (typeof mailer === "string") {
    process.stderr.write(`[hosted] ${mailer}\n`);
    process.exitCode = 1;
    return;
  }
  // One embedder for every store (the static table, ~30 MB).
  const embedder = openEmbedder(withEmbedderDefault({}));
  const cookieKeys = env["COOKIE_KEYS"]?.split(",").map((k) => k.trim()).filter((k) => k.length >= 32);
  if (cookieKeys === undefined || cookieKeys.length === 0) process.stderr.write("[hosted] COOKIE_KEYS is not set (or no key in it is 32+ characters): the form keys are random per process, so open sign-in and account forms expire on every restart, and no welcome or day-two email is sent (their stop links would too)\n");
  const allowedOrigins = mcpAllowedOrigins(env["MCP_ALLOWED_ORIGINS"]);
  // CN1, AL1: a bad value turns that one feature off with a warning, never stops the start (Mike's guards
  // loose-first: one replica and a refused boot is an outage).
  const ops = opsEnv(env);
  for (const w of ops.warnings) process.stderr.write(`[hosted] warning: ${w}\n`);
  const hooks = hooksEnv(env);
  for (const w of hooks.warnings) process.stderr.write(`[hosted] warning: ${w}\n`);
  // DIR1: the page after Allow's scope; an entry that can match no address is said at boot.
  const arrival = arrivalPageEnv(env["HOSTED_ARRIVAL_PAGE"]);
  for (const w of arrival.warnings) process.stderr.write(`[hosted] warning: ${w}\n`);
  // TRY-REVIEW: who may open /admin/demo; unset, nobody (a 404).
  const admin = adminEnv(env);
  for (const w of admin.warnings) process.stderr.write(`[hosted] warning: ${w}\n`);
  // DEMO D1: the /try/ demo; off (its doors say so) without its own key.
  const demo = demoEnv(env);
  for (const w of demo.warnings) process.stderr.write(`[hosted] warning: ${w}\n`);
  // RES1a: the residents; off without their own key. RES1b: the scheduler (RESIDENT_SCHEDULE); RES1c: the private chat doors.
  const residents = residentsEnv(env);
  process.stderr.write(`[hosted] residents: ${residents.keySet ? "key set" : "off (RESIDENT_ANTHROPIC_API_KEY is not set)"}; schedule ${residents.schedule ? "on" : "off"}; phones: ${residents.phones.length === 0 ? "none" : residents.phones.join(", ")}\n`);
  for (const w of residents.warnings) process.stderr.write(`[hosted] ${w}\n`);
  // RES1c: the private chat's origins (a localhost one only while a local site page is in use; remove it after).
  process.stderr.write(`[hosted] resident chat origins: ${(residents.options.chat?.origins ?? []).join(", ")}\n`);
  process.stderr.write(`[hosted] demo: ${!demo.keySet ? "off (DEMO_ANTHROPIC_API_KEY is not set)" : demo.options.off === true ? "off (HOSTED_DEMO=off)" : "key set; on unless demo off"}; origins ${(demo.options.origins ?? []).join(", ")}\n`);
  if ("refusal" in allowedOrigins) {
    process.stderr.write(`[hosted] ${allowedOrigins.refusal}\n`);
    process.exitCode = 1;
    return;
  }
  const app = createApp({
    dataRoot: read.dataRoot,
    publicOrigin: read.origin,
    mailer,
    trustProxy: read.trustProxy,
    embedder,
    ...(cookieKeys === undefined || cookieKeys.length === 0 ? {} : { cookieKeys }),
    ...(backup === null ? {} : { backup }),
    // DIR1: exact browser origins `/mcp` answers (MCP Inspector's web page while testing); unset: none.
    ...(allowedOrigins.length === 0 ? {} : { allowedOrigins }),
    onEvent: (name, store, detail) => process.stderr.write(eventLine(name, store, detail)),
    // Our own addresses, left out of the daily totals of sign-in links as `funnel` leaves them out (link-counts.ts).
    ourAddresses: patternsFrom(env).all,
    // EM1 (Mike, 2026-12-02): a new account's welcome and one day-two nudge if nothing connected; accounts made from now on only.
    // EM2: only with COOKIE_KEYS, whose keys seal the emails' "stop these emails" links (createApp refuses otherwise): without them the key is
    // random per process, and a link would stop working at the next restart (the line below says so).
    onboardingMail: cookieKeys !== undefined && cookieKeys.length > 0,
    // CN1, AL1 (2026-11-17): the counts endpoint's token and the operator's alerts, each off when unset.
    ...(ops.countsToken === undefined ? {} : { countsToken: ops.countsToken }),
    ...(ops.alerts === undefined ? {} : { alerts: ops.alerts }),
    ...(ops.openaiChallenge === undefined ? {} : { openaiChallenge: ops.openaiChallenge }),
    // ERR1: named in the error emails.
    version: serverVersion(env),
    // UP1: "Bring your local memory" on the account page, only when MOVE_IN=1 (Mike's word, after the security review and a drill).
    ...(env["MOVE_IN"] === "1" ? { moveIn: true } : {}),
    // DIR1 (2026-12-20): the page after Allow for a directory arrival (HOSTED_ARRIVAL_PAGE: `all` or email globs), and
    // the welcome for someone already connecting (HOSTED_WELCOME_CONNECTING=1). Each off unless set: the page waits
    // for a walk inside claude.ai, the welcome for Mike's words.
    ...arrival.options,
    ...(env["HOSTED_WELCOME_CONNECTING"] === "1" ? { welcomeConnecting: true } : {}),
    // S2 (2026-12-20): "same as" links on hosted, off unless set to 1.
    ...(env["HOSTED_SAME_LINKS"] === "1" ? { sameLinks: true } : {}),
    // PLG1 (2026-12-03): the hooks keys and the hooks door, for the Claude plugin. Off unless set to 1.
    // PLG1-Q1 (2026-12-04): the cloud plugin's download with a key inside, for everyone or an allowlist, with the door only.
    ...hooks.options,
    // SYNC (2027-01-01): off unless set to 1.
    ...(env["HOSTED_SYNC"] === "1" ? { sync: true } : {}),
    // TRY-REVIEW (2026-12-17): the demo's owner-only review page, for the accounts HOSTED_ADMIN_ACCOUNTS names.
    ...(admin.adminAccounts === undefined ? {} : { adminAccounts: admin.adminAccounts }),
    // DEMO D1 (2026-12-15): the /try/ demo's doors, /demo/*.
    demo: demo.options,
    // RES1a (2026-12-17): the residents' frame. RES1c: its private chat's doors answer RESIDENT_ORIGINS.
    residents: residents.options,
    // Uploads not landing in R2 while the sidecar runs (G3): every look while stale, and once when they land again.
    onUploads: (e) => process.stderr.write(uploadsLine(e)),
    // Every /mcp message, ids and codes only (CONTRACT §6), and every error that became a 500 or an
    // "internal error", by type and code location, never its message (11-02: claude.ai got a 500 nothing logged).
    onCall: (r) => process.stderr.write(callLine(r)),
    // PL2: each hooks-door wake request and each plugin zip made, one stdout line each (`hooksLine`).
    onHooks: writeHooksLine,
    onError: (where, store, err) => process.stderr.write(errorLine(where, store, err)),
    // First deploy only: the raw X-Forwarded-For of each /readyz request, to count the proxy's hops. Unset it after.
    ...(env["LOG_FORWARDED_FOR"] === "1" ? { logForwardedFor: (raw: string) => process.stderr.write(`[hosted] /readyz X-Forwarded-For: ${raw}\n`) } : {}),
  });
  const report = await app.start({ ...(restoreOnBoot && backup !== null ? { restore: restoreRunner(env) } : {}), ...(firstBackup ? { firstBackup: true } : {}) });
  if (report.restored > 0) process.stderr.write(`[hosted] RESTORE_ON_BOOT: ${String(report.restored)} store databases restored. Unset RESTORE_ON_BOOT now.\n`);
  if (report.restoreFailed > 0) process.stderr.write(`[hosted] RESTORE_ON_BOOT: ${String(report.restoreFailed)} store restores FAILED; those stores wait (the audit has them as store.restore.failed)\n`);
  if (report.minted > 0) process.stderr.write(`[hosted] ${String(report.minted)} stores that served with no key here or in the bucket were given one (backup.key.minted above)\n`);
  if (report.keyless > 0) process.stderr.write(`[hosted] ${String(report.keyless)} stores that lived have no key here or in the bucket: they are NOT backed up, and no new key was made (backup.keyless above says why, per store)\n`);
  if (report.tombstoned > 0) process.stderr.write(`[hosted] ${String(report.tombstoned)} accounts the bucket says were deleted came back with the control databases: their deletes were finished\n`);
  if (report.leftovers > 0) process.stderr.write(`[hosted] removed what ${String(report.leftovers)} deleted stores had left in the bucket\n`);
  if (report.asideSwept > 0) process.stderr.write(`[hosted] deleted ${String(report.asideSwept)} copies set aside more than a day ago (control.aside-*, *.pre-restore-*)\n`);
  if (report.needsRestore > 0) process.stderr.write(`[hosted] ${String(report.needsRestore)} stores have no files on this volume and wait for a restore (RESTORE_ON_BOOT=1)\n`);
  if (report.waitingEmpty > 0) process.stderr.write(`[hosted] ${String(report.waitingEmpty)} of those have nothing in the bucket to restore from: they wait forever (store.waiting-empty above, per store). Their account delete works; start-over gives one a new store (docs/hosted/RUNBOOK.md)\n`);
  if (report.clientsSwept > 0) process.stderr.write(`[hosted] dropped ${String(report.clientsSwept)} registered OAuth clients never used\n`);
  if (backup !== null) process.stderr.write(`[hosted] backups: keys on this volume (keys/volume.kek); key objects sealed to recovery key ${backup.sealer.fingerprint}\n`);
  if (report.legacyKeys > 0) process.stderr.write(`[hosted] ${String(report.legacyKeys)} keys are still under ${KEK_ENV}: stop the server and run migrate-keys (docs/hosted/RUNBOOK.md, Write-only backups)\n`);
  // The stop signals are ours BEFORE anyone can be told "serving" (the #768 CI flake): a SIGTERM that lands
  // between the line and its listener would end the process by default, leaving its heartbeat behind.
  const stopped = new Promise<void>((resolveStop) => {
    process.once("SIGINT", () => resolveStop());
    process.once("SIGTERM", () => resolveStop());
  });
  await new Promise<void>((r) => app.server.listen(read.port, "0.0.0.0", () => r()));
  // The running server's mark (keyops.ts#SERVING_MARK): migrate-keys and recover-keys refuse beside it.
  const aliveMark = join(read.dataRoot, SERVING_MARK);
  const beat = (): void => {
    try {
      writeFileSync(aliveMark, `${new Date().toISOString()}\n`, { mode: 0o600 });
    } catch {
      /* a mark, not a gate */
    }
  };
  beat();
  const alive = setInterval(beat, SERVING_EVERY_MS);
  alive.unref?.();
  process.stderr.write(`[hosted] serving ${read.origin} on port ${String(read.port)}${backup === null ? " (BACKUPS=off)" : ""}\n`);
  await stopped;
  clearInterval(alive);
  rmSync(aliveMark, { force: true });
  await new Promise<void>((r) => app.server.close(() => r()));
  await app.close();
}

/**
 * Every write to `s` from here on, as one promise that settles once they have all left
 * the process (a write's own callback). Under bun a `process.exit` right after a write to
 * a pipe can drop it — migrate-keys' report went missing that way now and then in CI
 * (11-07), and a write of a megabyte is cut every time — and neither an empty write's
 * callback nor 'drain' waits for it there; the callback of the write itself does.
 */
function trackWrites(s: NodeJS.WriteStream): () => Promise<void> {
  // A count, not a chain: `serve` writes a line per call for its whole life, and a
  // chained promise per write would grow without end (review of #784).
  let pending = 0;
  let waiting: Array<() => void> = [];
  const settle = (): void => {
    pending -= 1;
    if (pending > 0) return;
    const ready = waiting;
    waiting = [];
    for (const r of ready) r();
  };
  const write = s.write.bind(s) as (...args: unknown[]) => boolean;
  s.write = ((...args: unknown[]): boolean => {
    const cb = typeof args.at(-1) === "function" ? (args.pop() as (err?: Error | null) => void) : undefined;
    pending += 1;
    try {
      return write(...args, (err?: Error | null) => {
        settle();
        cb?.(err);
      });
    } catch (e) {
      // A write that throws (a bad chunk) never calls back: count it settled, and let the caller see the throw.
      settle();
      throw e;
    }
  }) as typeof s.write;
  return () => (pending === 0 ? Promise.resolve() : new Promise<void>((r) => waiting.push(r)));
}

/** `process.exit`, once stdout and stderr have flushed (or after 5 s: a reader gone away never holds the exit). */
function exitFlushed(code: number, flushed: Array<() => Promise<void>>): void {
  const late = setTimeout(() => process.exit(code), 5000);
  void Promise.all(flushed.map((f) => f())).then(() => {
    clearTimeout(late);
    process.exit(code);
  });
}

/** Said when the event loop ran empty with the command still waiting: it never finished. */
export const STALLED = "stopped before it finished: the event loop ran out of work while the command was still waiting on something. What it did may be partial; run it again.";

/**
 * The entry point: `run`, then exit once stdout and stderr have flushed. A
 * command can never exit 0 without having finished: if the event loop runs
 * empty while `run` is still pending (something it awaited held nothing open),
 * the process says so and exits 1, never 0 with half the work done and no
 * report (the WB1 empty-stdout flake). Stopped is final: the exit's own wait
 * for stderr can let the command's timers turn again, and a command revived
 * that way neither prints to stdout nor decides the exit code.
 */
export function runEntry(run: () => Promise<void>): void {
  const flushed = [trackWrites(process.stdout), trackWrites(process.stderr)];
  let settled = false;
  process.on("beforeExit", () => {
    if (settled) return;
    settled = true;
    process.stdout.write = ((): boolean => true) as typeof process.stdout.write;
    process.stderr.write(`[hosted] ${STALLED}\n`);
    exitFlushed(1, flushed);
  });
  void run().then(
    () => {
      if (settled) return;
      settled = true;
      exitFlushed(process.exitCode === 1 ? 1 : 0, flushed);
    },
    (err: unknown) => {
      if (settled) return;
      settled = true;
      process.stderr.write(`[hosted] did not start: ${err instanceof Error ? err.message : String(err)}\n`);
      exitFlushed(1, flushed);
    },
  );
}

if (isEntryPoint(process.argv[1], import.meta.url)) runEntry(main);
