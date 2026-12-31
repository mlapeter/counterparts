/**
 * OL2b: the hosted server's operations, through the real door.
 *
 *   - the restore drill: sign up, connect over OAuth, `remember` through
 *     `/mcp`, wipe the whole volume, restore from the bucket, and `recall` the
 *     words back through `/mcp` with the SAME token (the control databases
 *     came back too);
 *   - the bucket's key is never overwritten by a new one;
 *   - a store that lived and lost its files waits for a restore;
 *   - `/readyz` and `/livez`;
 *   - `/mcp`'s per-account limits;
 *   - the DCR sweep;
 *   - (R5) a store that served with no key anywhere gets one at start-up, only
 *     when nothing can be buried: through `main.ts serve` as a process, against
 *     the stand-in over https.
 *
 * Hermetic: a temp data root, an in-memory mailer, a local S3 stand-in on
 * 127.0.0.1 that ENFORCES SSE-C (an object put under a key is refused to a GET
 * without it), and a stand-in Litestream binary (`fixtures/litestream-standin.mjs`)
 * that proves our plumbing, not Litestream's replication. The real binary's
 * drill is `hosted/drill/drill.sh` (docs/hosted/RUNBOOK.md, "The drill").
 */
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import * as oauth from "oauth4webapi";

import { createApp, restoreControl } from "../src/app.js";
import { openDb } from "../../src/core/store/db.js";
import type { App, AppBackupOptions } from "../src/app.js";
import { Accounts } from "../src/accounts.js";
import { Backups, CONTROL_KEY_ID, KEYLESS_REASONS, LitestreamSidecar, WATCHED_REPLICA, keyObject, litestreamRunner, maxTxid, replicaPrefix, tenantDatabasePrefix, tombstoneObject } from "../src/backup.js";
import type { UploadsEvent } from "../src/backup.js";
import { memoryMailer, r2ObjectStore } from "../src/egress.js";
import { EnvKeyWrapper, KeyStore, VolumeKeyWrapper, litestreamKey } from "../src/keys.js";
import { recoverKeys } from "../src/keyops.js";
import { controlAside, controlAsideAtStart, eventLine, newBucketValue, overrideGuard, prepareVolume, restoreCommand, startOverCommand, storeTag, uploadsLine } from "../src/main.js";
import { RESTORED_MARKER, tenantDir } from "../src/tenants.js";
import { scriptArgs } from "../../src/adapters/runtime.js";
import { followRefresh, MAIN, RECOVERY, freePort, pressLink, rpc, s3StandIn as sharedS3StandIn, spawnServe as sharedSpawnServe, tempRoot, testRecovery, tool } from "./helpers.js";
import type { S3StandIn, Spawned, Stored } from "./helpers.js";

const CALLBACK = "https://claude.ai/api/mcp/auth_callback";
const insecure = { [oauth.allowInsecureRequests]: true } as const;
const STANDIN = fileURLToPath(new URL("./fixtures/litestream-standin.mjs", import.meta.url));

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("ops");
});
afterEach(async () => {
  for (const c of closers.splice(0).reverse()) {
    try {
      await c();
    } catch {
      /* closed */
    }
  }
  tmp.remove();
});

/** A served process, stopped after its test whatever happened in it: one left running keeps this file's process from ending. */
async function spawnServe(env: Record<string, string>): Promise<Spawned> {
  const run = await sharedSpawnServe(env);
  closers.push(() => run.stop());
  return run;
}

// ── a local S3 that enforces SSE-C (helpers.ts; https too, for a spawned serve) ──

async function s3StandIn(opts: { tls?: boolean } = {}): Promise<S3StandIn> {
  const s3 = await sharedS3StandIn(opts.tls === true ? { tls: { dir: tmp.root } } : {});
  closers.push(() => s3.close());
  return s3;
}

/**
 * The stand-in binary, as an executable the sidecar and the runner can spawn by
 * path. With `ca` (an https stand-in's certificate), it trusts that: the
 * sidecar's environment is PATH and the R2 credentials only, so the wrapper
 * names it.
 */
function standinBinary(ca: string | null = null, name = "litestream"): string {
  const bin = join(tmp.root, name);
  writeFileSync(bin, `#!/bin/sh\n${ca === null ? "" : `NODE_EXTRA_CA_CERTS="${ca}" `}exec "${process.execPath}" "${STANDIN}" "$@"\n`);
  chmodSync(bin, 0o755);
  return bin;
}

const CREDS = { LITESTREAM_ACCESS_KEY_ID: "test-generated-id", LITESTREAM_SECRET_ACCESS_KEY: randomBytes(20).toString("hex") };
const litestreamEnv = (): Record<string, string> => ({ PATH: process.env["PATH"] ?? "/usr/bin:/bin", ...CREDS });

// ── a browser and claude.ai's OAuth flow, compact (oauth.test.ts has the strict one) ──

class Browser {
  readonly jar = new Map<string, string>();
  readonly base: string;
  constructor(base: string) {
    this.base = base;
  }
  async go(target: string, init: RequestInit = {}): Promise<Response> {
    const url = new URL(target, this.base);
    const headers = new Headers(init.headers);
    if (this.jar.size > 0) headers.set("cookie", [...this.jar].map(([k, v]) => `${k}=${v}`).join("; "));
    const res = await fetch(url, { ...init, headers, redirect: "manual" });
    for (const raw of res.headers.getSetCookie()) {
      const parts = raw.split(";").map((p) => p.trim());
      const i = parts[0]!.indexOf("=");
      const k = parts[0]!.slice(0, i);
      const v = parts[0]!.slice(i + 1);
      if (v === "" || parts.some((p) => /^max-age=0$/i.test(p) || (/^expires=/i.test(p) && Date.parse(p.slice(8)) < Date.now()))) this.jar.delete(k);
      else this.jar.set(k, v);
    }
    return res;
  }
  async form(target: string, fields: Record<string, string>): Promise<Response> {
    return this.go(target, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(fields).toString() });
  }
}
/** The link in the first email after the `before` already sent. Waited for: a served process's mail is read from its log, which can arrive after its answer. */
async function mailedLink(mail: { readonly sent: readonly { text: string }[] }, before: number, ms = 15_000): Promise<string> {
  for (const until = Date.now() + ms; ; ) {
    const link = /https?:\/\/\S+/.exec(mail.sent[before]?.text ?? "")?.[0];
    if (link !== undefined) return link;
    if (Date.now() > until) throw new Error(`no email with a link within ${String(ms)} ms`);
    await new Promise((r) => setTimeout(r, 25));
  }
}
const csrfOf = (html: string): string => /name="csrf" value="([^"]+)"/.exec(html)?.[1] ?? "";

interface Rig {
  app: App;
  origin: string;
  mail: ReturnType<typeof memoryMailer>;
}

/** Sign up through Allow and the token exchange: what claude.ai does. Returns the bearer and the person's store. */
async function connect(r: Rig, email: string): Promise<{ access: string; storeId: string; personId: string; clientId: string }> {
  const issuer = new URL(r.origin);
  const as = await oauth.processDiscoveryResponse(issuer, await oauth.discoveryRequest(issuer, { algorithm: "oauth2", ...insecure }));
  const reg = await oauth.processDynamicClientRegistrationResponse(
    await oauth.dynamicClientRegistrationRequest(as, { redirect_uris: [CALLBACK], token_endpoint_auth_method: "none", client_name: "Claude", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] }, insecure),
  );
  const client: oauth.Client = { client_id: reg.client_id, token_endpoint_auth_method: "none" };
  const verifier = oauth.generateRandomCodeVerifier();
  const resource = `${r.origin}/mcp`;
  const authz = new URL(as.authorization_endpoint!);
  authz.search = new URLSearchParams({ client_id: client.client_id, redirect_uri: CALLBACK, response_type: "code", scope: "memory", resource, code_challenge: await oauth.calculatePKCECodeChallenge(verifier), code_challenge_method: "S256", state: "st" }).toString();
  const browser = new Browser(r.origin);
  let res = await browser.go(authz.toString());
  const allowPath = new URL(res.headers.get("location")!, r.origin).pathname;
  res = await browser.go(allowPath);
  if (res.status === 303) {
    const form = await (await browser.go(`/login?next=${encodeURIComponent(allowPath)}`)).text();
    const { code } = r.app.accounts.createInvite();
    const before = r.mail.sent.length;
    await browser.form("/login", { csrf: csrfOf(form), email, invite: code, tz: "America/Denver", next: allowPath });
    await pressLink(browser, await mailedLink(r.mail, before));
    res = await browser.go(allowPath);
  }
  res = await followRefresh(browser, await browser.form(allowPath, { csrf: csrfOf(await res.text()), decision: "allow" }));
  let loc = new URL(res.headers.get("location")!, r.origin);
  for (let i = 0; i < 5 && res.status === 303 && loc.origin !== "https://claude.ai"; i++) {
    res = await browser.go(loc.toString());
    loc = new URL(res.headers.get("location")!, r.origin);
  }
  const params = oauth.validateAuthResponse(as, client, loc, "st");
  const tokens = await oauth.processAuthorizationCodeResponse(as, client, await oauth.authorizationCodeGrantRequest(as, client, oauth.None(), params, CALLBACK, verifier, { additionalParameters: { resource }, ...insecure }));
  const personId = r.app.accounts.sessionPerson(browser.jar.get("cp_session") ?? null)!;
  return { access: tokens.access_token, storeId: r.app.accounts.person(personId)!.storeId!, personId, clientId: client.client_id };
}

const bearer = (t: string): Record<string, string> => ({ authorization: `Bearer ${t}` });

/**
 * Until the sidecar has put something under each prefix: a drill waits for its
 * backup to land before it wipes anything (and a child killed before it has
 * even loaded has no SIGTERM handler yet, real Litestream included).
 */
async function replicated(objects: Map<string, Stored>, prefixes: string[], ms = 10_000): Promise<void> {
  const until = Date.now() + ms;
  while (!prefixes.every((p) => [...objects.keys()].some((k) => k.startsWith(p)))) {
    if (Date.now() > until) throw new Error(`not replicated: ${prefixes.join(", ")}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

/**
 * Until an object under `prefix` holds `text` (the stand-in puts the database
 * and its -wal whole, unencrypted in the bytes; SSE-C is a header): the write
 * that made it has reached the bucket, not only some earlier one.
 */
async function replicatedText(objects: Map<string, Stored>, prefix: string, text: string, ms = 10_000): Promise<void> {
  const needle = Buffer.from(text, "utf8");
  const until = Date.now() + ms;
  while (![...objects.entries()].some(([k, v]) => k.startsWith(prefix) && v.body.includes(needle))) {
    if (Date.now() > until) throw new Error(`not replicated: "${text}" under ${prefix}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

async function rig(o: { dataRoot?: string; port?: number; backup?: AppBackupOptions; mcpLimits?: Parameters<typeof createApp>[0]["mcpLimits"]; onEvent?: Parameters<typeof createApp>[0]["onEvent"]; logForwardedFor?: (raw: string) => void; now?: () => number; start?: boolean; onUploads?: (e: UploadsEvent) => void } = {}): Promise<Rig & { port: number }> {
  const port = o.port ?? (await freePort());
  const origin = `http://127.0.0.1:${String(port)}`;
  const mail = memoryMailer();
  const app = createApp({
    dataRoot: o.dataRoot ?? join(tmp.root, "data"),
    publicOrigin: origin,
    mailer: mail,
    embedder: null,
    spawner: () => ({ pid: 1 }),
    ...(o.backup === undefined ? {} : { backup: o.backup }),
    ...(o.mcpLimits === undefined ? {} : { mcpLimits: o.mcpLimits }),
    ...(o.onEvent === undefined ? {} : { onEvent: o.onEvent }),
    ...(o.logForwardedFor === undefined ? {} : { logForwardedFor: o.logForwardedFor }),
    ...(o.now === undefined ? {} : { now: o.now }),
    ...(o.onUploads === undefined ? {} : { onUploads: o.onUploads }),
  });
  let closed = false;
  const close = async (): Promise<void> => {
    if (closed) return;
    closed = true;
    await new Promise<void>((r) => {
      app.server.close(() => r());
      app.server.closeAllConnections?.();
    });
    await app.close();
  };
  closers.push(close);
  if (o.start !== false) await app.start();
  await new Promise<void>((r) => app.server.listen(port, "127.0.0.1", () => r()));
  return { app, origin, mail, port, close } as Rig & { port: number; close: () => Promise<void> };
}

function backupOptions(s3: { base: string }, ring: Map<string, Buffer>, sidecar: LitestreamSidecar | null): AppBackupOptions {
  return {
    wrapper: new EnvKeyWrapper(ring, "v1"),
    sealer: RECOVERY.sealer,
    objects: r2ObjectStore({ endpoint: s3.base, bucket: "bkt", accessKeyId: CREDS.LITESTREAM_ACCESS_KEY_ID, secretAccessKey: CREDS.LITESTREAM_SECRET_ACCESS_KEY }),
    bucket: "bkt",
    endpoint: s3.base,
    sidecar,
  };
}

const sidecarFor = (dataRoot: string, binary: string): LitestreamSidecar => new LitestreamSidecar({ binary, configPath: join(dataRoot, "litestream.yml"), env: litestreamEnv(), killAfterMs: 10_000 });

// ── the drill ────────────────────────────────────────────────────────────────

describe("the restore drill, through the door", () => {
  test("write through /mcp, wipe the whole volume, restore from the bucket, read the words back through /mcp with the same token", async () => {
    const s3 = await s3StandIn();
    const bin = standinBinary();
    const run = litestreamRunner(bin, litestreamEnv());
    const ring = new Map([["v1", randomBytes(32)]]);
    const dataRoot = join(tmp.root, "volume");

    // 1. A live server with backups, a person, a memory.
    const a = (await rig({ dataRoot, backup: backupOptions(s3, ring, sidecarFor(dataRoot, bin)) })) as Rig & { port: number; close: () => Promise<void> };
    const who = await connect(a, "drill@example.com");
    const woke = await tool(`${a.origin}/mcp`, "wake", {}, bearer(who.access));
    const saved = await tool(`${a.origin}/mcp`, "remember", { session: String(woke["session"]), text: "The drill's words: the copper kettle lives on the third shelf." }, bearer(who.access));
    assert.notEqual(saved["stored"], false);
    const keyBefore = s3.objects.get(keyObject(who.storeId))!.body.toString("utf8");
    await replicated(s3.objects, [replicaPrefix(who.storeId), "control/accounts.sqlite/", "control/oauth.sqlite/"]);
    // 2. The server stops: the sidecar's last sync on SIGTERM lands every file.
    await a.close();
    const replica = [...s3.objects.entries()].filter(([k]) => k.startsWith(replicaPrefix(who.storeId)));
    assert.ok(replica.length > 0, "the store reached the bucket");
    assert.ok(replica.every(([, v]) => v.keyMd5 !== null), "every replica object is under an SSE-C key");
    assert.ok([...s3.objects.keys()].some((k) => k.startsWith("control/accounts.sqlite/")));
    // The SSE-C key is the store's own: the control databases' is another.
    const controlMd5 = [...s3.objects.entries()].find(([k]) => k.startsWith("control/accounts.sqlite/"))![1].keyMd5;
    assert.notEqual(replica[0]![1].keyMd5, controlMd5);

    // 3. The volume is lost: everything, keys.sqlite included.
    rmSync(dataRoot, { recursive: true, force: true });

    // 4. Without RESTORE_ON_BOOT, a start on the empty volume is refused (it would replicate empty databases over the real ones).
    const backupB = backupOptions(s3, ring, sidecarFor(dataRoot, bin));
    const refused = await prepareVolume(dataRoot, backupB, null);
    assert.match(String(refused.refusal), /RESTORE_ON_BOOT=1/);
    assert.equal(existsSync(join(dataRoot, "control", "accounts.sqlite")), false);

    // 4b. RESTORE_ON_BOOT without the private key (WB1): the bucket's keys are sealed, and the server
    // never holds what opens them. Refused before anything is restored; it leaves keys/keys.sqlite
    // behind, with no key in it, and nothing else; the bucket unchanged.
    const bucketBefore = [...s3.objects.keys()].sort();
    await assert.rejects(prepareVolume(dataRoot, backupB, run), /recover-keys/);
    assert.deepEqual(readdirSync(dataRoot), ["keys"]);
    assert.equal(existsSync(join(dataRoot, "control")), false);
    assert.deepEqual([...s3.objects.keys()].sort(), bucketBefore, "the bucket unchanged");
    // 4c. recover-keys with a private key that isn't the recovery key: refused, nothing written.
    await assert.rejects(recoverKeys(dataRoot, backupB, testRecovery().opener), /isn't the recovery key/);
    assert.equal(new KeyStore({ path: join(dataRoot, "keys", "keys.sqlite"), wrapper: backupB.wrapper }).storeIds().length, 0);

    // 5. recover-keys with the private key, then RESTORE_ON_BOOT: the leftover keys.sqlite is no obstacle.
    const recovered = await recoverKeys(dataRoot, backupB, RECOVERY.opener);
    assert.equal(recovered.failed, 0, recovered.text);
    assert.match(recovered.text, /2 keys brought back/);
    const prepared = await prepareVolume(dataRoot, backupB, run);
    assert.match(String(prepared.restored), /^2 restored/);
    const b = await rig({ dataRoot, port: a.port, backup: backupB, start: false });
    const report = await b.app.start({ restore: run });
    assert.equal(report.restored, 1);
    assert.equal(report.needsRestore, 0);
    // The bucket's key object is the one from before: brought back, never replaced.
    assert.equal(s3.objects.get(keyObject(who.storeId))!.body.toString("utf8"), keyBefore);
    assert.deepEqual(await b.app.keys!.dek(who.storeId), RECOVERY.opener.open(keyBefore, who.storeId));

    // 6. The same token (the OAuth database came back), the same words.
    const session = String((await tool(`${b.origin}/mcp`, "wake", {}, bearer(who.access)))["session"]);
    const again = await rpc(`${b.origin}/mcp`, "tools/call", { name: "recall", arguments: { session, question: "copper kettle shelf", mode: "facts" } }, bearer(who.access));
    assert.equal(again.status, 200);
    assert.match(JSON.stringify(again.body), /copper kettle lives on the third shelf/);
    assert.equal((await fetch(`${b.origin}/readyz`)).status, 200);
  });

  test("restore by hand: one store, refused over a file in place, refused while its key is only sealed in the bucket; nothing to restore without a key object", async () => {
    const s3 = await s3StandIn();
    const bin = standinBinary();
    const run = litestreamRunner(bin, litestreamEnv());
    const ring = new Map([["v1", randomBytes(32)]]);
    const dataRoot = join(tmp.root, "volume");
    const a = (await rig({ dataRoot, backup: backupOptions(s3, ring, sidecarFor(dataRoot, bin)) })) as Rig & { port: number; close: () => Promise<void> };
    const who = await connect(a, "byhand@example.com");
    const woke = await tool(`${a.origin}/mcp`, "wake", {}, bearer(who.access));
    await tool(`${a.origin}/mcp`, "remember", { session: String(woke["session"]), text: "By hand: the spare key is under the blue pot." }, bearer(who.access));
    // Not just any object under the prefix (wake had already put one; the hosted-bun flake): the remember's own bytes.
    await replicatedText(s3.objects, replicaPrefix(who.storeId), "the spare key is under the blue pot");
    await a.close();

    const keys = new KeyStore({ path: join(dataRoot, "keys", "keys.sqlite"), wrapper: new EnvKeyWrapper(ring, "v1") });
    closers.push(() => keys.close());
    const backups = new Backups({ dataRoot, keys, objects: backupOptions(s3, ring, null).objects, sealer: RECOVERY.sealer, bucket: "bkt", endpoint: s3.base, sidecar: null, liveStores: () => [who.storeId] });
    await assert.rejects(backups.restore(who.storeId, run), /already in place/);
    // The store's dir lost; its key lost too (keys.sqlite is not replicated).
    rmSync(tenantDir(join(dataRoot, "tenants"), who.storeId), { recursive: true, force: true });
    keys.delete(who.storeId);
    // Its key is in the bucket only sealed (WB1): the restore refuses, nothing written, until recover-keys.
    await assert.rejects(backups.restore(who.storeId, run), /recover-keys/);
    assert.equal(keys.wrapped(who.storeId), null);
    keys.close();
    const r = await recoverKeys(dataRoot, backupOptions(s3, ring, null), RECOVERY.opener);
    assert.match(r.text, /1 keys brought back.*\n1 already here/);
    const keys2 = new KeyStore({ path: join(dataRoot, "keys", "keys.sqlite"), wrapper: new EnvKeyWrapper(ring, "v1") });
    closers.push(() => keys2.close());
    const backups2 = new Backups({ dataRoot, keys: keys2, objects: backupOptions(s3, ring, null).objects, sealer: RECOVERY.sealer, bucket: "bkt", endpoint: s3.base, sidecar: null, liveStores: () => [who.storeId] });
    assert.deepEqual(await backups2.restore(who.storeId, run), { restored: 1, empty: 0, kept: 0 });
    // A store the bucket never heard of: refused, and no key is made for it.
    const unknown = "0".repeat(32);
    await assert.rejects(backups2.restore(unknown, run), /no key object/);
    assert.equal(keys2.wrapped(unknown), null);

    const b = await rig({ dataRoot, port: a.port, backup: backupOptions(s3, ring, null) });
    const session = String((await tool(`${b.origin}/mcp`, "wake", {}, bearer(who.access)))["session"]);
    const back = await rpc(`${b.origin}/mcp`, "tools/call", { name: "recall", arguments: { session, question: "spare key blue pot", mode: "facts" } }, bearer(who.access));
    assert.match(JSON.stringify(back.body), /spare key is under the blue pot/);
  });

  test("a host's own database (backup.tenantDatabases): streamed under the store's key inside its prefix, lost with the volume, back with RESTORE_ON_BOOT beside the store", async () => {
    const s3 = await s3StandIn();
    const bin = standinBinary();
    const run = litestreamRunner(bin, litestreamEnv());
    const ring = new Map([["v1", randomBytes(32)]]);
    const dataRoot = join(tmp.root, "volume");
    const journal = "app/app.sqlite";
    const withJournal = (sidecar: LitestreamSidecar | null): AppBackupOptions => ({ ...backupOptions(s3, ring, sidecar), tenantDatabases: [journal] });
    const a = (await rig({ dataRoot, backup: withJournal(sidecarFor(dataRoot, bin)) })) as Rig & { port: number; close: () => Promise<void> };
    const who = await connect(a, "journal-drill@example.com");
    const woke = await tool(`${a.origin}/mcp`, "wake", {}, bearer(who.access));
    await tool(`${a.origin}/mcp`, "remember", { session: String(woke["session"]), text: "The store's words: the ladder is in the shed." }, bearer(who.access));
    // The product makes its own database after sign-up, and tells hosted (`Backups.refresh`).
    const tenant = tenantDir(join(dataRoot, "tenants"), who.storeId);
    mkdirSync(join(tenant, "app"), { recursive: true });
    const db = openDb(join(tenant, journal), { wal: true });
    db.exec("CREATE TABLE entries (text TEXT NOT NULL)");
    db.run("INSERT INTO entries (text) VALUES (?)", "Journal entry: the plum tree flowered today.");
    db.close();
    assert.equal(await a.app.backups!.refresh(), true);
    await replicatedText(s3.objects, tenantDatabasePrefix(who.storeId, journal), "the plum tree flowered today");
    await replicatedText(s3.objects, replicaPrefix(who.storeId), "the ladder is in the shed");
    // Under the store's own SSE-C key: every object of the journal's replica, the same key as the store's.
    const md5 = createHash("md5").update(Buffer.from(litestreamKey(await a.app.keys!.dek(who.storeId)), "base64")).digest("base64");
    const journalObjects = [...s3.objects.entries()].filter(([k]) => k.startsWith(tenantDatabasePrefix(who.storeId, journal)));
    assert.ok(journalObjects.length > 0);
    for (const [, v] of journalObjects) assert.equal(v.keyMd5, md5);
    await a.close();

    // The tenant's whole folder lost; the volume's keys kept. RESTORE_ON_BOOT brings back both.
    rmSync(tenant, { recursive: true, force: true });
    const b = (await rig({ dataRoot, port: a.port, backup: withJournal(null), start: false })) as Rig & { port: number; close: () => Promise<void> };
    const report = await b.app.start({ restore: run });
    assert.equal(report.restored, 1, "one store (its two files)");
    assert.equal(report.needsRestore, 0);
    const back = openDb(join(tenant, journal), { wal: true });
    assert.deepEqual(back.all<{ text: string }>("SELECT text FROM entries").map((row) => row.text), ["Journal entry: the plum tree flowered today."]);
    back.close();
    // And listed again in the configuration the sidecar runs on.
    assert.match(readFileSync(join(dataRoot, "litestream.yml"), "utf8"), new RegExp(`tenants/${who.storeId}/host/app/app\\.sqlite`));
    const session = String((await tool(`${b.origin}/mcp`, "wake", {}, bearer(who.access)))["session"]);
    const recalled = await rpc(`${b.origin}/mcp`, "tools/call", { name: "recall", arguments: { session, question: "ladder shed", mode: "facts" } }, bearer(who.access));
    assert.match(JSON.stringify(recalled.body), /ladder is in the shed/);
  });

  test("restoreControl alone: the accounts and OAuth databases, under the control key recover-keys brought back from the bucket", async () => {
    const s3 = await s3StandIn();
    const bin = standinBinary();
    const ring = new Map([["v1", randomBytes(32)]]);
    const dataRoot = join(tmp.root, "volume");
    const a = (await rig({ dataRoot, backup: backupOptions(s3, ring, sidecarFor(dataRoot, bin)) })) as Rig & { port: number; close: () => Promise<void> };
    await connect(a, "control@example.com");
    await replicated(s3.objects, ["control/accounts.sqlite/", "control/oauth.sqlite/"]);
    await a.close();
    rmSync(dataRoot, { recursive: true, force: true });
    // A new volume, a new volume key: the control key comes back under it.
    const fresh = backupOptions(s3, new Map([["v1", randomBytes(32)]]), null);
    await assert.rejects(restoreControl(dataRoot, fresh, litestreamRunner(bin, litestreamEnv())), /recover-keys/);
    await recoverKeys(dataRoot, fresh, RECOVERY.opener);
    const r = await restoreControl(dataRoot, fresh, litestreamRunner(bin, litestreamEnv()));
    assert.deepEqual(r, { restored: 2, empty: 0, kept: 0, server: { restored: 0, empty: 0, kept: 0 } });
    assert.ok(existsSync(join(dataRoot, "control", "accounts.sqlite")) && existsSync(join(dataRoot, "control", "oauth.sqlite")));
  });
});

// ── the bucket's key is the store's key ──────────────────────────────────────

describe("keys on a new volume", () => {
  test("a start with keys.sqlite lost never mints a new key over a sealed one: the store waits (keyless, sealed); recover-keys brings every key back, the same keys", async () => {
    const { s3, bin, ring, dataRoot, port, who } = await livedStore();
    const before = new KeyStore({ path: join(dataRoot, "keys", "keys.sqlite"), wrapper: new EnvKeyWrapper(ring, "v1") });
    const storeDek = await before.dek(who.storeId);
    const controlDek = await before.dek(CONTROL_KEY_ID);
    before.close();
    const storeObject = s3.objects.get(keyObject(who.storeId))!.body.toString("utf8");
    const keyFile = readFileSync(join(tenantDir(join(dataRoot, "tenants"), who.storeId), "litestream.key"), "utf8");
    rmSync(join(dataRoot, "keys"), { recursive: true, force: true });
    rmSync(join(tenantDir(join(dataRoot, "tenants"), who.storeId), "litestream.key"));
    // Without the private key the server can't open the bucket's copies, and never makes new keys over them.
    const lost = createApp({ dataRoot, publicOrigin: "http://127.0.0.1", mailer: memoryMailer(), embedder: null, spawner: () => ({ pid: 1 }), backup: backupOptions(s3, ring, null) });
    closers.push(() => lost.close());
    await assert.rejects(lost.start(), /recover-keys/);
    await lost.close();
    assert.equal(s3.objects.get(keyObject(who.storeId))!.body.toString("utf8"), storeObject, "the bucket's key left alone");
    // A new volume key (keys/ was lost with it); control/ set aside (H1) and restored under the recovered key.
    const fresh = backupOptions(s3, new Map([["v1", randomBytes(32)]]), null);
    assert.ok("line" in controlAside(dataRoot, "t"));
    const r = await recoverKeys(dataRoot, fresh, RECOVERY.opener);
    assert.equal(r.failed, 0, r.text);
    assert.match(String((await prepareVolume(dataRoot, fresh, litestreamRunner(bin, litestreamEnv()))).restored), /^2 restored/);
    const b = await rig({ dataRoot, port, backup: fresh });
    assert.deepEqual(await b.app.keys!.dek(who.storeId), storeDek);
    assert.deepEqual(await b.app.keys!.dek(CONTROL_KEY_ID), controlDek);
    assert.equal(s3.objects.get(keyObject(who.storeId))!.body.toString("utf8"), storeObject);
    assert.equal(readFileSync(join(tenantDir(b.app.tenants.root, who.storeId), "litestream.key"), "utf8"), keyFile);
  });

  test("a bucket key object that is a DIFFERENT key from the one here is refused at start-up, and left alone", async () => {
    const s3 = await s3StandIn();
    const ring = new Map([["v1", randomBytes(32)]]);
    const dataRoot = join(tmp.root, "volume");
    const a = (await rig({ dataRoot, backup: backupOptions(s3, ring, null) })) as Rig & { port: number; close: () => Promise<void> };
    const who = await connect(a, "different@example.com");
    await a.close();
    // Someone's other key for this store id, sealed to the same recovery key.
    const other = RECOVERY.sealer.seal(randomBytes(32), who.storeId);
    s3.objects.set(keyObject(who.storeId), { body: Buffer.from(other), keyMd5: null });
    const b = createApp({ dataRoot, publicOrigin: "http://127.0.0.1", mailer: memoryMailer(), embedder: null, spawner: () => ({ pid: 1 }), backup: backupOptions(s3, ring, null) });
    closers.push(() => b.close());
    await assert.rejects(b.start(), /different key/);
    assert.equal(s3.objects.get(keyObject(who.storeId))!.body.toString("utf8"), other);
  });
});

// ── a store that lived and lost its files ────────────────────────────────────

describe("a store whose files are gone", () => {
  test("waits for a restore: 503 with Retry-After at /mcp, and no new empty store is made in its place", async () => {
    const events: string[] = [];
    const r = (await rig({ onEvent: (name) => events.push(name) })) as Rig & { port: number; close: () => Promise<void> };
    const who = await connect(r, "lost@example.com");
    const woke = await tool(`${r.origin}/mcp`, "wake", {}, bearer(who.access));
    await tool(`${r.origin}/mcp`, "remember", { session: String(woke["session"]), text: "Lost: the ferry leaves at seven." }, bearer(who.access));
    await r.app.tenants.close(who.storeId);
    const dir = tenantDir(r.app.tenants.root, who.storeId);
    rmSync(dir, { recursive: true, force: true });
    const res = await rpc(`${r.origin}/mcp`, "tools/call", { name: "recall", arguments: { question: "ferry" } }, bearer(who.access));
    assert.equal(res.status, 503);
    assert.equal(res.headers.get("retry-after"), "300");
    assert.equal(existsSync(dir), false);
    assert.deepEqual(events, ["store.needs-restore"]);
    // A new person's first call still makes their store.
    const fresh = await connect(r, "fresh@example.com");
    assert.equal((await rpc(`${r.origin}/mcp`, "tools/call", { name: "wake", arguments: {} }, bearer(fresh.access))).status, 200);
  });
});

// ── /readyz ──────────────────────────────────────────────────────────────────

describe("/readyz", () => {
  test("503 before start-up, 200 after; 503 while the sidecar is down; the body names checks, never a store id or a key", async () => {
    const s3 = await s3StandIn();
    const bin = standinBinary();
    const ring = new Map([["v1", randomBytes(32)]]);
    const dataRoot = join(tmp.root, "volume");
    const sidecar = sidecarFor(dataRoot, bin);
    const r = (await rig({ dataRoot, backup: backupOptions(s3, ring, sidecar), start: false })) as Rig & { port: number; close: () => Promise<void> };
    const before = await fetch(`${r.origin}/readyz`);
    assert.equal(before.status, 503);
    assert.equal(((await before.json()) as { checks: Record<string, string> }).checks["started"], "starting");
    await r.app.start();
    const who = await connect(r, "ready@example.com");
    const ok = await fetch(`${r.origin}/readyz`);
    const body = await ok.text();
    assert.equal(ok.status, 200, body);
    assert.deepEqual(JSON.parse(body), { ready: true, checks: { started: "ok", control: "ok", keys: "ok", backups: "ok" } });
    assert.doesNotMatch(body, new RegExp(who.storeId));
    for (const k of ring.values()) assert.ok(!body.includes(k.toString("base64")));
    assert.equal((await fetch(`${r.origin}/readyz`, { method: "HEAD" })).status, 200);
    await sidecar.stop();
    const down = await fetch(`${r.origin}/readyz`);
    assert.equal(down.status, 503);
    assert.equal(((await down.json()) as { checks: Record<string, string> }).checks["backups"], "down");
  });

  test("with backups off, ready once started: backups and keys say off; the first deploy's hop check logs the raw X-Forwarded-For", async () => {
    const seen: string[] = [];
    const r = await rig({ logForwardedFor: (raw) => seen.push(raw) });
    const res = await fetch(`${r.origin}/readyz`, { headers: { "x-forwarded-for": "203.0.113.7, 10.0.0.2" } });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ready: true, checks: { started: "ok", control: "ok", keys: "off", backups: "off" } });
    await fetch(`${r.origin}/readyz`);
    assert.deepEqual(seen, ["203.0.113.7, 10.0.0.2", "(none)"]);
  });

  // G3 (INTERFACE-GAPS §7): uploads LANDING, not only the sidecar running. The clock is the app's; each look is
  // driven by hand (`lookAtUploads`), the stand-in's uploads are real PUTs to the S3 stand-in, LTX-named.
  const MIN = 60 * 1000;
  /** Until the stand-in's uploads under the watched replica hold still (every write so far shipped, or refused). */
  async function settled(s3: S3StandIn): Promise<bigint> {
    const read = (): bigint => maxTxid([...s3.objects.keys()], WATCHED_REPLICA);
    let last = read();
    for (let still = 0; still < 6; ) {
      await new Promise((r) => setTimeout(r, 100));
      const now = read();
      still = now === last ? still + 1 : 0;
      last = now;
    }
    return last;
  }
  const backupsWord = async (origin: string): Promise<{ status: number; word: string | undefined }> => {
    const res = await fetch(`${origin}/readyz`);
    return { status: res.status, word: ((await res.json()) as { checks: Record<string, string> }).checks["backups"] };
  };

  test("uploads: a sidecar that runs while R2 refuses its PUTs reads stale (503) once no upload landed for 30 min, and ok again once they land; one log line shape", async () => {
    const s3 = await s3StandIn();
    let t = Date.now();
    const events: UploadsEvent[] = [];
    const dataRoot = join(tmp.root, "volume");
    const sidecar = sidecarFor(dataRoot, standinBinary());
    const r = await rig({ dataRoot, backup: backupOptions(s3, new Map([["v1", randomBytes(32)]]), sidecar), now: () => t, onUploads: (e) => events.push(e) });
    await settled(s3);
    t += 10 * MIN;
    await r.app.lookAtUploads(); // the start's heartbeat landed: a rise
    assert.deepEqual(await backupsWord(r.origin), { status: 200, word: "ok" });
    await settled(s3); // this look's heartbeat lands too
    // R2 refuses every PUT under control/ from here (a revoked token, a refused SSE-C key would read the same).
    s3.fault = ({ method, key }) => (method === "PUT" && key.startsWith("control/") ? 403 : null);
    t += 10 * MIN;
    await r.app.lookAtUploads(); // sees the last heartbeat that landed: the clock moves to here
    await settled(s3);
    t += 29 * MIN;
    await r.app.lookAtUploads();
    assert.deepEqual(events, [], "29 minutes without a rise is not stale yet");
    assert.deepEqual(await backupsWord(r.origin), { status: 200, word: "ok" });
    t += 2 * MIN;
    assert.deepEqual(await backupsWord(r.origin), { status: 503, word: "stale" }, "readyz reads the cached time, before any look");
    await r.app.lookAtUploads();
    assert.deepEqual(events, [{ state: "stale", minutes: 31, reason: "no-rise" }]);
    // The LIST failing too: still stale, said by its reason.
    s3.fault = ({ method, key, prefix }) => ((method === "PUT" && key.startsWith("control/")) || prefix === WATCHED_REPLICA ? 500 : null);
    t += 10 * MIN;
    await r.app.lookAtUploads();
    assert.deepEqual(events.at(-1), { state: "stale", minutes: 41, reason: "list-failed" });
    // R2 back: the stand-in ships what waited, the next look sees the rise, once.
    s3.fault = null;
    await settled(s3);
    t += 1 * MIN;
    await r.app.lookAtUploads();
    assert.deepEqual(events.at(-1), { state: "ok", minutes: 42 });
    assert.deepEqual(await backupsWord(r.origin), { status: 200, word: "ok" });
    await settled(s3);
    t += 10 * MIN;
    await r.app.lookAtUploads();
    assert.equal(events.length, 3, "no line while uploads land");
    // The log lines: codes and minutes, nothing else.
    assert.equal(uploadsLine(events[0]!), "[hosted] backup.uploads.stale minutes=31 reason=no-rise\n");
    assert.equal(uploadsLine(events[2]!), "[hosted] backup.uploads.ok after=42\n");
  });

  test("uploads: a fresh boot is never red before the first upload is due, even when nothing ever lands", async () => {
    const s3 = await s3StandIn();
    // From before the start: nothing under control/ ever lands (the key objects still do, so the start succeeds).
    s3.fault = ({ method, key }) => (method === "PUT" && key.startsWith("control/") ? 403 : null);
    let t = Date.now();
    const events: UploadsEvent[] = [];
    const dataRoot = join(tmp.root, "volume");
    const r = await rig({ dataRoot, backup: backupOptions(s3, new Map([["v1", randomBytes(32)]]), sidecarFor(dataRoot, standinBinary())), now: () => t, onUploads: (e) => events.push(e) });
    assert.deepEqual(await backupsWord(r.origin), { status: 200, word: "ok" });
    for (const step of [10, 10, 10]) {
      t += step * MIN;
      await r.app.lookAtUploads();
      assert.deepEqual(await backupsWord(r.origin), { status: 200, word: "ok" }, "inside the first 30 minutes");
    }
    assert.deepEqual(events, []);
    t += 1 * MIN;
    await r.app.lookAtUploads();
    assert.deepEqual(await backupsWord(r.origin), { status: 503, word: "stale" });
    assert.deepEqual(events, [{ state: "stale", minutes: 31, reason: "no-rise" }]);
  });
});

// ── /livez ───────────────────────────────────────────────────────────────────

describe("/livez, the healthcheck the platform restarts the server on", () => {
  const ask = async (origin: string, path: string): Promise<{ status: number; body: { live?: boolean; checks: Record<string, string> } }> => {
    const res = await fetch(`${origin}${path}`);
    return { status: res.status, body: (await res.json()) as { live?: boolean; checks: Record<string, string> } };
  };
  const LIVE = { live: true, checks: { started: "ok", control: "ok" } };
  /** A server with backups on. */
  async function backed(o: { now?: () => number; start?: boolean; onEvent?: NonNullable<Parameters<typeof createApp>[0]["onEvent"]> } = {}): Promise<{ r: Rig; s3: S3StandIn; sidecar: LitestreamSidecar; dataRoot: string }> {
    const s3 = await s3StandIn();
    const dataRoot = join(tmp.root, "volume");
    const sidecar = sidecarFor(dataRoot, standinBinary());
    return { r: await rig({ dataRoot, backup: backupOptions(s3, new Map([["v1", randomBytes(32)]]), sidecar), ...o }), s3, sidecar, dataRoot };
  }

  test("503 before start-up, 200 after; stale backups, then a stopped sidecar, leave it 200 while /readyz says 503", async () => {
    let t = Date.now();
    const { r, sidecar } = await backed({ now: () => t, start: false });
    assert.deepEqual(await ask(r.origin, "/livez"), { status: 503, body: { live: false, checks: { started: "starting", control: "ok" } } });
    await r.app.start();
    assert.deepEqual(await ask(r.origin, "/livez"), { status: 200, body: LIVE });
    assert.equal((await fetch(`${r.origin}/livez`, { method: "HEAD" })).status, 200);
    t += 31 * 60 * 1000;
    const stale = await ask(r.origin, "/readyz");
    assert.deepEqual([stale.status, stale.body.checks["backups"]], [503, "stale"]);
    assert.deepEqual(await ask(r.origin, "/livez"), { status: 200, body: LIVE });
    await sidecar.stop();
    const down = await ask(r.origin, "/readyz");
    assert.deepEqual([down.status, down.body.checks["backups"]], [503, "down"]);
    assert.deepEqual(await ask(r.origin, "/livez"), { status: 200, body: LIVE });
  });

  test("a control database that no longer answers: both are 503", async () => {
    const r = await rig();
    r.app.accounts.close();
    for (const path of ["/livez", "/readyz"]) {
      const res = await ask(r.origin, path);
      assert.deepEqual([path, res.status, res.body.checks["control"]], [path, 503, "down"]);
    }
  });

  for (const [file, check] of [["control/accounts.sqlite", "control"], ["control/oauth.sqlite", "control"], ["keys/keys.sqlite", "keys"]] as const) {
    for (const how of ["gone", "damaged"] as const) {
      test(`${file} ${how} under a running server: /readyz is 503${how === "gone" ? " and makes no file" : ""}, one log line with the check and the code; /livez stays 200`, async () => {
        const lines: string[] = [];
        const { r, dataRoot } = await backed({ onEvent: (name, store, detail) => void (name.startsWith("readyz.") && lines.push(eventLine(name, store, detail))) });
        assert.equal((await ask(r.origin, "/readyz")).status, 200);
        const path = join(dataRoot, file);
        if (how === "gone") renameSync(path, `${path}.moved`);
        else {
          // Everything folded in from the -wal first: a good copy of a page there would still be read.
          const db = openDb(path);
          db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
          db.close();
          writeFileSync(path, Buffer.alloc(statSync(path).size, 7));
        }
        const ready = await ask(r.origin, "/readyz");
        assert.deepEqual([ready.status, ready.body.checks[check]], [503, "down"]);
        if (how === "gone") assert.equal(existsSync(path), false);
        await ask(r.origin, "/readyz");
        assert.equal(lines.length, 1, "asked twice, said once");
        // The code's own form is the driver's: SQLite's name under bun, its number under Node.
        assert.match(lines[0]!, new RegExp(`^\\[hosted\\] error readyz\\.look\\.failed check=${check} code=(SQLITE_[A-Z_]+|\\d+)\\n$`));
        assert.deepEqual(await ask(r.origin, "/livez"), { status: 200, body: LIVE });
      });
    }
  }

  test("/readyz's own look at the files drops none of the server's locks and leaves nothing open", async () => {
    const { r, dataRoot } = await backed();
    const file = join(dataRoot, "control", "accounts.sqlite");
    // Taking a database out of WAL needs it to itself: refused for as long as the server's lock on it stands.
    const takeOver = `const p=${JSON.stringify(file)};const b=!!process.versions.bun;const D=b?require("bun:sqlite").Database:require("node:sqlite").DatabaseSync;const d=new D(p);d.exec("PRAGMA busy_timeout=0");try{d.exec("PRAGMA journal_mode=DELETE");console.log("TOOK IT")}catch(e){console.log(/locked|busy/i.test(e.message)?"refused":e.message)}d.close()`;
    const other = (): string => spawnSync(process.execPath, ["-e", takeOver], { encoding: "utf8" }).stdout.trim();
    assert.equal(other(), "refused");
    await r.app.lookAtUploads();
    await r.app.readiness();
    const open = readdirSync("/dev/fd").length;
    for (let i = 0; i < 300; i++) assert.equal((await r.app.readiness()).ready, true);
    assert.ok(readdirSync("/dev/fd").length <= open + 5, "descriptors don't pile up");
    assert.equal(other(), "refused");
  });

  test("slow but alive: 200 while another connection holds the write lock, and 200, late, after the process was busy", async () => {
    const { r, dataRoot } = await backed();
    // The start's own look writes a heartbeat: let it finish, or its wait for this lock (5 s, on this same thread) holds up the ROLLBACK.
    await r.app.lookAtUploads();
    const held = openDb(join(dataRoot, "control", "accounts.sqlite"));
    held.exec("BEGIN IMMEDIATE");
    try {
      assert.deepEqual(await ask(r.origin, "/livez"), { status: 200, body: LIVE });
      assert.equal((await ask(r.origin, "/readyz")).status, 200);
    } finally {
      held.exec("ROLLBACK");
      held.close();
    }
    const asked = ask(r.origin, "/livez");
    const until = Date.now() + 1500;
    while (Date.now() < until);
    assert.deepEqual(await asked, { status: 200, body: LIVE });
  });
});

// ── the runbook's copy block ("Down from outside") ──────────────────────────

describe("the runbook's block that copies the control and key files, run by sh as written", () => {
  const runbook = readFileSync(fileURLToPath(new URL("../../docs/hosted/RUNBOOK.md", import.meta.url)), "utf8");
  const block = /\*\*Copy the files\*\*[\s\S]*?```sh\n([\s\S]*?)```/.exec(runbook)?.[1] ?? "";
  const NAMES = ["control/accounts", "control/oauth", "keys/keys"];
  /** Three databases, each with rows in the file and more in the -wal, held open as the server holds them. `big` puts the megabytes in the file or in the -wal. */
  const volume = (big: "file" | "wal"): string => {
    const root = join(tmp.root, "data");
    for (const d of ["control", "keys"]) mkdirSync(join(root, d), { recursive: true });
    writeFileSync(join(root, "keys", "volume.kek"), "k");
    for (const name of NAMES) {
      const db = openDb(join(root, `${name}.sqlite`), { wal: true });
      closers.push(() => db.close());
      db.exec("PRAGMA wal_autocheckpoint = 0; CREATE TABLE t (a TEXT)");
      const rows = (n: number): void => {
        for (let i = 0; i < n; i++) db.run("INSERT INTO t (a) VALUES (?)", "x".repeat(4000));
      };
      rows(big === "file" ? 600 : 1);
      db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
      rows(big === "file" ? 1 : 600);
    }
    return root;
  };
  // `ulimit -f` stands in for a full disk: a copy past it fails half-way. No waits between tries.
  const paste = (root: string, before = ""): string => {
    const r = spawnSync("/bin/sh", ["-c", `sleep() { :; }; ${before}` + block.replaceAll("/data", root)], { encoding: "utf8", timeout: 50_000 });
    return r.stdout;
  };
  const copied = (out: string): string[] => out.split("\n").filter((l) => /^(copied|NOT SURE|MISSING|NOT COPIED|STOPPED)/.test(l));

  test("every file with its -wal: the copies hold every row; the key is said; the last line deletes the folder", () => {
    const root = volume("wal");
    const out = paste(root);
    assert.deepEqual(copied(out), ["copied keys/volume.kek", ...NAMES.map((n) => `copied ${n}`)]);
    const saved = /Within a day: rm -r (\S+)/.exec(out)![1]!;
    for (const name of NAMES) {
      const db = openDb(join(saved, `${name}.sqlite`));
      assert.equal(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM t")?.n, 601);
      db.close();
    }
  });

  for (const big of ["file", "wal"] as const) {
    test(`a copy cut short (the ${big === "file" ? "database" : "-wal"} past the size limit) is never called copied`, () => {
      assert.deepEqual(copied(paste(volume(big), "ulimit -f 1000; ")), ["copied keys/volume.kek", ...NAMES.map((n) => `NOT SURE ${n}`)]);
    });
  }

  test("a missing file and a missing volume.kek are said; too little room copies nothing", () => {
    const root = volume("file");
    rmSync(join(root, "keys", "volume.kek"));
    renameSync(join(root, "control", "oauth.sqlite"), join(root, "control", "gone"));
    const out = copied(paste(root));
    assert.match(out[0]!, /^NOT COPIED keys\/volume\.kek/);
    assert.deepEqual(out.slice(1), ["copied control/accounts", "MISSING control/oauth", "copied keys/keys"]);
    assert.equal(existsSync(join(root, readdirSync(root).find((n) => n.startsWith("saved-"))!, "control", "oauth.sqlite-wal")), true, "the -wal left behind is kept");
    const saves = (): number => readdirSync(root).filter((n) => n.startsWith("saved-")).length;
    const before = saves();
    assert.deepEqual(copied(paste(root, "df() { printf 'h\\nfs 9 9 1000 9%% /\\n'; }; ")), ["STOPPED: too little room on /data, nothing copied".replace("/data", root)]);
    assert.equal(saves(), before);
  });
});

// ── /mcp's limits ────────────────────────────────────────────────────────────

describe("/mcp's limits, per account", () => {
  test("calls a minute: the next tools/call is a tool refusal the model can relay; initialize and tools/list don't count; another account is unaffected", async () => {
    const events: string[] = [];
    const r = await rig({ mcpLimits: { perMinute: 3 }, onEvent: (name) => events.push(name) });
    const one = await connect(r, "busy@example.com");
    const two = await connect(r, "calm@example.com");
    const url = `${r.origin}/mcp`;
    for (let i = 0; i < 5; i++) assert.equal((await rpc(url, "tools/list", {}, bearer(one.access))).status, 200);
    for (let i = 0; i < 3; i++) assert.equal((await rpc(url, "tools/call", { name: "status", arguments: {} }, bearer(one.access))).body["error"], undefined);
    const refused = await rpc(url, "tools/call", { name: "status", arguments: {} }, bearer(one.access));
    assert.equal(refused.status, 200);
    const result = refused.body["result"] as { isError: boolean; structuredContent: Record<string, unknown>; content: { text: string }[] };
    assert.equal(result.isError, true);
    assert.equal(result.structuredContent["reason"], "rate-limited");
    assert.equal(result.structuredContent["retryAfterSeconds"], 60);
    assert.match(String(result.structuredContent["message"]), /Nothing was lost\. Try again in about a minute/);
    assert.match(result.content[0]!.text, /rate-limited/);
    assert.deepEqual(events.filter((e) => e !== "mcp.client"), ["limit.rate-limited"]);
    const other = await rpc(url, "tools/call", { name: "status", arguments: {} }, bearer(two.access));
    assert.notEqual((other.body["result"] as { isError?: boolean }).isError, true);
  });

  test("the size quota: over it, remember refuses as store-full; recall, status and reading the self page still work", async () => {
    const r = await rig({ mcpLimits: { quotaBytes: 1 } });
    const who = await connect(r, "full@example.com");
    const url = `${r.origin}/mcp`;
    const woke = await tool(url, "wake", {}, bearer(who.access));
    const session = String(woke["session"]);
    const full = await rpc(url, "tools/call", { name: "remember", arguments: { session, text: "This would not fit." } }, bearer(who.access));
    const result = full.body["result"] as { isError: boolean; structuredContent: Record<string, unknown> };
    assert.equal(result.isError, true);
    assert.equal(result.structuredContent["reason"], "store-full");
    assert.match(String(result.structuredContent["message"]), /recall still works/);
    for (const [name, args] of [["recall", { session, question: "anything" }], ["status", {}], ["self_page", {}]] as const) {
      const ok = await rpc(url, "tools/call", { name, arguments: args }, bearer(who.access));
      assert.notEqual((ok.body["result"] as { structuredContent?: { reason?: string } }).structuredContent?.reason, "store-full", name);
    }
    const write = await rpc(url, "tools/call", { name: "self_page", arguments: { body: "## Core\nA page." } }, bearer(who.access));
    assert.equal((write.body["result"] as { structuredContent: { reason: string } }).structuredContent.reason, "store-full");
  });

  test("in flight: a POST past the cap for one account is a 429 with Retry-After (8 by default; 1 here)", async () => {
    const events: string[] = [];
    const r = await rig({ mcpLimits: { inFlight: 1 }, onEvent: (name) => events.push(name) });
    const who = await connect(r, "flying@example.com");
    // One POST held open mid-body (a raw socket: the headers go now, the body never ends), then a second for the same account.
    const { connect: dial } = await import("node:net");
    const held = dial(r.port, "127.0.0.1");
    held.on("error", () => undefined);
    held.write(`POST /mcp HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\nAuthorization: Bearer ${who.access}\r\nContent-Length: 1000\r\n\r\n{`);
    await new Promise((res) => setTimeout(res, 300));
    const second = await rpc(`${r.origin}/mcp`, "tools/list", {}, bearer(who.access));
    assert.equal(second.status, 429);
    assert.equal(second.headers.get("retry-after"), "5");
    assert.deepEqual(events, ["limit.in-flight"]);
    // The held one finishes its body and is answered (an abort is the next describe's case).
    const answered = new Promise<string>((res) => held.once("data", (d: Buffer) => res(d.toString("utf8"))));
    held.write(`${" ".repeat(998)}}`);
    assert.match(await answered, /^HTTP\/1\.1 /);
    held.destroy();
    // And with nothing in flight, the account is served again.
    assert.equal((await rpc(`${r.origin}/mcp`, "tools/list", {}, bearer(who.access))).status, 200);
  });
});

// ── the DCR sweep ────────────────────────────────────────────────────────────

describe("the DCR client sweep", () => {
  test("a registered client nobody ever allowed goes after the window; one that was allowed stays, even after a disconnect", async () => {
    const r = await rig();
    const used = await connect(r, "sweep@example.com");
    const reg = await fetch(`${r.origin}/oauth/register`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ redirect_uris: [CALLBACK], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] }) });
    assert.equal(reg.status, 201);
    const unused = ((await reg.json()) as { client_id: string }).client_id;
    const store = r.app.oauth.store;
    const clients = (): string[] => store.db.all<{ key: string }>("SELECT key FROM oidc WHERE model = 'Client'").map((x) => x.key).sort();
    assert.deepEqual(clients(), [used.clientId, unused].sort());
    // Inside the window: nothing goes.
    assert.equal(store.sweepClients(), 0);
    // Disconnect the used one: it was allowed once, so it stays.
    for (const c of await r.app.oauth.connections.list(used.personId)) await r.app.oauth.connections.disconnect(used.personId, c.id);
    // Past the window (a negative age puts the cutoff in the future): the never-used one goes, with its registration token.
    assert.ok(store.db.all("SELECT key FROM oidc WHERE model = 'RegistrationAccessToken'").length >= 1);
    assert.equal(store.sweepClients(-60_000), 1);
    assert.deepEqual(clients(), [used.clientId]);
    assert.equal(store.db.all<{ payload: string }>("SELECT payload FROM oidc WHERE model = 'RegistrationAccessToken'").filter((x) => x.payload.includes(unused)).length, 0);
    // The swept client is unknown now.
    const gone = await fetch(`${r.origin}/oauth/authorize?client_id=${encodeURIComponent(unused)}&redirect_uri=${encodeURIComponent(CALLBACK)}&response_type=code&scope=memory&code_challenge=x&code_challenge_method=S256`, { redirect: "manual" });
    assert.notEqual(gone.status, 303);
  });
});

// ── the review's awkward states (#OL2b review) ───────────────────────────────

/** A person with a memory, replicated to the bucket, server stopped: the starting point of every awkward restore. */
/** A volume with one person who connected, woke and remembered, backed up, and the server stopped. `tls`: the bucket is served over https too, for a spawned serve. */
async function livedStore(o: { tls?: boolean } = {}): Promise<{ s3: S3StandIn; bin: string; ring: Map<string, Buffer>; dataRoot: string; port: number; who: Awaited<ReturnType<typeof connect>> }> {
  const s3 = await s3StandIn(o);
  const bin = standinBinary(s3.ca);
  const ring = new Map([["v1", randomBytes(32)]]);
  const dataRoot = join(tmp.root, "volume");
  const a = (await rig({ dataRoot, backup: backupOptions(s3, ring, sidecarFor(dataRoot, bin)) })) as Rig & { port: number; close: () => Promise<void> };
  const who = await connect(a, "awkward@example.com");
  const woke = await tool(`${a.origin}/mcp`, "wake", {}, bearer(who.access));
  await tool(`${a.origin}/mcp`, "remember", { session: String(woke["session"]), text: "Awkward: the gate code is the year the oak was planted." }, bearer(who.access));
  await replicated(s3.objects, [replicaPrefix(who.storeId), "control/accounts.sqlite/", "control/oauth.sqlite/"]);
  await a.close();
  return { s3, bin, ring, dataRoot, port: a.port, who };
}


describe("Litestream's own state (11-03: claude.ai's 500 after sign-in)", () => {
  test("a store whose old Litestream state sits in store/ opens again: the state moves beside it, its position kept", async () => {
    const { s3, ring, dataRoot, port, who } = await livedStore();
    const dir = tenantDir(join(dataRoot, "tenants"), who.storeId);
    // What Litestream 0.5.17 leaves by default, and what the old config let it leave.
    const old = join(dir, "store", ".counterparts.sqlite-litestream");
    rmSync(join(dir, "litestream-meta"), { recursive: true, force: true });
    mkdirSync(join(old, "ltx", "0"), { recursive: true });
    writeFileSync(join(old, "ltx", "0", "position"), "kept");
    const b = await rig({ dataRoot, port, backup: backupOptions(s3, ring, null) });
    const res = await rpc(`${b.origin}/mcp`, "tools/call", { name: "wake", arguments: {} }, bearer(who.access));
    assert.equal(res.status, 200);
    assert.equal(existsSync(old), false);
    assert.equal(readFileSync(join(dir, "litestream-meta", "ltx", "0", "position"), "utf8"), "kept");
  });

  test("with a new position already beside the store, the old one in store/ goes and the store opens", async () => {
    const { s3, ring, dataRoot, port, who } = await livedStore();
    const dir = tenantDir(join(dataRoot, "tenants"), who.storeId);
    const old = join(dir, "store", ".counterparts.sqlite-litestream");
    mkdirSync(old, { recursive: true });
    mkdirSync(join(dir, "litestream-meta"), { recursive: true });
    writeFileSync(join(dir, "litestream-meta", "new"), "new");
    const b = await rig({ dataRoot, port, backup: backupOptions(s3, ring, null) });
    assert.equal((await rpc(`${b.origin}/mcp`, "tools/call", { name: "wake", arguments: {} }, bearer(who.access))).status, 200);
    assert.equal(existsSync(old), false);
    assert.equal(readFileSync(join(dir, "litestream-meta", "new"), "utf8"), "new");
  });
});

describe("restore, when things go wrong", () => {
  test("a store dir left behind with NO database (a restore that failed or found nothing) still waits: 503, and no empty database is made", async () => {
    const { s3, ring, dataRoot, port, who } = await livedStore();
    const storeDir = join(tenantDir(join(dataRoot, "tenants"), who.storeId), "store");
    for (const f of ["counterparts.sqlite", "counterparts.sqlite-wal", "counterparts.sqlite-shm"]) rmSync(join(storeDir, f), { force: true });
    assert.ok(existsSync(storeDir));
    const b = await rig({ dataRoot, port, backup: backupOptions(s3, ring, null) });
    const res = await rpc(`${b.origin}/mcp`, "tools/call", { name: "wake", arguments: {} }, bearer(who.access));
    assert.equal(res.status, 503);
    assert.equal(existsSync(join(storeDir, "counterparts.sqlite")), false);
  });

  test("one store's restore failing at boot leaves it waiting and starts everyone else", async () => {
    const { s3, bin, ring, dataRoot, port, who } = await livedStore();
    rmSync(tenantDir(join(dataRoot, "tenants"), who.storeId), { recursive: true, force: true });
    const real = litestreamRunner(bin, litestreamEnv());
    const failing: typeof real = async (args) => (args.at(-1)!.includes(who.storeId) ? { code: 1, stderr: "standin: the bucket answered 500" } : real(args));
    const b = await rig({ dataRoot, port, backup: backupOptions(s3, ring, null), start: false });
    const report = await b.app.start({ restore: failing });
    assert.equal(report.restoreFailed, 1);
    assert.equal(report.needsRestore, 1);
    assert.equal((await fetch(`${b.origin}/readyz`)).status, 200);
    assert.equal((await rpc(`${b.origin}/mcp`, "tools/call", { name: "wake", arguments: {} }, bearer(who.access))).status, 503);
  });

  test("an empty volume where an invite made accounts.sqlite is refused (it isn't the bucket's); so is the invite itself", async () => {
    const { s3, bin, ring, dataRoot } = await livedStore();
    rmSync(dataRoot, { recursive: true, force: true });
    // What `invite` would leave: a new, empty accounts database, and no control key here.
    const { Accounts } = await import("../src/accounts.js");
    new Accounts({ path: join(dataRoot, "control", "accounts.sqlite") }).close();
    const backup = backupOptions(s3, ring, null);
    for (const run of [null, litestreamRunner(bin, litestreamEnv())]) {
      const p = await prepareVolume(dataRoot, backup, run);
      assert.match(String(p.refusal), /not the key that wrote the bucket's backups/);
    }
    // After moving control/ aside, and the keys back with the private key (WB1), RESTORE_ON_BOOT restores both.
    rmSync(join(dataRoot, "control"), { recursive: true, force: true });
    await recoverKeys(dataRoot, backup, RECOVERY.opener);
    assert.match(String((await prepareVolume(dataRoot, backup, litestreamRunner(bin, litestreamEnv()))).restored), /^2 restored/);
  });

  test("a control restore cut short after accounts: the missing oauth.sqlite is restored ALONE, never made empty; accounts.sqlite is kept", async () => {
    const { s3, bin, ring, dataRoot } = await livedStore();
    rmSync(join(dataRoot, "control", "oauth.sqlite"), { force: true });
    rmSync(join(dataRoot, "control", "oauth.sqlite-wal"), { force: true });
    const accountsBefore = readFileSync(join(dataRoot, "control", "accounts.sqlite"));
    const backup = backupOptions(s3, ring, null);
    assert.match(String((await prepareVolume(dataRoot, backup, null)).refusal), /1 of the control databases are missing/);
    assert.match(String((await prepareVolume(dataRoot, backup, litestreamRunner(bin, litestreamEnv()))).restored), /^1 restored, 1 already here/);
    assert.ok(existsSync(join(dataRoot, "control", "oauth.sqlite")));
    assert.deepEqual(readFileSync(join(dataRoot, "control", "accounts.sqlite")), accountsBefore);
  });

  test("--force moves the file in place aside (never deletes it), and drops Litestream's position for it", async () => {
    const { s3, bin, ring, dataRoot, who } = await livedStore();
    const storeDir = join(tenantDir(join(dataRoot, "tenants"), who.storeId), "store");
    const meta = join(storeDir, ".counterparts.sqlite-litestream");
    writeFileSync(join(storeDir, "marker-only"), "");
    rmSync(join(storeDir, "marker-only"));
    const { mkdirSync } = await import("node:fs");
    mkdirSync(meta, { recursive: true });
    const keys = new KeyStore({ path: join(dataRoot, "keys", "keys.sqlite"), wrapper: new EnvKeyWrapper(ring, "v1") });
    closers.push(() => keys.close());
    const backups = new Backups({ dataRoot, keys, objects: backupOptions(s3, ring, null).objects, sealer: RECOVERY.sealer, bucket: "bkt", endpoint: s3.base, sidecar: null, liveStores: () => [who.storeId] });
    const before = readFileSync(join(storeDir, "counterparts.sqlite"));
    assert.equal((await backups.restore(who.storeId, litestreamRunner(bin, litestreamEnv()), { force: true })).restored, 1);
    const { readdirSync } = await import("node:fs");
    const aside = readdirSync(storeDir).filter((n) => n.startsWith("counterparts.sqlite.pre-restore-"));
    assert.equal(aside.length, 1);
    assert.deepEqual(readFileSync(join(storeDir, aside[0]!)), before);
    assert.equal(existsSync(meta), false);
    assert.equal(existsSync(join(tenantDir(join(dataRoot, "tenants"), who.storeId), "litestream-meta")), false);
  });

  test("a store that lived, whose key is gone here AND in the bucket, is never given a new key; the start goes on", async () => {
    const { s3, bin, ring, dataRoot, port, who } = await livedStore();
    rmSync(join(dataRoot, "keys"), { recursive: true, force: true });
    s3.objects.delete(keyObject(who.storeId));
    // control's key back (WB1), after control/ is set aside (H1) and restored; the store's key is nowhere.
    assert.ok("line" in controlAside(dataRoot, "t"));
    await recoverKeys(dataRoot, backupOptions(s3, ring, null), RECOVERY.opener);
    assert.match(String((await prepareVolume(dataRoot, backupOptions(s3, ring, null), litestreamRunner(bin, litestreamEnv()))).restored), /^2 restored/);
    const b = await rig({ dataRoot, port, backup: backupOptions(s3, ring, null), start: false });
    const report = await b.app.start();
    assert.equal(report.keyless, 1);
    assert.equal(b.app.keys!.wrapped(who.storeId), null);
    assert.equal(s3.objects.has(keyObject(who.storeId)), false);
  });

  test("a store from before opened_at (the mark NULL) is marked at the next start, so the guard covers it", async () => {
    const r = (await rig()) as Rig & { port: number; close: () => Promise<void> };
    const who = await connect(r, "older@example.com");
    await tool(`${r.origin}/mcp`, "wake", {}, bearer(who.access));
    const dataRoot = join(tmp.root, "data");
    await r.close();
    const db = openDb(join(dataRoot, "control", "accounts.sqlite"), { wal: true });
    db.run("UPDATE stores SET opened_at = NULL");
    db.close();
    const b = await rig({ dataRoot, port: r.port });
    assert.equal(b.app.accounts.wasOpened(who.storeId), true);
  });
});

describe("limits, the review's cases", () => {
  test("initialize doesn't count against the calls; an aborted mid-body POST gives its in-flight slot back", async () => {
    const r = (await rig({ mcpLimits: { perMinute: 1, inFlight: 1 } })) as Rig & { port: number };
    const who = await connect(r, "abort@example.com");
    const url = `${r.origin}/mcp`;
    for (let i = 0; i < 3; i++) assert.equal((await rpc(url, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } }, bearer(who.access))).status, 200);
    const first = await rpc(url, "tools/call", { name: "status", arguments: {} }, bearer(who.access));
    assert.notEqual((first.body["result"] as { isError?: boolean }).isError, true);
    const { connect: dial } = await import("node:net");
    for (let i = 0; i < 3; i++) {
      const s = dial(r.port, "127.0.0.1");
      s.on("error", () => undefined);
      s.write(`POST /mcp HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\nAuthorization: Bearer ${who.access}\r\nContent-Length: 1000\r\n\r\n{`);
      await new Promise((res) => setTimeout(res, 100));
      s.destroy();
      await new Promise((res) => setTimeout(res, 100));
    }
    assert.equal((await rpc(url, "tools/list", {}, bearer(who.access))).status, 200);
  });
});

describe("the DCR sweep, on an older database", () => {
  test("a client with a live grant but no client_use row (a database from before the table) is kept", async () => {
    const r = await rig();
    const used = await connect(r, "olddb@example.com");
    const store = r.app.oauth.store;
    store.db.run("DELETE FROM client_use");
    assert.equal(store.sweepClients(-60_000), 0);
    assert.ok(store.db.get("SELECT 1 AS one FROM oidc WHERE model = 'Client' AND key = ?", used.clientId) !== undefined);
  });
});

// ── the #653 review (independent, high) ──────────────────────────────────────

describe("#653 review: restores and deletes", () => {
  test("H1: `restore control` on a lost volume where an invite made accounts.sqlite refuses, and adopts no key", async () => {
    const { s3, bin, ring, dataRoot } = await livedStore();
    rmSync(dataRoot, { recursive: true, force: true });
    const { Accounts } = await import("../src/accounts.js");
    const fake = new Accounts({ path: join(dataRoot, "control", "accounts.sqlite") });
    fake.createInvite();
    fake.close();
    const backup = backupOptions(s3, ring, null);
    const run = litestreamRunner(bin, litestreamEnv());
    await assert.rejects(restoreControl(dataRoot, backup, run, { missingOnly: true }), /not the key that wrote the bucket's backups/);
    // The CLI's own path (restore control, restore --all) goes through the same refusal.
    await assert.rejects(restoreCommand(dataRoot, backup, run, ["control"], null), /not the key that wrote/);
    await assert.rejects(restoreCommand(dataRoot, backup, run, ["--all"], null), /not the key that wrote/);
    assert.equal(existsSync(join(dataRoot, "control", "oauth.sqlite")), false);
    const keys = new KeyStore({ path: join(dataRoot, "keys", "keys.sqlite"), wrapper: new EnvKeyWrapper(ring, "v1") });
    closers.push(() => keys.close());
    assert.equal(keys.wrapped(CONTROL_KEY_ID), null, "no control key adopted beside a kept foreign file");
    // So the next serve still refuses.
    assert.match(String((await prepareVolume(dataRoot, backup, null)).refusal), /not the key that wrote/);
  });

  test("M1: an account deleted while the sidecar was down, then the volume lost: the restore's start finishes the delete (the tombstone), the email is gone", async () => {
    const { s3, bin, ring, dataRoot, port, who } = await livedStore();
    // The delete runs with no sidecar: the bucket's accounts.sqlite still says active.
    const down = await rig({ dataRoot, port, backup: backupOptions(s3, ring, null) });
    await down.app.deleteAccount(who.personId);
    assert.ok(s3.objects.has(tombstoneObject(who.storeId)));
    assert.equal(s3.objects.has(keyObject(who.storeId)), false);
    assert.doesNotMatch(String(s3.objects.get(tombstoneObject(who.storeId))!.body), /@/);
    await (down as unknown as { close: () => Promise<void> }).close();
    rmSync(dataRoot, { recursive: true, force: true });
    const run = litestreamRunner(bin, litestreamEnv());
    const backup = backupOptions(s3, ring, null);
    const recovered = await recoverKeys(dataRoot, backup, RECOVERY.opener);
    assert.match(recovered.text, /^1 keys brought back/m, "control's only: the deleted store's key object is gone");
    await prepareVolume(dataRoot, backup, run);
    const b = await rig({ dataRoot, port, backup, start: false });
    assert.equal(b.app.accounts.person(who.personId)!.state, "active", "the restored accounts database predates the delete");
    const report = await b.app.start({ restore: run });
    assert.equal(report.tombstoned, 1);
    const person = b.app.accounts.person(who.personId)!;
    assert.equal(person.state, "deleted");
    assert.equal(person.email, null);
    assert.equal(b.app.keys!.wrapped(who.storeId), null, "no key made for it");
    assert.equal((await rpc(`${b.origin}/mcp`, "tools/call", { name: "wake", arguments: {} }, bearer(who.access))).status, 401);
  });

  test("#659 review: the restore CLI restores a store locked by a pending delete but never opens it (the marker waits for a keep)", async () => {
    const { s3, bin, ring, dataRoot, who } = await livedStore();
    const { Accounts } = await import("../src/accounts.js");
    const accounts = new Accounts({ path: join(dataRoot, "control", "accounts.sqlite") });
    assert.notEqual(accounts.markPendingDelete(who.personId), null);
    accounts.close();
    rmSync(tenantDir(join(dataRoot, "tenants"), who.storeId), { recursive: true, force: true });
    const out = await restoreCommand(dataRoot, backupOptions(s3, ring, null), litestreamRunner(bin, litestreamEnv()), ["--all"], null);
    assert.match(out.text, /stores: 1 restored/);
    const dir = tenantDir(join(dataRoot, "tenants"), who.storeId);
    assert.ok(existsSync(join(dir, "store", "counterparts.sqlite")), "restored");
    assert.ok(existsSync(join(dir, RESTORED_MARKER)), "not opened: its cache rebuild waits for its first open after a keep");
    assert.equal(existsSync(join(dir, "store", "cache")), false);
  });

  test("M1: the restore CLI never restores a store the bucket has a tombstone for", async () => {
    const { s3, bin, ring, dataRoot, who } = await livedStore();
    s3.objects.set(tombstoneObject(who.storeId), { body: Buffer.from("2026-10-26T00:00:00.000Z\n"), keyMd5: null });
    rmSync(tenantDir(join(dataRoot, "tenants"), who.storeId), { recursive: true, force: true });
    const out = await restoreCommand(dataRoot, backupOptions(s3, ring, null), litestreamRunner(bin, litestreamEnv()), ["--all"], null);
    assert.match(out.text, /deleted \(the bucket has its tombstone\)/);
    assert.match(out.text, /stores: 0 restored/);
    assert.equal(existsSync(join(tenantDir(join(dataRoot, "tenants"), who.storeId), "store", "counterparts.sqlite")), false);
  });

  test("M2: a delete made with backups off leaves its key object and replica in the bucket; the next start with backups removes them", async () => {
    const { s3, ring, dataRoot, port, who } = await livedStore();
    const off = await rig({ dataRoot, port });
    await off.app.deleteAccount(who.personId);
    await (off as unknown as { close: () => Promise<void> }).close();
    assert.ok(s3.objects.has(keyObject(who.storeId)));
    assert.ok([...s3.objects.keys()].some((k) => k.startsWith(replicaPrefix(who.storeId))));
    const on = await rig({ dataRoot, port, backup: backupOptions(s3, ring, null), start: false });
    const report = await on.app.start();
    assert.equal(report.leftovers, 1);
    assert.equal(s3.objects.has(keyObject(who.storeId)), false);
    assert.equal([...s3.objects.keys()].some((k) => k.startsWith(replicaPrefix(who.storeId))), false);
    assert.ok(s3.objects.has(tombstoneObject(who.storeId)));
  });

  test("M4: the sidecar's configuration leaves out a store that lived and has no database, and keeps one never opened", async () => {
    const { s3, ring, dataRoot, port, who } = await livedStore();
    rmSync(tenantDir(join(dataRoot, "tenants"), who.storeId), { recursive: true, force: true });
    const b = await rig({ dataRoot, port, backup: backupOptions(s3, ring, null) });
    const fresh = await connect(b, "never-opened@example.com");
    const config = readFileSync(b.app.backups!.configPath, "utf8");
    assert.doesNotMatch(config, new RegExp(who.storeId));
    assert.match(config, new RegExp(fresh.storeId));
  });

  test("L1: the marker is written and the cache dropped BEFORE the file moves in: a move that fails leaves the marker", async () => {
    const { s3, bin, ring, dataRoot, who } = await livedStore();
    const storeDir = join(tenantDir(join(dataRoot, "tenants"), who.storeId), "store");
    for (const f of ["counterparts.sqlite", "counterparts.sqlite-wal", "counterparts.sqlite-shm"]) rmSync(join(storeDir, f), { force: true });
    rmSync(join(storeDir, "cache"), { recursive: true, force: true });
    const real = litestreamRunner(bin, litestreamEnv());
    const { chmodSync: chmod } = await import("node:fs");
    // Litestream writes its output, then the store dir turns read-only: the move into place fails.
    const thenStuck: typeof real = async (args) => {
      const r = await real(args);
      chmod(storeDir, 0o500);
      return r;
    };
    closers.push(() => chmod(storeDir, 0o700));
    const keys = new KeyStore({ path: join(dataRoot, "keys", "keys.sqlite"), wrapper: new EnvKeyWrapper(ring, "v1") });
    closers.push(() => keys.close());
    const backups = new Backups({ dataRoot, keys, objects: backupOptions(s3, ring, null).objects, sealer: RECOVERY.sealer, bucket: "bkt", endpoint: s3.base, sidecar: null, liveStores: () => [who.storeId] });
    await assert.rejects(backups.restore(who.storeId, thenStuck));
    assert.ok(existsSync(join(tenantDir(join(dataRoot, "tenants"), who.storeId), "restored.marker")));
  });

  test("L2: a pending delete finished at start-up does not start the sidecar before the restores run", async () => {
    const { s3, bin, ring, dataRoot, port, who } = await livedStore();
    // A second person, deleted part-way (state deleting), and the first person's store lost.
    const b0 = await rig({ dataRoot, port, backup: backupOptions(s3, ring, null) });
    const other = await connect(b0, "pending@example.com");
    b0.app.accounts.markDeleting(other.personId);
    await (b0 as unknown as { close: () => Promise<void> }).close();
    rmSync(tenantDir(join(dataRoot, "tenants"), who.storeId), { recursive: true, force: true });
    const order: string[] = [];
    const real = litestreamRunner(bin, litestreamEnv());
    const run: typeof real = async (args) => {
      order.push("restore");
      return real(args);
    };
    const b = await rig({ dataRoot, port, backup: { ...backupOptions(s3, ring, null), sidecar: { reload: () => void order.push("sidecar"), stop: async () => undefined } }, start: false });
    const report = await b.app.start({ restore: run });
    assert.equal(report.restored, 1);
    assert.deepEqual(order, ["restore", "sidecar"]);
    assert.equal(b.app.accounts.person(other.personId)!.state, "deleted");
  });

  test("L5: the restore CLI names a failing store by its tag, never its id", async () => {
    const { s3, ring, dataRoot, who } = await livedStore();
    rmSync(tenantDir(join(dataRoot, "tenants"), who.storeId), { recursive: true, force: true });
    // Litestream's own log lines come first on its stderr (`logging.stderr`), and name the path: they are left out.
    const logLine = `time=2026-11-02T10:00:00Z level=INFO msg="restoring snapshot" db=${join(dataRoot, "tenants", who.storeId, "store", "counterparts.sqlite")}`;
    const failing = async (): Promise<{ code: number; stderr: string }> => ({ code: 1, stderr: `${logLine}\nstandin: the bucket answered 500\n` });
    const out = await restoreCommand(dataRoot, backupOptions(s3, ring, null), failing, ["--all"], null);
    assert.equal(out.failed, 1);
    assert.doesNotMatch(out.text, new RegExp(who.storeId));
    assert.match(out.text, new RegExp(storeTag(who.storeId)));
    assert.match(out.text, /the bucket answered 500/);
    // Litestream's own `Error:` line names the path, and so the id: the message carries the tag in its place.
    const errLine = `Error: create temp database path: open ${join(tenantDir(join(dataRoot, "tenants"), who.storeId), "store", "counterparts.sqlite")}.restoring.tmp: permission denied`;
    const denied = async (): Promise<{ code: number; stderr: string }> => ({ code: 1, stderr: `${logLine}\n${errLine}\n` });
    const out2 = await restoreCommand(dataRoot, backupOptions(s3, ring, null), denied, ["--all"], null);
    assert.equal(out2.failed, 1);
    assert.doesNotMatch(out2.text, new RegExp(who.storeId));
    assert.match(out2.text, /create temp database path: open .*permission denied/);
    assert.match(out2.text, new RegExp(storeTag(who.storeId)));
  });

  test("L8: start-over frees a store that lived and never reached the bucket; refused while the bucket has a replica", async () => {
    const { s3, ring, dataRoot, port, who } = await livedStore();
    rmSync(tenantDir(join(dataRoot, "tenants"), who.storeId), { recursive: true, force: true });
    const backup = backupOptions(s3, ring, null);
    await assert.rejects(startOverCommand(dataRoot, backup, who.storeId), /restore it instead/);
    for (const k of [...s3.objects.keys()]) if (k.startsWith(replicaPrefix(who.storeId))) s3.objects.delete(k);
    assert.match(await startOverCommand(dataRoot, backup, who.storeId), /starts over/);
    const b = await rig({ dataRoot, port, backup });
    assert.equal((await rpc(`${b.origin}/mcp`, "tools/call", { name: "wake", arguments: {} }, bearer(who.access))).status, 200);
  });
});

describe("#653 review: limits", () => {
  test("L3: over the quota, self_page with `summary` is a write and refused; a plain read still works", async () => {
    const r = await rig({ mcpLimits: { quotaBytes: 1 } });
    const who = await connect(r, "summary@example.com");
    const url = `${r.origin}/mcp`;
    await tool(url, "wake", {}, bearer(who.access));
    const summary = await rpc(url, "tools/call", { name: "self_page", arguments: { summary: "A new summary." } }, bearer(who.access));
    assert.equal((summary.body["result"] as { structuredContent: { reason: string } }).structuredContent.reason, "store-full");
    const read = await rpc(url, "tools/call", { name: "self_page", arguments: { ifVersion: -1 } }, bearer(who.access));
    assert.notEqual((read.body["result"] as { structuredContent?: { reason?: string } }).structuredContent?.reason, "store-full");
  });
});

// ── the #653 re-review ───────────────────────────────────────────────────────

describe("#653 re-review", () => {
  test("N1: start-over on a RUNNING server: the new store gets its key and a place in the sidecar's configuration at its first call", async () => {
    const { s3, ring, dataRoot, port, who } = await livedStore();
    rmSync(tenantDir(join(dataRoot, "tenants"), who.storeId), { recursive: true, force: true });
    for (const k of [...s3.objects.keys()]) if (k.startsWith(replicaPrefix(who.storeId))) s3.objects.delete(k);
    let reloads = 0;
    const backup = { ...backupOptions(s3, ring, null), sidecar: { reload: () => void reloads++, stop: async () => undefined } };
    const b = await rig({ dataRoot, port, backup });
    assert.doesNotMatch(readFileSync(b.app.backups!.configPath, "utf8"), new RegExp(who.storeId));
    const before = reloads;
    // The operator, in the running container.
    assert.match(await startOverCommand(dataRoot, backupOptions(s3, ring, null), who.storeId), /starts over/);
    assert.equal((await rpc(`${b.origin}/mcp`, "tools/call", { name: "wake", arguments: {} }, bearer(who.access))).status, 200);
    const until = Date.now() + 5000;
    while (!readFileSync(b.app.backups!.configPath, "utf8").includes(who.storeId) && Date.now() < until) await new Promise((r) => setTimeout(r, 25));
    assert.match(readFileSync(b.app.backups!.configPath, "utf8"), new RegExp(who.storeId));
    assert.ok(reloads > before, "the sidecar was reloaded onto it");
    assert.ok(existsSync(join(tenantDir(b.app.tenants.root, who.storeId), "litestream.key")));
    assert.equal(b.app.accounts.wasOpened(who.storeId), true);
  });

  test("N3: start-over refuses a store the bucket has a tombstone for", async () => {
    const { s3, ring, dataRoot, who } = await livedStore();
    rmSync(tenantDir(join(dataRoot, "tenants"), who.storeId), { recursive: true, force: true });
    for (const k of [...s3.objects.keys()]) if (k.startsWith(replicaPrefix(who.storeId))) s3.objects.delete(k);
    s3.objects.set(tombstoneObject(who.storeId), { body: Buffer.from("2026-10-26T00:00:00.000Z\n"), keyMd5: null });
    await assert.rejects(startOverCommand(dataRoot, backupOptions(s3, ring, null), who.storeId), /tombstone/);
  });

  test("start-over refuses a store set to be deleted (the #659 re-check)", async () => {
    const { s3, ring, dataRoot, who } = await livedStore();
    rmSync(tenantDir(join(dataRoot, "tenants"), who.storeId), { recursive: true, force: true });
    for (const k of [...s3.objects.keys()]) if (k.startsWith(replicaPrefix(who.storeId))) s3.objects.delete(k);
    const accounts = new Accounts({ path: join(dataRoot, "control", "accounts.sqlite") });
    try {
      assert.notEqual(accounts.markPendingDelete(who.personId), null);
    } finally {
      accounts.close();
    }
    await assert.rejects(startOverCommand(dataRoot, backupOptions(s3, ring, null), who.storeId), /set to be deleted/);
  });

  test("N2: one deleted store whose leftovers can't be checked is audited and skipped; the start goes on", async () => {
    const { s3, ring, dataRoot, port, who } = await livedStore();
    const off = await rig({ dataRoot, port });
    await off.app.deleteAccount(who.personId);
    await (off as unknown as { close: () => Promise<void> }).close();
    const base = backupOptions(s3, ring, null);
    const stuck = { ...base.objects, list: async (prefix: string) => (prefix === replicaPrefix(who.storeId) ? Promise.reject(new Error("R2 500")) : base.objects.list(prefix)) };
    const b = await rig({ dataRoot, port, backup: { ...base, objects: stuck }, start: false });
    const report = await b.app.start();
    assert.equal(report.leftovers, 0);
    assert.ok(b.app.accounts.auditOf(who.personId).some((a) => a.action === "delete.leftovers.failed"));
    assert.equal((await fetch(`${b.origin}/readyz`)).status, 200);
  });

  test("N4: a delete that ran with backups on is not checked again at every start", async () => {
    const { s3, ring, dataRoot, port, who } = await livedStore();
    const on = await rig({ dataRoot, port, backup: backupOptions(s3, ring, null) });
    await on.app.deleteAccount(who.personId);
    await (on as unknown as { close: () => Promise<void> }).close();
    const base = backupOptions(s3, ring, null);
    const asked: string[] = [];
    const watched = { ...base.objects, get: async (k: string) => (asked.push(k), base.objects.get(k)), list: async (p: string) => (asked.push(p), base.objects.list(p)) };
    const b = await rig({ dataRoot, port, backup: { ...base, objects: watched }, start: false });
    await b.app.start();
    assert.equal(asked.filter((k) => k.includes(who.storeId)).length, 0, asked.join(", "));
  });

  test("N5: copies set aside (control.aside-*, *.pre-restore-*) are deleted at a start once they are a day old, kept before", async () => {
    const dataRoot = join(tmp.root, "data");
    const { mkdirSync } = await import("node:fs");
    mkdirSync(join(dataRoot, "control.aside-1"), { recursive: true });
    writeFileSync(join(dataRoot, "control.aside-1", "accounts.sqlite"), "an address lived here");
    mkdirSync(join(dataRoot, "control"), { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    writeFileSync(join(dataRoot, "control", `accounts.sqlite.pre-restore-${stamp}`), "x");
    const fresh = await rig({ dataRoot });
    assert.equal((await fresh.app.start()).asideSwept, 0);
    assert.ok(existsSync(join(dataRoot, "control.aside-1")));
    await (fresh as unknown as { close: () => Promise<void> }).close();
    const later = await rig({ dataRoot, now: () => Date.now() + 2 * 24 * 60 * 60 * 1000, start: false });
    assert.equal((await later.app.start()).asideSwept, 2);
    assert.equal(existsSync(join(dataRoot, "control.aside-1")), false);
    assert.equal(existsSync(join(dataRoot, "control", `accounts.sqlite.pre-restore-${stamp}`)), false);
  });
});

// ── R3: the #653 final check's two LOWs ──────────────────────────────────────

describe("R3: CONTROL_ASIDE is one-shot; backup.ensure.failed reaches the log", () => {
  test("CONTROL_ASIDE moves control/ once per label, on a refusing volume: a restart, the day-old sweep and a second incident move nothing; a new label re-arms it", async () => {
    const { s3, bin, ring, dataRoot, port, who } = await livedStore();
    // Only keys.sqlite lost: the start refuses (it can't tell this control/ from an invite's), naming the variables.
    rmSync(join(dataRoot, "keys"), { recursive: true, force: true });
    const backup = backupOptions(s3, ring, null);
    const run = litestreamRunner(bin, litestreamEnv());
    const refusal = String((await prepareVolume(dataRoot, backup, run)).refusal);
    assert.match(refusal, /not the key that wrote the bucket's backups/);
    assert.match(refusal, /recover-keys --control-aside <new label>/);
    const before = readFileSync(join(dataRoot, "control", "accounts.sqlite"));
    // recover-keys refuses beside control databases that aren't the bucket's (H1), before writing anything.
    await assert.rejects(recoverKeys(dataRoot, backup, RECOVERY.opener), /not the key that wrote/);

    // Deploy 1, CONTROL_ASIDE=1 (what recover-keys --control-aside 1 runs first), the keys, RESTORE_ON_BOOT=1.
    assert.match(((await controlAsideAtStart(dataRoot, "1", backup)) as { line: string }).line, /moved control\/ to control\.aside-1/);
    assert.deepEqual(readFileSync(join(dataRoot, "control.aside-1", "accounts.sqlite")), before);
    assert.match(readFileSync(overrideGuard(dataRoot, "1"), "utf8"), /^moved \d{4}-/);
    await recoverKeys(dataRoot, backup, RECOVERY.opener);
    assert.match(String((await prepareVolume(dataRoot, backup, run)).restored), /^2 restored/);
    const a = await rig({ dataRoot, port, backup, start: false });
    await a.app.start({ restore: run });
    // The same token works: the bucket's control databases are the ones in place.
    assert.equal((await rpc(`${a.origin}/mcp`, "tools/call", { name: "wake", arguments: {} }, bearer(who.access))).status, 200);
    await (a as unknown as { close: () => Promise<void> }).close();

    // A crash-restart of the same deploy: the restored control/ stays.
    assert.match(((await controlAsideAtStart(dataRoot, "1", backup)) as { line: string }).line, /used once already: nothing moved/);
    assert.ok(existsSync(join(dataRoot, "control", "accounts.sqlite")));

    // Two days on, the override forgotten: the start's sweep deletes the copy, never the guard.
    const later = await rig({ dataRoot, port, backup, now: () => Date.now() + 2 * 24 * 60 * 60 * 1000, start: false });
    assert.equal((await later.app.start()).asideSwept, 1);
    assert.equal(existsSync(join(dataRoot, "control.aside-1")), false);
    assert.ok(existsSync(overrideGuard(dataRoot, "1")));
    await (later as unknown as { close: () => Promise<void> }).close();
    const restored = readFileSync(join(dataRoot, "control", "accounts.sqlite"));

    // A second incident (keys.sqlite lost again) with CONTROL_ASIDE=1 still set: nothing moves, the start refuses.
    rmSync(join(dataRoot, "keys"), { recursive: true, force: true });
    assert.match(((await controlAsideAtStart(dataRoot, "1", backup)) as { line: string }).line, /used once already: nothing moved/);
    assert.deepEqual(readFileSync(join(dataRoot, "control", "accounts.sqlite")), restored);
    assert.equal(existsSync(join(dataRoot, "control.aside-1")), false);
    assert.match(String((await prepareVolume(dataRoot, backup, null)).refusal), /not the key that wrote/);

    // Re-armed on purpose, with a new label.
    assert.match(((await controlAsideAtStart(dataRoot, "2", backup)) as { line: string }).line, /moved control\/ to control\.aside-2/);
    assert.deepEqual(readFileSync(join(dataRoot, "control.aside-2", "accounts.sqlite")), restored);
  });

  test("CONTROL_ASIDE on a volume with good control/ and no keys/, beside a bucket with no control key (the #655 review): nothing moves, no guard, the start goes on", async () => {
    const dataRoot = join(tmp.root, "volume");
    // A server that ran without backups: real accounts, no keys/.
    const off = await rig({ dataRoot });
    const who = await connect(off, "only-copy@example.com");
    await (off as unknown as { close: () => Promise<void> }).close();
    assert.equal(existsSync(join(dataRoot, "keys")), false);
    const before = readFileSync(join(dataRoot, "control", "accounts.sqlite"));
    const s3 = await s3StandIn();
    const ring = new Map([["v1", randomBytes(32)]]);
    const backup = backupOptions(s3, ring, null);
    const out = (await controlAsideAtStart(dataRoot, "1", backup)) as { line: string };
    assert.match(out.line, /isn't refusing for the control key .*: nothing moved/);
    assert.deepEqual(readFileSync(join(dataRoot, "control", "accounts.sqlite")), before);
    assert.equal(existsSync(join(dataRoot, "control.aside-1")), false);
    assert.equal(existsSync(overrideGuard(dataRoot, "1")), false);
    // What serve does next (R7): a volume that ran with BACKUPS=off beside a bucket with no control key is refused unless NEW_BUCKET names it; then it starts on the real control databases.
    assert.match(String((await prepareVolume(dataRoot, backup, null)).refusal), /has never been backed up: it ran with BACKUPS=off/);
    assert.match(String((await prepareVolume(dataRoot, backup, null, { newBucket: "bkt" })).refusal), /doesn't count/, "the bucket's name alone isn't the value (the #661 review)");
    const vouched = await prepareVolume(dataRoot, backup, null, { newBucket: newBucketValue(backup) });
    assert.equal(vouched.refusal, undefined);
    assert.equal(vouched.firstBackup, true);
    assert.match(String(vouched.note), /^NEW_BUCKET=127\.0\.0\.1:\d+\/bkt: this volume ran without backups \(BACKUPS=off\)/);
    assert.deepEqual(readFileSync(join(dataRoot, "control", "accounts.sqlite")), before);
    const b = await rig({ dataRoot, port: off.port, backup });
    assert.equal((await rpc(`${b.origin}/mcp`, "tools/call", { name: "wake", arguments: {} }, bearer(who.access))).status, 200);
  });

  test("CONTROL_ASIDE with a fresh label on a healthy volume moves nothing and writes no guard", async () => {
    const { s3, ring, dataRoot } = await livedStore();
    const before = readFileSync(join(dataRoot, "control", "accounts.sqlite"));
    const out = (await controlAsideAtStart(dataRoot, "5", backupOptions(s3, ring, null))) as { line: string };
    assert.match(out.line, /nothing moved/);
    assert.deepEqual(readFileSync(join(dataRoot, "control", "accounts.sqlite")), before);
    assert.equal(existsSync(join(dataRoot, "control.aside-5")), false);
    assert.equal(existsSync(overrideGuard(dataRoot, "5")), false);
  });

  test("CONTROL_ASIDE's move: a bad label is refused; an aside dir already there is never moved into; a claim whose move didn't finish says so", () => {
    const dataRoot = join(tmp.root, "data");
    mkdirSync(join(dataRoot, "control"), { recursive: true });
    writeFileSync(join(dataRoot, "control", "accounts.sqlite"), "now");
    assert.match((controlAside(dataRoot, "../x") as { refusal: string }).refusal, /CONTROL_ASIDE must be a label/);
    mkdirSync(join(dataRoot, "control.aside-7"), { recursive: true });
    assert.match((controlAside(dataRoot, "7") as { line: string }).line, /already here, so nothing moved/);
    assert.equal(readFileSync(join(dataRoot, "control", "accounts.sqlite"), "utf8"), "now");
    assert.deepEqual(readdirSync(join(dataRoot, "control.aside-7")), []);
    // A crash after the claim, before the rename.
    mkdirSync(join(dataRoot, "overrides"), { recursive: true });
    writeFileSync(overrideGuard(dataRoot, "8"), "claimed 2026-10-27T00:00:00.000Z\n");
    assert.match((controlAside(dataRoot, "8") as { line: string }).line, /claimed but the move didn't finish: nothing moved\. Set a new label/);
    assert.equal(readFileSync(join(dataRoot, "control", "accounts.sqlite"), "utf8"), "now");
  });

  test("backup.ensure.failed: a started-over store whose backup set-up fails is audited AND logged, by tag, never by id or address", async () => {
    const { s3, ring, dataRoot, port, who } = await livedStore();
    rmSync(tenantDir(join(dataRoot, "tenants"), who.storeId), { recursive: true, force: true });
    for (const k of [...s3.objects.keys()]) if (k.startsWith(replicaPrefix(who.storeId))) s3.objects.delete(k);
    let failing = false;
    const backup = {
      ...backupOptions(s3, ring, null),
      sidecar: {
        reload: () => {
          if (failing) throw new Error("sidecar: spawn EACCES at /data/litestream.yml for awkward@example.com");
        },
        stop: async () => undefined,
      },
    };
    const events: [string, string][] = [];
    const b = await rig({ dataRoot, port, backup, onEvent: (name, store) => void events.push([name, store]) });
    failing = true;
    assert.match(await startOverCommand(dataRoot, backupOptions(s3, ring, null), who.storeId), /starts over/);
    assert.equal((await rpc(`${b.origin}/mcp`, "tools/call", { name: "wake", arguments: {} }, bearer(who.access))).status, 200);
    const until = Date.now() + 5000;
    while (!events.some(([n]) => n === "backup.ensure.failed") && Date.now() < until) await new Promise((r) => setTimeout(r, 25));
    const failed = events.filter(([n]) => n === "backup.ensure.failed");
    assert.deepEqual(failed, [["backup.ensure.failed", storeTag(who.storeId)]]);
    assert.ok(b.app.accounts.auditOf(who.personId).some((x) => x.action === "backup.ensure.failed"));
    // The line serve writes for it.
    const line = eventLine(...failed[0]!);
    assert.match(line, new RegExp(`^\\[hosted\\] backup\\.ensure\\.failed storeTag=${storeTag(who.storeId)}: this store is NOT backed up yet`));
    assert.doesNotMatch(line, new RegExp(who.storeId));
    assert.doesNotMatch(line, /@|EACCES|litestream\.yml for/);
  });
});

// ── R5: a store that served with no key anywhere gets one at start-up, safely ──
//
// Through `main.ts serve` as its own process (bun or Node, whichever runs the
// tests), against the S3 stand-in over https (R2_ENDPOINT must be https; the
// child trusts the stand-in's certificate by NODE_EXTRA_CA_CERTS, the Litestream
// stand-in through its wrapper). The volume is built in this process first.

/** NEW_BUCKET's value for an https stand-in (R7: R2_ENDPOINT's host and the bucket). */
const newBucketOf = (s3: S3StandIn): string => `${new URL(s3.tlsBase!).host}/bkt`;

/** `main.ts serve`'s environment against an https stand-in, exactly (R5, R7). */
const serveEnv = (o: { s3: S3StandIn; ring: Map<string, Buffer>; dataRoot: string; port: number; bin: string }, extra: Record<string, string> = {}): Record<string, string> => ({
  PATH: process.env["PATH"] ?? "/usr/bin:/bin",
  HOME: tmp.root,
  COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1",
  HOSTED_DATA_ROOT: o.dataRoot,
  PUBLIC_ORIGIN: `http://127.0.0.1:${String(o.port)}`,
  PORT: String(o.port),
  MAIL: "log",
  HOSTED_KEKS: `v1:${o.ring.get("v1")!.toString("base64")}`,
  HOSTED_RECOVERY_PUBKEY: RECOVERY.publicText,
  R2_ENDPOINT: o.s3.tlsBase!,
  R2_BUCKET: "bkt",
  R2_ACCESS_KEY_ID: CREDS.LITESTREAM_ACCESS_KEY_ID,
  R2_SECRET_ACCESS_KEY: CREDS.LITESTREAM_SECRET_ACCESS_KEY,
  NODE_EXTRA_CA_CERTS: o.s3.ca!,
  LITESTREAM_BIN: o.bin,
  ...extra,
});

/** The volume's keys as `serve` holds them (WB1): the volume KEK, and the HOSTED_KEKS ring serveEnv still passes for the keys made in this process. */
const keysAt = (dataRoot: string, ring: Map<string, Buffer>): KeyStore => {
  const keys = new KeyStore({ path: join(dataRoot, "keys", "keys.sqlite"), wrapper: new VolumeKeyWrapper(join(dataRoot, "keys"), new EnvKeyWrapper(ring, "v1")) });
  closers.push(() => keys.close());
  return keys;
};

/** A `main.ts` command as its own process, with `input` on its stdin (recover-keys reads the private key there). */
// Asynchronous: the S3 stand-in answers from this process's event loop.
const cli = (env: Record<string, string>, args: string[], input = ""): Promise<{ status: number | null; stdout: string; stderr: string }> =>
  new Promise((done) => {
    const child = spawn(process.execPath, [...scriptArgs(MAIN), ...args], { env, stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout!.on("data", (d: Buffer) => (stdout += d.toString("utf8")));
    child.stderr!.on("data", (d: Buffer) => (stderr += d.toString("utf8")));
    const t = setTimeout(() => child.kill("SIGKILL"), 60_000);
    child.once("close", (status) => {
      clearTimeout(t);
      done({ status, stdout, stderr });
    });
    child.stdin!.end(input);
  });

describe("R5: a store that served with no key anywhere gets one at start-up, only when nothing can be buried", () => {
  const dropReplica = (s3: S3StandIn, id: string): void => {
    for (const k of [...s3.objects.keys()]) if (k.startsWith(replicaPrefix(id))) s3.objects.delete(k);
  };
  /** The line `serve` writes for a store left keyless, by tag, with its reason. */
  const keylessLine = (id: string, reason: string): RegExp => new RegExp(`\\[hosted\\] backup\\.keyless storeTag=${storeTag(id)} reason=${reason}: this store is NOT backed up, and no key was made`);

  /**
   * THE KEYLESS STATE, built directly: a store that lived, whose database is
   * here, with no key in keys.sqlite, no key object and no replica in the bucket
   * (what the first test below reaches through start-over and a failed first
   * open). The key file of the key that is gone stays beside it.
   */
  async function keylessStore(): Promise<Awaited<ReturnType<typeof livedStore>>> {
    const lived = await livedStore({ tls: true });
    const keys = new KeyStore({ path: join(lived.dataRoot, "keys", "keys.sqlite"), wrapper: new EnvKeyWrapper(lived.ring, "v1") });
    keys.delete(lived.who.storeId);
    keys.close();
    lived.s3.objects.delete(keyObject(lived.who.storeId));
    dropReplica(lived.s3, lived.who.storeId);
    return lived;
  }

  test("the state reached for real (start-over, then a first open whose backup set-up throws) is healed at the next serve: minted once, the key file rewritten, replicating under it, and the next start mints nothing", async () => {
    const { s3, bin, ring, dataRoot, port, who } = await livedStore({ tls: true });
    const id = who.storeId;
    // The volume died within seconds of the sign-up: nothing of the store reached the bucket, and the new volume holds no key of it.
    const keys0 = new KeyStore({ path: join(dataRoot, "keys", "keys.sqlite"), wrapper: new EnvKeyWrapper(ring, "v1") });
    keys0.delete(id);
    keys0.close();
    s3.objects.delete(keyObject(id));
    dropReplica(s3, id);
    rmSync(tenantDir(join(dataRoot, "tenants"), id), { recursive: true, force: true });
    // A running server (a start-over before a start would be given its key by that start's ensureAll, as a new store).
    const events: [string, string][] = [];
    const b = (await rig({ dataRoot, port, backup: backupOptions(s3, ring, null), onEvent: (name, store) => void events.push([name, store]) })) as Rig & { port: number; close: () => Promise<void> };
    assert.match(await startOverCommand(dataRoot, backupOptions(s3, ring, null), id), /starts over/);
    // Its first open, while the bucket fails its key-object GET.
    s3.fault = ({ method, key }) => (method === "GET" && key === keyObject(id) ? 500 : null);
    assert.equal((await rpc(`${b.origin}/mcp`, "tools/call", { name: "wake", arguments: {} }, bearer(who.access))).status, 200);
    const until = Date.now() + 5000;
    while (!events.some(([n]) => n === "backup.ensure.failed") && Date.now() < until) await new Promise((r) => setTimeout(r, 25));
    // At that server's start it was a store waiting for a restore (no database, no key: never minted), with nothing in the bucket to restore (said); then the failed set-up.
    assert.deepEqual(events, [
      [`backup.keyless.no-database`, storeTag(id)],
      ["store.waiting-empty", storeTag(id)],
      ["backup.ensure.failed", storeTag(id)],
    ]);
    s3.fault = null;
    await b.close();
    const storeDir = tenantDir(join(dataRoot, "tenants"), id);
    assert.ok(existsSync(join(storeDir, "store", "counterparts.sqlite")), "it served: its database is here");
    assert.equal(keysAt(dataRoot, ring).wrapped(id), null);
    assert.equal(s3.objects.has(keyObject(id)), false);
    // A key file of a key that is gone, beside it: the mint must not keep it.
    writeFileSync(join(storeDir, "litestream.key"), `${randomBytes(32).toString("base64")}\n`, { mode: 0o600 });

    // The next start heals it.
    const env = serveEnv({ s3, ring, dataRoot, port, bin });
    const first = await spawnServe(env);
    assert.ok(first.up, first.stderr());
    assert.match(first.stderr(), new RegExp(`\\[hosted\\] backup\\.key\\.minted storeTag=${storeTag(id)}: this store served with no backup key`));
    assert.match(first.stderr(), /1 stores that served with no key here or in the bucket were given one/);
    assert.doesNotMatch(first.stderr(), /backup\.keyless|stores that lived have no key/);
    assert.doesNotMatch(first.stderr(), new RegExp(id));
    await replicated(s3.objects, [keyObject(id), replicaPrefix(id)]);
    // It still serves its person, through the spawned process's door.
    assert.equal((await rpc(`http://127.0.0.1:${String(port)}/mcp`, "tools/call", { name: "wake", arguments: {} }, bearer(who.access))).status, 200);
    await first.stop();

    const keys = keysAt(dataRoot, ring);
    const wrapped = keys.wrapped(id);
    assert.notEqual(wrapped, null);
    assert.deepEqual(RECOVERY.opener.open(s3.objects.get(keyObject(id))!.body.toString("utf8"), id), await keys.dek(id), "the bucket's key object is the new key");
    const sealedOnce = s3.objects.get(keyObject(id))!.body.toString("utf8");
    const dek = await keys.dek(id);
    const sse = litestreamKey(dek);
    dek.fill(0);
    assert.equal(readFileSync(join(storeDir, "litestream.key"), "utf8").trim(), sse, "the key file is the new key's, not the one left behind");
    const md5 = createHash("md5").update(Buffer.from(sse, "base64")).digest("base64");
    const replica = [...s3.objects.entries()].filter(([k]) => k.startsWith(replicaPrefix(id)));
    assert.ok(replica.length > 0 && replica.every(([, v]) => v.keyMd5 === md5), "replicated under the new key's SSE-C key");
    const accounts = new Accounts({ path: join(dataRoot, "control", "accounts.sqlite") });
    closers.push(() => accounts.close());
    assert.ok(accounts.auditOf(who.personId).some((x) => x.action === "backup.key.minted"));

    // Minted ONCE: the next start finds the key and makes none.
    const second = await spawnServe(env);
    assert.ok(second.up, second.stderr());
    const out = await second.stop();
    assert.doesNotMatch(out, /backup\.key\.minted|backup\.keyless|stores that served with no key/);
    assert.equal(keys.wrapped(id), wrapped);
    assert.equal(s3.objects.get(keyObject(id))!.body.toString("utf8"), sealedOnce);
  });

  test("(a, b) a key the bucket still has is never replaced by a new one: without the private key the store waits (sealed); recover-keys, through the CLI, brings it back", async () => {
    const lived = await livedStore({ tls: true });
    const id = lived.who.storeId;
    const bucketKey = lived.s3.objects.get(keyObject(id))!.body.toString("utf8");
    const keys0 = new KeyStore({ path: join(lived.dataRoot, "keys", "keys.sqlite"), wrapper: new EnvKeyWrapper(lived.ring, "v1") });
    const dekBefore = await keys0.dek(id);
    keys0.delete(id);
    keys0.close();
    const run = await spawnServe(serveEnv(lived));
    assert.ok(run.up, run.stderr());
    const out = await run.stop();
    assert.doesNotMatch(out, /backup\.key\.minted/);
    assert.match(out, keylessLine(id, "sealed"));
    assert.equal(keysAt(lived.dataRoot, lived.ring).wrapped(id), null);
    assert.equal(lived.s3.objects.get(keyObject(id))!.body.toString("utf8"), bucketKey);
    // The private key on stdin, never in the environment; the line names counts and the fingerprint, never a key.
    const env = serveEnv(lived);
    const wrong = await cli(env, ["recover-keys"], `${testRecovery().privateText}\n`);
    assert.equal(wrong.status, 1, wrong.stderr + wrong.stdout);
    assert.match(wrong.stderr, /isn't the recovery key/);
    const dry = await cli(env, ["recover-keys", "--dry-run"], `${RECOVERY.privateText}\n`);
    assert.equal(dry.status, 0, dry.stderr);
    assert.match(dry.stdout, /nothing written but the proof[\s\S]*1 keys would be brought back/);
    assert.equal(keysAt(lived.dataRoot, lived.ring).wrapped(id), null, "a dry run writes nothing");
    const done = await cli(env, ["recover-keys"], `${RECOVERY.privateText}\n`);
    assert.equal(done.status, 0, done.stderr);
    assert.match(done.stdout, /1 keys brought back[\s\S]*1 already here/, done.stderr);
    assert.doesNotMatch(done.stdout + done.stderr, new RegExp(`${id}|${RECOVERY.privateText.split(":")[1]!.slice(0, 16).replace(/[+/]/g, ".")}`));
    assert.deepEqual(await keysAt(lived.dataRoot, lived.ring).dek(id), dekBefore);
    const again = await spawnServe(env);
    assert.ok(again.up, again.stderr());
    assert.doesNotMatch(await again.stop(), /backup\.key\.minted|backup\.keyless/);
    assert.equal(lived.s3.objects.get(keyObject(id))!.body.toString("utf8"), bucketKey);
  });

  test("(b) the bucket's GET of its key object throws: serve doesn't start, and nothing is minted", async () => {
    const lived = await keylessStore();
    const id = lived.who.storeId;
    lived.s3.fault = ({ method, key }) => (method === "GET" && key === keyObject(id) ? 500 : null);
    const run = await spawnServe(serveEnv(lived));
    assert.equal(run.up, false);
    assert.match(await run.stop(), /\[hosted\] did not start: object store GET answered 500/);
    assert.equal(keysAt(lived.dataRoot, lived.ring).wrapped(id), null);
    assert.equal(lived.s3.objects.has(keyObject(id)), false);
  });

  test("(c) the bucket holds a replica of it, under a key that is gone: no key, and the line says so", async () => {
    const lived = await keylessStore();
    const id = lived.who.storeId;
    lived.s3.objects.set(`${replicaPrefix(id)}standin/db`, { body: Buffer.from("under a lost key"), keyMd5: "lost" });
    const run = await spawnServe(serveEnv(lived));
    assert.ok(run.up, run.stderr());
    const out = await run.stop();
    assert.match(out, keylessLine(id, "replica-in-bucket"));
    assert.match(out, /a new key would bury them\. Tell the coordinator/);
    assert.match(out, /1 stores that lived have no key here or in the bucket: they are NOT backed up, and no new key was made/);
    assert.doesNotMatch(out, /backup\.key\.minted/);
    assert.equal(keysAt(lived.dataRoot, lived.ring).wrapped(id), null);
    assert.equal(lived.s3.objects.has(keyObject(id)), false);
    assert.equal(lived.s3.objects.get(`${replicaPrefix(id)}standin/db`)!.keyMd5, "lost", "the replica is untouched");
  });

  test("(c) the bucket's LIST of its replica prefix throws: no key (an unanswered check is never an empty one)", async () => {
    const lived = await keylessStore();
    const id = lived.who.storeId;
    lived.s3.fault = ({ prefix }) => (prefix === replicaPrefix(id) ? 500 : null);
    const run = await spawnServe(serveEnv(lived));
    assert.ok(run.up, run.stderr());
    const out = await run.stop();
    assert.match(out, keylessLine(id, "bucket-unreadable"));
    assert.match(out, /The next restart tries again/);
    assert.equal(keysAt(lived.dataRoot, lived.ring).wrapped(id), null);
  });

  test("(d) the bucket has its tombstone: through serve its delete is finished first; in ensureAll itself it is never minted", async () => {
    const lived = await keylessStore();
    const id = lived.who.storeId;
    lived.s3.objects.set(tombstoneObject(id), { body: Buffer.from("2026-10-27T00:00:00.000Z\n"), keyMd5: null });
    const run = await spawnServe(serveEnv(lived));
    assert.ok(run.up, run.stderr());
    const out = await run.stop();
    assert.match(out, /1 accounts the bucket says were deleted came back with the control databases: their deletes were finished/);
    assert.doesNotMatch(out, /backup\.key\.minted/);
    assert.equal(keysAt(lived.dataRoot, lived.ring).wrapped(id), null);
    assert.equal(existsSync(tenantDir(join(lived.dataRoot, "tenants"), id)), false);
    // Belt and braces: a store `ensureAll` is handed as live, with a tombstone in the bucket, is refused there too.
    const dataRoot = join(tmp.root, "unit");
    const other = randomBytes(16).toString("hex");
    mkdirSync(join(tenantDir(join(dataRoot, "tenants"), other), "store"), { recursive: true });
    writeFileSync(join(tenantDir(join(dataRoot, "tenants"), other), "store", "counterparts.sqlite"), "");
    const keys = keysAt(dataRoot, lived.ring);
    await keys.create(CONTROL_KEY_ID);
    const objects = backupOptions(lived.s3, lived.ring, null).objects;
    await objects.put(keyObject(CONTROL_KEY_ID), await keys.sealed(CONTROL_KEY_ID, RECOVERY.sealer));
    await objects.put(tombstoneObject(other), "2026-10-27T00:00:00.000Z\n");
    const seen: [string, string][] = [];
    const backups = new Backups({ dataRoot, keys, objects, sealer: RECOVERY.sealer, bucket: "bkt", endpoint: lived.s3.base, sidecar: null, liveStores: () => [other], openedBefore: () => true, openedAt: () => Date.now() + 60_000, onKeyless: (s, outcome) => void seen.push([s, outcome]) });
    assert.deepEqual(await backups.ensureAll({ reload: false }), { keyless: 1, minted: 0 });
    assert.deepEqual(seen, [[other, "tombstone"]]);
    assert.equal(keys.wrapped(other), null);
  });

  test("(e) its database isn't here: no key; it waits for a restore", async () => {
    const lived = await keylessStore();
    const id = lived.who.storeId;
    for (const f of ["counterparts.sqlite", "counterparts.sqlite-wal", "counterparts.sqlite-shm"]) rmSync(join(tenantDir(join(lived.dataRoot, "tenants"), id), "store", f), { force: true });
    const run = await spawnServe(serveEnv(lived));
    assert.ok(run.up, run.stderr());
    const out = await run.stop();
    assert.match(out, keylessLine(id, "no-database"));
    assert.match(out, /1 stores have no files on this volume and wait for a restore/);
    assert.equal(keysAt(lived.dataRoot, lived.ring).wrapped(id), null);
  });

  test("(f) a bucket that had no control key before this start (a new one, NEW_BUCKET said on purpose; R7): no key at that start; the next start against it, proven, makes one", async () => {
    const lived = await keylessStore();
    const id = lived.who.storeId;
    // R2_BUCKET pointed at an empty bucket (an empty stand-in, its own certificate), on purpose (R7: refused without NEW_BUCKET).
    const empty = await s3StandIn({ tls: true });
    const bin = standinBinary(empty.ca);
    const at = { ...lived, s3: empty, bin };
    const run = await spawnServe(serveEnv(at, { NEW_BUCKET: newBucketOf(empty) }));
    assert.ok(run.up, run.stderr());
    const out = await run.stop();
    assert.match(out, keylessLine(id, "bucket-unproven"));
    assert.match(out, /If R2_BUCKET or R2_ENDPOINT is wrong after all, fix it before anything else/);
    assert.equal(keysAt(lived.dataRoot, lived.ring).wrapped(id), null);
    assert.ok(empty.objects.has(keyObject(CONTROL_KEY_ID)), "that start put this volume's control key there");
    assert.equal(empty.objects.has(keyObject(id)), false);
    // The next start: the bucket held this volume's control key before it.
    const again = await spawnServe(serveEnv(at));
    assert.ok(again.up, again.stderr());
    assert.match(await again.stop(), new RegExp(`backup\\.key\\.minted storeTag=${storeTag(id)}`));
    assert.ok(empty.objects.has(keyObject(id)));
    assert.equal(lived.s3.objects.has(keyObject(id)), false, "nothing went to the other bucket");
  });

  test("(f2) this volume's keys.sqlite is no older than the store's first open (it was rebuilt since; the same millisecond counts): no key", async () => {
    const lived = await keylessStore();
    const id = lived.who.storeId;
    const accounts = new Accounts({ path: join(lived.dataRoot, "control", "accounts.sqlite") });
    const opened = accounts.openedAt(id);
    accounts.close();
    assert.notEqual(opened, null);
    // Equal, the edge (the #658 review): `>=` refuses it.
    const keysDb = openDb(join(lived.dataRoot, "keys", "keys.sqlite"), { wal: true });
    keysDb.run("UPDATE store_keys SET created_at = ? WHERE store_id = ?", opened, CONTROL_KEY_ID);
    keysDb.close();
    const run = await spawnServe(serveEnv(lived));
    assert.ok(run.up, run.stderr());
    const out = await run.stop();
    assert.match(out, keylessLine(id, "keys-newer"));
    assert.equal(keysAt(lived.dataRoot, lived.ring).wrapped(id), null);
    assert.equal(lived.s3.objects.has(keyObject(id)), false);
  });

  test("a wrong R2_BUCKET (404 NoSuchBucket): serve doesn't start, saying so, and nothing is minted; NoSuchKey is still \"no object\"", async () => {
    const lived = await keylessStore();
    const id = lived.who.storeId;
    const run = await spawnServe(serveEnv(lived, { R2_BUCKET: "not-the-bucket" }));
    assert.equal(run.up, false);
    assert.match(await run.stop(), /\[hosted\] did not start: the object store says the bucket \(R2_BUCKET\) doesn't exist/);
    assert.equal(keysAt(lived.dataRoot, lived.ring).wrapped(id), null);
    const wrong = r2ObjectStore({ endpoint: lived.s3.base, bucket: "not-the-bucket", accessKeyId: "a", secretAccessKey: "b" });
    await assert.rejects(wrong.get("keys/control.wrapped"), /bucket \(R2_BUCKET\) doesn't exist/);
    await assert.rejects(wrong.list("tenants/"), /LIST answered 404/);
    await assert.rejects(wrong.delete("keys/control.wrapped"), /bucket \(R2_BUCKET\) doesn't exist/, "a delete in no bucket is not done");
    const right = r2ObjectStore({ endpoint: lived.s3.base, bucket: "bkt", accessKeyId: "a", secretAccessKey: "b" });
    assert.equal(await right.get("keys/nothing-here.wrapped"), null);
    await right.delete("keys/nothing-here.wrapped"); // NoSuchKey: already gone, fine
  });

  test("a control key here that isn't the bucket's (a wrong-bucket start by a build before R7, after keys.sqlite was lost): the refusal names the control key, and the RUNBOOK's way back works", async () => {
    const lived = await livedStore({ tls: true });
    const id = lived.who.storeId;
    const keyBefore = lived.s3.objects.get(keyObject(id))!.body.toString("utf8");
    // What that start left: keys.sqlite rebuilt with a new control key (R7 refuses such a start now; T3 below).
    rmSync(join(lived.dataRoot, "keys"), { recursive: true, force: true });
    const rebuilt = new KeyStore({ path: join(lived.dataRoot, "keys", "keys.sqlite"), wrapper: new EnvKeyWrapper(lived.ring, "v1") });
    await rebuilt.create(CONTROL_KEY_ID);
    rebuilt.close();
    // On the right bucket: the start refuses, naming the control key and the way back.
    const bin = standinBinary(lived.s3.ca);
    const refused = await spawnServe(serveEnv({ ...lived, bin }));
    assert.equal(refused.up, false);
    const said = await refused.stop();
    assert.match(said, /did not start: the bucket's control key is a different key from this volume's/);
    assert.match(said, /rm -rf \/data\/keys on Railway\), then, with the server stopped, run recover-keys --control-aside <new label>/);
    // The way back: keys/ removed, recover-keys --control-aside (the private key on stdin), one deploy with RESTORE_ON_BOOT.
    rmSync(join(lived.dataRoot, "keys"), { recursive: true, force: true });
    const env = serveEnv({ ...lived, bin });
    const plain = await cli(env, ["recover-keys"], `${RECOVERY.privateText}\n`);
    assert.equal(plain.status, 1);
    assert.match(plain.stderr, /not the key that wrote the bucket's backups/);
    const keysBack = await cli(env, ["recover-keys", "--control-aside", "1"], `${RECOVERY.privateText}\n`);
    assert.equal(keysBack.status, 0, keysBack.stderr);
    assert.match(keysBack.stderr, /--control-aside 1: moved control\/ to control\.aside-1/);
    assert.match(keysBack.stdout, /2 keys brought back/);
    const back = await spawnServe({ ...env, RESTORE_ON_BOOT: "1" });
    assert.ok(back.up, back.stderr());
    assert.match(back.stderr(), /restored the control databases: 2 restored/);
    assert.equal((await rpc(`http://127.0.0.1:${String(lived.port)}/mcp`, "tools/call", { name: "wake", arguments: {} }, bearer(lived.who.access))).status, 200);
    await back.stop();
    assert.deepEqual(await keysAt(lived.dataRoot, lived.ring).dek(id), RECOVERY.opener.open(keyBefore, id), "the store's key is the bucket's");
    assert.equal(lived.s3.objects.get(keyObject(id))!.body.toString("utf8"), keyBefore);
  });

  test("every keyless reason has its own words, by tag, never an id", () => {
    const tag = storeTag("0".repeat(32));
    for (const reason of KEYLESS_REASONS) {
      const line = eventLine(`backup.keyless.${reason}`, tag);
      assert.match(line, new RegExp(`^\\[hosted\\] backup\\.keyless storeTag=${tag} reason=${reason}: `));
      assert.doesNotMatch(line, /undefined/);
      assert.ok(line.length > 140, line);
    }
    // Said before its key object's upload, so it promises nothing the start might not reach (the #658 review).
    assert.match(eventLine("backup.key.minted", tag), /It has a key now; backed up once this start is serving/);
    assert.doesNotMatch(eventLine("backup.key.minted", tag), /from this start/);
  });
});

// ── an empty accounts database where there should be one (2026-12-22) ────────

/** `main.ts <command>` as a process, NOT blocking this one (the stand-ins answer from here). */
const command = (env: Record<string, string>, ...args: string[]): Promise<{ status: number | null; stdout: string; stderr: string }> =>
  new Promise((resolve) => {
    const child = spawn(process.execPath, [...scriptArgs(MAIN), ...args], { env, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d: Buffer) => (stdout += d.toString("utf8")));
    child.stderr.on("data", (d: Buffer) => (stderr += d.toString("utf8")));
    child.once("close", (status) => resolve({ status, stdout, stderr }));
  });

describe("an accounts database that is missing or empty where there should be one: the start refuses", () => {
  const EMPTY = /\[hosted\] refused: the accounts database \(control\/accounts\.sqlite\) is missing or empty, but this volume has the memory of 1 account\. The server refuses to start on an empty accounts database when there should be one/;
  const accountsAt = (dataRoot: string): string => join(dataRoot, "control", "accounts.sqlite");
  const door = (port: number): string => `http://127.0.0.1:${String(port)}/mcp`;
  const works = async (port: number, access: string): Promise<void> =>
    assert.equal((await rpc(door(port), "tools/call", { name: "wake", arguments: {} }, bearer(access))).status, 200);
  /** Every object's name and bytes: a refused start leaves all of them as they were. */
  const bucketOf = (s3: S3StandIn): string[] => [...s3.objects].map(([k, o]) => `${k} ${createHash("sha256").update(o.body).digest("hex")}`).sort();
  const removeAccounts = (dataRoot: string): void => {
    for (const end of ["", "-wal", "-shm"]) rmSync(`${accountsAt(dataRoot)}${end}`, { force: true });
  };
  const nobody = (dataRoot: string): void => {
    removeAccounts(dataRoot);
    new Accounts({ path: accountsAt(dataRoot) }).close();
  };
  /** Refused, before anything was streamed or changed. */
  const refused = async (env: Record<string, string>, s3: S3StandIn, why: RegExp): Promise<void> => {
    const before = bucketOf(s3);
    const run = await spawnServe(env);
    const said = await run.stop();
    assert.equal(run.up, false, said);
    assert.match(said, why);
    assert.deepEqual(bucketOf(s3), before, "nothing reached the bucket");
  };
  const fresh = async (): Promise<{ s3: S3StandIn; bin: string; ring: Map<string, Buffer>; dataRoot: string; port: number }> => {
    const s3 = await s3StandIn({ tls: true });
    return { s3, bin: standinBinary(s3.ca), ring: new Map([["v1", randomBytes(32)]]), dataRoot: join(tmp.root, "fresh"), port: await freePort() };
  };

  test("emptied to 0 bytes: refused, the file and the -wal beside it untouched, and `reviewer` too; the runbook's way back brings the person back", async () => {
    const lived = await livedStore({ tls: true });
    const file = accountsAt(lived.dataRoot);
    removeAccounts(lived.dataRoot);
    writeFileSync(file, "");
    // SQLite deletes a -wal beside an empty file when it opens it: here it may be the last copy.
    writeFileSync(`${file}-wal`, "the last copy");
    await refused(serveEnv(lived), lived.s3, EMPTY);
    // An operator's command would put the first person in it, and the next start would go on.
    const made = await command(serveEnv(lived), "reviewer", "reviewer@example.com");
    assert.equal(made.status, 1);
    assert.match(made.stderr, EMPTY);
    // RESTORE_ON_BOOT keeps a file that is here, so it alone doesn't help.
    await refused(serveEnv(lived, { RESTORE_ON_BOOT: "1" }), lived.s3, EMPTY);
    assert.equal(statSync(file).size, 0);
    assert.equal(readFileSync(`${file}-wal`, "utf8"), "the last copy");
    const aside = join(lived.dataRoot, "saved-accounts");
    mkdirSync(aside);
    for (const end of ["", "-wal"]) renameSync(`${file}${end}`, join(aside, `accounts.sqlite${end}`));
    const back = await command(serveEnv(lived), "restore", "control");
    assert.match(back.stdout, /control: 1 restored, 1 already here, 0 with no backup/, back.stderr);
    const up = await spawnServe(serveEnv(lived));
    assert.ok(up.up, up.stderr());
    await works(lived.port, lived.who.access);
    await up.stop();
  });

  test("its tables here but nobody in them (what an older server left at such a start): refused", async () => {
    const lived = await livedStore({ tls: true });
    nobody(lived.dataRoot);
    await refused(serveEnv(lived), lived.s3, EMPTY);
  });

  test("missing: refused with the restore's own words; a restore cut short, the same; RESTORE_ON_BOOT finishes it and the server starts", async () => {
    const lived = await livedStore({ tls: true });
    removeAccounts(lived.dataRoot);
    await refused(serveEnv(lived), lived.s3, /1 of the control databases are missing from this volume, .*RESTORE_ON_BOOT=1/);
    writeFileSync(`${accountsAt(lived.dataRoot)}.restoring`, "half");
    await refused(serveEnv(lived), lived.s3, /1 of the control databases are missing/);
    const back = await spawnServe(serveEnv(lived, { RESTORE_ON_BOOT: "1" }));
    assert.ok(back.up, back.stderr());
    await works(lived.port, lived.who.access);
    await back.stop();
  });

  test("the restored copy is empty too: refused, saying so", async () => {
    const lived = await livedStore({ tls: true });
    removeAccounts(lived.dataRoot);
    const emptyCopy = (args: string[]): Promise<{ code: number; stdout: string; stderr: string }> => {
      new Accounts({ path: args[args.indexOf("-o") + 1]! }).close();
      return Promise.resolve({ code: 0, stdout: "", stderr: "" });
    };
    const p = await prepareVolume(lived.dataRoot, backupOptions(lived.s3, lived.ring, null), emptyCopy);
    assert.match(String(p.refusal), /is missing or empty, but this volume has the memory of 1 account.*the bucket's newest copy is empty too/);
  });

  test("a new server starts, and starts again with nobody on it yet, and from an accounts file a cut-short first start left empty", async () => {
    const o = await fresh();
    mkdirSync(join(o.dataRoot, "control"), { recursive: true });
    writeFileSync(accountsAt(o.dataRoot), "");
    for (const which of ["first", "second"]) {
      const run = await spawnServe(serveEnv(o));
      assert.ok(run.up, `${which}: ${run.stderr()}`);
      // The control key and the control replicas are in the bucket from here on, with nobody signed up.
      await replicated(o.s3.objects, ["control/accounts.sqlite/"]);
      await run.stop();
    }
  });

  test("an empty file with something in its -wal, no store and a bucket with nothing: refused, the -wal untouched", async () => {
    const o = await fresh();
    mkdirSync(join(o.dataRoot, "control"), { recursive: true });
    const wal = `${accountsAt(o.dataRoot)}-wal`;
    writeFileSync(accountsAt(o.dataRoot), "");
    writeFileSync(wal, "the last copy");
    await refused(serveEnv(o), o.s3, /is missing or empty, but a -wal with something in it is beside it/);
    rmSync(accountsAt(o.dataRoot));
    await refused(serveEnv(o), o.s3, /is missing or empty, but a -wal with something in it is beside it/);
    assert.equal(readFileSync(wal, "utf8"), "the last copy");
    assert.equal(o.s3.objects.size, 0);
  });

  test("a real first start: an empty volume and an empty bucket, the first sign-up and memory, a restart; the person and the memory are there", async () => {
    const o = await fresh();
    assert.equal(existsSync(o.dataRoot), false);
    assert.equal(o.s3.objects.size, 0);
    const first = await spawnServe(serveEnv(o));
    assert.ok(first.up, first.stderr());
    const origin = `http://127.0.0.1:${String(o.port)}`;
    // Sign-up as a person does it, over HTTP; the invite and the reading of who signed up go through the file, as the operator's commands do.
    const accounts = new Accounts({ path: accountsAt(o.dataRoot) });
    closers.push(() => accounts.close());
    const mail = {
      get sent(): { text: string }[] {
        return [...first.stderr().matchAll(/\(MAIL=log\) an email for \S+, "[^"]*":\n([\s\S]*?\n)(?=\[hosted\]|$)/g)].map((m) => ({ text: m[1]! })); // whole lines only
      },
    };
    const who = await connect({ origin, app: { accounts }, mail } as unknown as Rig, "first@example.com");
    accounts.close();
    const woke = await tool(door(o.port), "wake", {}, bearer(who.access));
    await tool(door(o.port), "remember", { session: String(woke["session"]), text: "First: the kettle is on the left shelf." }, bearer(who.access));
    await replicatedText(o.s3.objects, replicaPrefix(who.storeId), "the kettle is on the left shelf");
    await first.stop();
    const second = await spawnServe(serveEnv(o));
    assert.ok(second.up, second.stderr());
    assert.match(JSON.stringify(await tool(door(o.port), "recall", { question: "where is the kettle", mode: "facts" }, bearer(who.access))), /left shelf/);
    assert.doesNotMatch(await second.stop(), /refused|backup\.keyless/);
  });

  test("the bucket alone is evidence (the stores gone from the volume too); the bucket not answering: an empty one refuses, a server with accounts starts", async () => {
    const lived = await livedStore({ tls: true });
    const listFails = (q: { method: string; prefix: string | null }): number | null => (q.method === "GET" && q.prefix === "keys/" ? 500 : null);
    // The one request this check makes fails: a server with accounts never makes it.
    lived.s3.fault = listFails;
    const up = await spawnServe(serveEnv(lived));
    assert.ok(up.up, up.stderr());
    await works(lived.port, lived.who.access);
    await up.stop();
    nobody(lived.dataRoot);
    rmSync(join(lived.dataRoot, "tenants"), { recursive: true });
    await refused(serveEnv(lived), lived.s3, /refused: the accounts database \(control\/accounts\.sqlite\) is empty, and the bucket didn't answer/);
    // Nothing answers at all: no start either, as before this check (INTERFACE-GAPS §9).
    lived.s3.fault = () => 500;
    await refused(serveEnv(lived), lived.s3, /did not start/);
    lived.s3.fault = null;
    await refused(serveEnv(lived), lived.s3, /is missing or empty, but the bucket has the backup keys of 1 account\./);
  });

  test("BACKUPS=off: a server with accounts starts again; its accounts file gone, it refuses", async () => {
    const dataRoot = join(tmp.root, "off");
    const off = (await rig({ dataRoot })) as Rig & { port: number; close: () => Promise<void> };
    const who = await connect(off, "off@example.com");
    await tool(`${off.origin}/mcp`, "wake", {}, bearer(who.access));
    await off.close();
    const env = { ...serveEnv({ ...(await fresh()), dataRoot, port: off.port }), BACKUPS: "off" };
    for (const k of Object.keys(env)) if (/^(R2_|HOSTED_KEKS|HOSTED_RECOVERY|LITESTREAM)/.test(k)) delete (env as Record<string, string>)[k];
    const up = await spawnServe(env);
    assert.ok(up.up, up.stderr());
    await up.stop();
    removeAccounts(dataRoot);
    const run = await spawnServe(env);
    assert.equal(run.up, false);
    assert.match(await run.stop(), EMPTY);
    assert.equal(existsSync(accountsAt(dataRoot)), false, "none was made");
  });
});

// ── R7: a volume that lived, beside a bucket with no control key ─────────────
//
// Through `main.ts serve` as its own process, against the https stand-in. A
// "wrong bucket" is a second, empty stand-in (its own certificate): what a
// wrong R2_BUCKET or R2_ENDPOINT that exists looks like to the start.
// NEW_BUCKET's value is `<the stand-in's host>/bkt` (`newBucketOf`).

describe("R7: a volume that lived refuses a bucket with no control key, unless NEW_BUCKET names it", () => {
  const door = (port: number): string => `http://127.0.0.1:${String(port)}/mcp`;
  // Its own stand-in binary (trusting its own certificate), so the lived volume's `bin` still reaches the right bucket.
  const wrongBucket = async (): Promise<{ s3: S3StandIn; bin: string }> => {
    const s3 = await s3StandIn({ tls: true });
    return { s3, bin: standinBinary(s3.ca, `litestream-${randomBytes(4).toString("hex")}`) };
  };
  const keylessLine = (id: string, reason: string): RegExp => new RegExp(`backup\\.keyless storeTag=${storeTag(id)} reason=${reason}:`);
  const mintedLine = (id: string): RegExp => new RegExp(`backup\\.key\\.minted storeTag=${storeTag(id)}`);

  /** A volume that ran with BACKUPS=off: one person, one store, one memory. `before` runs on its app before it closes. */
  async function offVolume(email: string, before?: (r: Rig, who: Awaited<ReturnType<typeof connect>>) => Promise<unknown>): Promise<{ dataRoot: string; port: number; who: Awaited<ReturnType<typeof connect>> }> {
    const dataRoot = join(tmp.root, `off-${randomBytes(3).toString("hex")}`);
    const off = (await rig({ dataRoot })) as Rig & { port: number; close: () => Promise<void> };
    const who = await connect(off, email);
    const session = String((await tool(`${off.origin}/mcp`, "wake", {}, bearer(who.access)))["session"]);
    await tool(`${off.origin}/mcp`, "remember", { session, text: "Off: the bread starter lives on the top shelf." }, bearer(who.access));
    if (before !== undefined) await before(off, who);
    await off.close();
    assert.equal(existsSync(join(dataRoot, "keys")), false);
    return { dataRoot, port: off.port, who };
  }
  const onBucket = async (o: { dataRoot: string; port: number }): Promise<{ s3: S3StandIn; bin: string; ring: Map<string, Buffer>; dataRoot: string; port: number }> => {
    const s3 = await s3StandIn({ tls: true });
    return { s3, bin: standinBinary(s3.ca, `litestream-${randomBytes(4).toString("hex")}`), ring: new Map([["v1", randomBytes(32)]]), dataRoot: o.dataRoot, port: o.port };
  };

  test("T2 (keys intact, a wrong empty bucket): refused at the first start, nothing made or put anywhere; start-over and restore --all --force refused too; R2_BUCKET fixed, it starts clean", async () => {
    const lived = await livedStore({ tls: true });
    const controlBefore = keysAt(lived.dataRoot, lived.ring).wrapped(CONTROL_KEY_ID);
    assert.notEqual(controlBefore, null);
    const wrong = await wrongBucket();
    const value = newBucketOf(wrong.s3);
    const run = await spawnServe(serveEnv({ ...lived, ...wrong }));
    assert.equal(run.up, false);
    const said = await run.stop();
    assert.ok(said.includes(`[hosted] refused: this volume has been backed up (its control key is in keys/keys.sqlite), but the bucket R2_ENDPOINT and R2_BUCKET name ("${value}") has no control key: R2_BUCKET or R2_ENDPOINT is most likely wrong. Fix it and deploy again.`), said);
    assert.ok(said.includes(`Only if this is a new, empty bucket on purpose (a move to a new bucket), set NEW_BUCKET=${value} (R2_ENDPOINT's host and R2_BUCKET) for one deploy, then unset it`), said);
    assert.doesNotMatch(said, /did not start|serving/);
    assert.equal(wrong.s3.objects.size, 0, "nothing reached the wrong bucket: no control key, no replica");
    assert.equal(keysAt(lived.dataRoot, lived.ring).wrapped(CONTROL_KEY_ID), controlBefore);
    // The same rule stands in front of start-over (which against the wrong bucket would find "no replica") and restore (the #661 review).
    const over = await command(serveEnv({ ...lived, ...wrong }), "start-over", lived.who.storeId);
    assert.equal(over.status, 1);
    assert.match(over.stderr, /refused: this volume has been backed up \(its control key is in keys\/keys\.sqlite\)/);
    assert.doesNotMatch(over.stdout, /starts over/);
    const forced = await command(serveEnv({ ...lived, ...wrong }), "restore", "--all", "--force");
    assert.equal(forced.status, 1);
    assert.match(forced.stderr, /refused: this volume has been backed up \(its control key is in keys\/keys\.sqlite\)/);
    assert.equal(wrong.s3.objects.size, 0, "restore put nothing there");
    // R2_BUCKET fixed: the start is the one it would have been.
    const fixed = await spawnServe(serveEnv(lived));
    assert.ok(fixed.up, fixed.stderr());
    assert.equal((await rpc(door(lived.port), "tools/call", { name: "wake", arguments: {} }, bearer(lived.who.access))).status, 200);
    const out = await fixed.stop();
    assert.doesNotMatch(out, /refused|NEW_BUCKET|different key|backup\.keyless/);
  });

  test("T3 (keys.sqlite lost, a wrong empty bucket): refused at the first start, NEW_BUCKET doesn't count and isn't offered; R2_BUCKET fixed, CONTROL_ASIDE + RESTORE_ON_BOOT bring it back with no keys/ to remove", async () => {
    const lived = await livedStore({ tls: true });
    const id = lived.who.storeId;
    const keyBefore = lived.s3.objects.get(keyObject(id))!.body.toString("utf8");
    rmSync(join(lived.dataRoot, "keys"), { recursive: true, force: true });
    const wrong = await wrongBucket();
    for (const extra of [{}, { NEW_BUCKET: newBucketOf(wrong.s3) }] as Record<string, string>[]) {
      const run = await spawnServe(serveEnv({ ...lived, ...wrong }, extra));
      assert.equal(run.up, false);
      const said = await run.stop();
      assert.match(said, /\[hosted\] refused: this volume has been backed up \(a backup key file is here\) but has lost keys\/keys\.sqlite, and the bucket R2_ENDPOINT and R2_BUCKET name \("[^"]+"\) has no control key: R2_BUCKET or R2_ENDPOINT is most likely wrong\./);
      assert.match(said, /the right bucket then needs recover-keys with the recovery private key \(with --control-aside <new label> when control databases are here\), then RESTORE_ON_BOOT=1/);
      assert.match(said, /If the old bucket is gone, tell the coordinator/);
      assert.doesNotMatch(said, /NEW_BUCKET/, "never a paste-ready NEW_BUCKET for a volume whose keys are in the old bucket only");
      assert.equal(wrong.s3.objects.size, 0, "nothing reached the wrong bucket");
      assert.equal(existsSync(join(lived.dataRoot, "keys")), false, "no new control key was made here");
    }
    // R2_BUCKET fixed: refused for the control key (#653's rule), whose way back now needs no `rm -rf keys/`.
    const fixed = await spawnServe(serveEnv(lived));
    assert.equal(fixed.up, false);
    assert.match(await fixed.stop(), /refused: this volume has accounts\.sqlite and oauth\.sqlite but not the key that wrote the bucket's backups/);
    const keysBack = await cli(serveEnv(lived), ["recover-keys", "--control-aside", "1"], `${RECOVERY.privateText}\n`);
    assert.equal(keysBack.status, 0, keysBack.stderr);
    assert.match(keysBack.stderr, /--control-aside 1: moved control\/ to control\.aside-1/);
    const back = await spawnServe(serveEnv(lived, { RESTORE_ON_BOOT: "1" }));
    assert.ok(back.up, back.stderr());
    assert.match(back.stderr(), /restored the control databases: 2 restored/);
    assert.equal((await rpc(door(lived.port), "tools/call", { name: "wake", arguments: {} }, bearer(lived.who.access))).status, 200);
    const out = await back.stop();
    assert.doesNotMatch(out, /different key|backup\.keyless/);
    assert.deepEqual(await keysAt(lived.dataRoot, lived.ring).dek(id), RECOVERY.opener.open(keyBefore, id), "the store's key is the bucket's");
  });

  test("keys/ and control/ both gone, the stores' key files left (the #661 review): a lived, backed-up volume, refused beside a wrong empty bucket; BACKUPS=off is refused for invite too", async () => {
    const lived = await livedStore({ tls: true });
    rmSync(join(lived.dataRoot, "keys"), { recursive: true, force: true });
    rmSync(join(lived.dataRoot, "control"), { recursive: true, force: true });
    const wrong = await wrongBucket();
    const run = await spawnServe(serveEnv({ ...lived, ...wrong }));
    assert.equal(run.up, false);
    assert.match(await run.stop(), /refused: this volume has been backed up \(a backup key file is here\) but has lost keys\/keys\.sqlite/);
    assert.equal(wrong.s3.objects.size, 0);
    const off = await command({ PATH: process.env["PATH"] ?? "/usr/bin:/bin", HOME: tmp.root, COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1", HOSTED_DATA_ROOT: lived.dataRoot, PUBLIC_ORIGIN: "http://127.0.0.1:1", MAIL: "log", BACKUPS: "off" }, "invite");
    assert.equal(off.status, 1);
    assert.match(off.stderr, /BACKUPS=off on a volume that has been backed up \(keys\/keys\.sqlite, control\/litestream\.key or a store's litestream\.key is here\)/);
    assert.doesNotMatch(off.stdout, /cpi_/);
    assert.equal(existsSync(join(lived.dataRoot, "control")), false, "the invite made no control database");
  });

  test("the opt-in: NEW_BUCKET=<endpoint host>/<bucket> starts a lived volume on a new bucket, which gets its control key and its stores; the bucket's name alone, another host or another name doesn't count; left set, it changes nothing", async () => {
    const lived = await livedStore({ tls: true });
    const id = lived.who.storeId;
    const keys = keysAt(lived.dataRoot, lived.ring);
    const fresh = await wrongBucket(); // the new bucket, on purpose
    const at = { ...lived, ...fresh };
    const value = newBucketOf(fresh.s3);
    for (const almost of ["bkt", "other-account.r2.cloudflarestorage.com/bkt", `${new URL(fresh.s3.tlsBase!).host}/bkt-new`]) {
      const typo = await spawnServe(serveEnv(at, { NEW_BUCKET: almost }));
      assert.equal(typo.up, false);
      assert.ok((await typo.stop()).includes(`(NEW_BUCKET is set, but not to "${value}", so it doesn't count.)`), almost);
    }
    assert.equal(fresh.s3.objects.size, 0);
    const run = await spawnServe(serveEnv(at, { NEW_BUCKET: value }));
    assert.ok(run.up, run.stderr());
    assert.ok(run.stderr().includes(`[hosted] NEW_BUCKET=${value}: this volume was backed up to another bucket, and starts on this one, which has no control key, on purpose.`), run.stderr());
    await replicated(fresh.s3.objects, [keyObject(CONTROL_KEY_ID), keyObject(id), replicaPrefix(id), "control/accounts.sqlite/"]);
    assert.deepEqual(RECOVERY.opener.open(fresh.s3.objects.get(keyObject(CONTROL_KEY_ID))!.body.toString("utf8"), CONTROL_KEY_ID), await keys.dek(CONTROL_KEY_ID), "this volume's control key, not a new one");
    assert.deepEqual(RECOVERY.opener.open(fresh.s3.objects.get(keyObject(id))!.body.toString("utf8"), id), await keys.dek(id));
    assert.equal((await rpc(door(lived.port), "tools/call", { name: "wake", arguments: {} }, bearer(lived.who.access))).status, 200);
    await run.stop();
    const next = await spawnServe(serveEnv(at));
    assert.ok(next.up, next.stderr());
    assert.doesNotMatch(await next.stop(), /refused|NEW_BUCKET/);
    const left = await spawnServe(serveEnv(at, { NEW_BUCKET: value }));
    assert.ok(left.up, left.stderr());
    assert.match(await left.stop(), /NEW_BUCKET is set, but the bucket already has the control key: it changed nothing\. Unset NEW_BUCKET\./);
  });

  test("BACKUPS=off → on: refused without NEW_BUCKET; with it, the control databases and every store that lived under off are backed up from that start", async () => {
    const off = await offVolume("was-off@example.com");
    const at = await onBucket(off);
    const value = newBucketOf(at.s3);
    const refused = await spawnServe(serveEnv(at));
    assert.equal(refused.up, false);
    assert.ok((await refused.stop()).includes(`[hosted] refused: this volume has people or stores but has never been backed up: it ran with BACKUPS=off. The bucket R2_ENDPOINT and R2_BUCKET name ("${value}") has no control key. To turn backups on into this bucket, set NEW_BUCKET=${value}`));
    assert.equal(at.s3.objects.size, 0);
    assert.equal(existsSync(join(off.dataRoot, "keys")), false);
    const on = await spawnServe(serveEnv(at, { NEW_BUCKET: value }));
    assert.ok(on.up, on.stderr());
    assert.match(on.stderr(), /NEW_BUCKET=\S+: this volume ran without backups \(BACKUPS=off\)/);
    assert.match(on.stderr(), mintedLine(off.who.storeId));
    assert.doesNotMatch(on.stderr(), /backup\.keyless/);
    await replicated(at.s3.objects, [keyObject(CONTROL_KEY_ID), keyObject(off.who.storeId), replicaPrefix(off.who.storeId), "control/accounts.sqlite/", "control/oauth.sqlite/"]);
    const back = await tool(door(off.port), "wake", {}, bearer(off.who.access));
    const found = await rpc(door(off.port), "tools/call", { name: "recall", arguments: { session: String(back["session"]), question: "bread starter shelf", mode: "facts" } }, bearer(off.who.access));
    assert.match(JSON.stringify(found.body), /bread starter lives on the top shelf/);
    await on.stop();
    const next = await spawnServe(serveEnv(at));
    assert.ok(next.up, next.stderr());
    assert.doesNotMatch(await next.stop(), /refused|backup\.keyless|backup\.key\.minted|NEW_BUCKET/);
  });

  test("P1 (the #661 review): off → on cut short by the control key's PUT; without NEW_BUCKET the refusal says so (never \"backed up\"); with it the start finishes, and the store is backed up", async () => {
    const off = await offVolume("cut-short@example.com");
    const at = await onBucket(off);
    const value = newBucketOf(at.s3);
    at.s3.fault = ({ method, key }) => (method === "PUT" && key === keyObject(CONTROL_KEY_ID) ? 500 : null);
    const cut = await spawnServe(serveEnv(at, { NEW_BUCKET: value }));
    assert.equal(cut.up, false);
    assert.match(await cut.stop(), /did not start: object store PUT answered 500/);
    at.s3.fault = null;
    assert.equal(at.s3.objects.has(keyObject(CONTROL_KEY_ID)), false);
    const again = await spawnServe(serveEnv(at));
    assert.equal(again.up, false);
    const said = await again.stop();
    assert.ok(said.includes(`refused: a start that turned backups on (NEW_BUCKET) was cut short before this volume's control key reached the bucket, and the bucket R2_ENDPOINT and R2_BUCKET name ("${value}") has no control key. If that is the bucket you are turning backups on into, set NEW_BUCKET=${value}`), said);
    assert.doesNotMatch(said, /has been backed up|most likely wrong/);
    const finish = await spawnServe(serveEnv(at, { NEW_BUCKET: value }));
    assert.ok(finish.up, finish.stderr());
    assert.match(finish.stderr(), /NEW_BUCKET=\S+: finishing a start that turned backups on and was cut short/);
    assert.match(finish.stderr(), mintedLine(off.who.storeId));
    await replicated(at.s3.objects, [keyObject(CONTROL_KEY_ID), keyObject(off.who.storeId), replicaPrefix(off.who.storeId)]);
    await finish.stop();
    const next = await spawnServe(serveEnv(at));
    assert.ok(next.up, next.stderr());
    assert.doesNotMatch(await next.stop(), /refused|backup\.keyless|backup\.key\.minted/);
  });

  test("P1b (the #661 review): a store's replica LIST fails at the off → on start: bucket-unreadable then; the next start, without NEW_BUCKET, gives it its key (never keys-newer)", async () => {
    const off = await offVolume("list-fails@example.com");
    const id = off.who.storeId;
    const at = await onBucket(off);
    at.s3.fault = ({ prefix }) => (prefix === replicaPrefix(id) ? 500 : null);
    const on = await spawnServe(serveEnv(at, { NEW_BUCKET: newBucketOf(at.s3) }));
    assert.ok(on.up, on.stderr());
    assert.match(await on.stop(), keylessLine(id, "bucket-unreadable"));
    at.s3.fault = null;
    assert.equal(at.s3.objects.has(keyObject(id)), false);
    const next = await spawnServe(serveEnv(at));
    assert.ok(next.up, next.stderr());
    const out = await next.stop();
    assert.match(out, mintedLine(id));
    assert.doesNotMatch(out, /keys-newer|refused/);
    assert.ok(at.s3.objects.has(keyObject(id)));
  });

  test("P5 (the #661 review): a store whose delete is pending at the off → on start is left keyless (locked); after Keep, the next start gives it its key", async () => {
    const off = await offVolume("pending@example.com", (r, who) => r.app.scheduleDelete(who.personId));
    const id = off.who.storeId;
    const at = await onBucket(off);
    const on = await spawnServe(serveEnv(at, { NEW_BUCKET: newBucketOf(at.s3) }));
    assert.ok(on.up, on.stderr());
    assert.match(await on.stop(), keylessLine(id, "locked"));
    assert.equal(at.s3.objects.has(keyObject(id)), false);
    // Keep (the person's own button, through the app).
    const k = (await rig({ dataRoot: off.dataRoot, backup: backupOptions(at.s3, at.ring, null), start: false })) as Rig & { port: number; close: () => Promise<void> };
    assert.equal(k.app.keepAccount(off.who.personId), true);
    await k.close();
    const next = await spawnServe(serveEnv(at));
    assert.ok(next.up, next.stderr());
    const out = await next.stop();
    assert.match(out, mintedLine(id));
    assert.doesNotMatch(out, /keys-newer/);
    assert.ok(at.s3.objects.has(keyObject(id)));
  });

  test("a first deploy starts with no variable, also after a first start cut short (P6: the control key's GET failed; P2: a read-only token's PUT) and after an invite made before it; NEW_BUCKET set there changes nothing", async () => {
    // P6: the start's second GET of the control key (ensureAll's; prepareVolume's is the first) answers 500 once.
    const p6 = await onBucket({ dataRoot: join(tmp.root, "p6"), port: await freePort() });
    let gets = 0;
    p6.s3.fault = ({ method, key }) => (method === "GET" && key === keyObject(CONTROL_KEY_ID) && ++gets === 2 ? 500 : null);
    const cut = await spawnServe(serveEnv(p6));
    assert.equal(cut.up, false);
    assert.match(await cut.stop(), /did not start: object store GET answered 500/);
    assert.ok(existsSync(join(p6.dataRoot, "keys", "keys.sqlite")) && existsSync(join(p6.dataRoot, "control", "accounts.sqlite")), "what it left");
    p6.s3.fault = null;
    const p6Again = await spawnServe(serveEnv(p6));
    assert.ok(p6Again.up, p6Again.stderr());
    assert.doesNotMatch(await p6Again.stop(), /refused/);
    assert.ok(p6.s3.objects.has(keyObject(CONTROL_KEY_ID)));
    // P2: a read-only token: the control key is made here, its PUT is refused.
    const p2 = await onBucket({ dataRoot: join(tmp.root, "p2"), port: await freePort() });
    p2.s3.fault = ({ method }) => (method === "PUT" ? 403 : null);
    const ro = await spawnServe(serveEnv(p2));
    assert.equal(ro.up, false);
    assert.match(await ro.stop(), /did not start: object store PUT answered 403/);
    assert.notEqual(keysAt(p2.dataRoot, p2.ring).wrapped(CONTROL_KEY_ID), null, "the control key was made here");
    p2.s3.fault = null;
    const p2Again = await spawnServe(serveEnv(p2));
    assert.ok(p2Again.up, p2Again.stderr());
    assert.doesNotMatch(await p2Again.stop(), /refused|most likely wrong/);
    // An invite before the first start, then the first start; NEW_BUCKET set on it changes nothing.
    const early = await onBucket({ dataRoot: join(tmp.root, "early"), port: await freePort() });
    const invite = await command(serveEnv(early), "invite");
    assert.equal(invite.status, 0, invite.stderr);
    assert.match(invite.stdout.trim(), /^cpi_/);
    const first = await spawnServe(serveEnv(early, { NEW_BUCKET: newBucketOf(early.s3) }));
    assert.ok(first.up, first.stderr());
    await replicated(early.s3.objects, [keyObject(CONTROL_KEY_ID), "control/accounts.sqlite/"]);
    const said = await first.stop();
    assert.match(said, /NEW_BUCKET is set, but this volume has no person and no store yet, so it starts as a new server without it: it changed nothing/);
    assert.doesNotMatch(said, /refused/);
    const after = await command(serveEnv(early), "invite");
    assert.equal(after.status, 0, after.stderr);
  });

  test("P7 (the #661 re-check): a store with no opened mark at the off → on start (a database from before opened_at) is healed before the turn-on fact, so it is given its key", async () => {
    const off = await offVolume("unmarked@example.com");
    const id = off.who.storeId;
    const db = openDb(join(off.dataRoot, "control", "accounts.sqlite"), { wal: true });
    db.run("UPDATE stores SET opened_at = NULL WHERE id = ?", id);
    db.close();
    const at = await onBucket(off);
    const on = await spawnServe(serveEnv(at, { NEW_BUCKET: newBucketOf(at.s3) }));
    assert.ok(on.up, on.stderr());
    const out = await on.stop();
    assert.match(out, mintedLine(id));
    assert.doesNotMatch(out, /backup\.keyless/);
    assert.ok(at.s3.objects.has(keyObject(id)));
    const next = await spawnServe(serveEnv(at));
    assert.ok(next.up, next.stderr());
    assert.doesNotMatch(await next.stop(), /backup\.keyless|keys-newer|refused/);
  });

  test("A3 (the #661 re-check): an accounts.sqlite that isn't a database, beside a bucket with no control key: its own refusal, NEW_BUCKET neither offered nor taken, nothing put", async () => {
    const at = await onBucket({ dataRoot: join(tmp.root, "junk"), port: await freePort() });
    mkdirSync(join(at.dataRoot, "control"), { recursive: true });
    writeFileSync(join(at.dataRoot, "control", "accounts.sqlite"), "not a database, copied in by hand");
    for (const extra of [{}, { NEW_BUCKET: newBucketOf(at.s3) }] as Record<string, string>[]) {
      const run = await spawnServe(serveEnv(at, extra));
      assert.equal(run.up, false);
      const said = await run.stop();
      assert.match(said, /\[hosted\] refused: control\/accounts\.sqlite is on this volume but isn't a database this server can read/);
      assert.doesNotMatch(said, /NEW_BUCKET|BACKUPS=off|did not start/);
      assert.equal(at.s3.objects.size, 0);
    }
    assert.equal(readFileSync(join(at.dataRoot, "control", "accounts.sqlite"), "utf8"), "not a database, copied in by hand");
  });
});
