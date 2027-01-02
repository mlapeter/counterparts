/**
 * THE DRILL'S TIMED RUN (`drill.sh --let-go`, docs/hosted/RUNBOOK.md): what only a real bucket can show of two promises.
 *   1. How long after an erase the last object holding the words leaves the bucket, when nobody comes back; and that no
 *      moment that can still be restored brings them back.
 *   2. That a store is whole in the bucket after Litestream was away while its write-ahead file began again.
 * Beside them: how late each snapshot lands, and that a restore to 5 hours ago works right before and right after each.
 *
 * It runs INSIDE the image being tried, with that image's server code and its Litestream, on the server's own
 * generated configuration with every time divided by one number (a snapshot's 6 hours become `--tick` seconds; nothing under a second,
 * so that a bucket isn't asked many times a second). Invented people.
 *
 * THE BUCKET: refused unless it is empty. At the end only what this run made is deleted, by name; anything else is
 * counted, left, and fails the run. Times are printed in hours as they'd be live.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";

import { AwsClient } from "aws4fetch";

import { openDb } from "../../src/core/store/db.js";
import { DATABASE_FILE } from "../../src/core/store/paths.js";
import * as backup from "../src/backup.js";
import { r2ObjectStore } from "../src/egress.js";
import { EnvKeyWrapper } from "../src/keys.js";
import { tenantDir } from "../src/tenants.js";
import { holds, realLitestream } from "../test/fixtures/litestream-real.js";
import { RECOVERY } from "../test/helpers.js";
import { Browser, csrfOf, rig, signInByLink } from "../test/oauth-rig.js";

const need = (k: string): string => process.env[k] ?? assert.fail(`${k} isn't set (drill.sh sets it)`);
const R2 = { endpoint: need("R2_ENDPOINT").replace(/\/+$/, ""), bucket: need("R2_BUCKET"), accessKeyId: need("R2_ACCESS_KEY_ID"), secretAccessKey: need("R2_SECRET_ACCESS_KEY") };
assert.equal(R2.bucket, "counterparts-drill", "never the production bucket");
const LITESTREAM = need("LITESTREAM_BIN");
const DIR = need("LET_GO_DIR");
const TICK = Number(process.argv[2] ?? "120") * 1000;
assert.ok(TICK >= 20_000, "a tick of at least 20 seconds");

const { LitestreamSidecar, databaseDigest } = backup;
/** A build from before 2027-01-01 has no such name, and 12 hours: `--sha` can show what it did. */
const SNAPSHOT_HOURS = (backup as { SNAPSHOT_HOURS?: number }).SNAPSHOT_HOURS ?? 12;
const FASTER = (SNAPSHOT_HOURS * 3_600_000) / TICK;
const HOUR = 3_600_000 / FASTER;
const live = (ms: number): string => `${(ms / HOUR).toFixed(1)} h`;
const say = (line: string): void => void process.stdout.write(`${line}\n`);
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, Math.max(0, ms)));
const began = Date.now();
/** The server's clock: live time, run `FASTER`, and put forward once (a day's hold is four intervals of waiting otherwise). */
let forward = 0;
const clock = (): number => began + (Date.now() - began) * FASTER + forward;

// ── the bucket ───────────────────────────────────────────────────────────────
const objects = r2ObjectStore({ ...R2, timeoutMs: 30_000 });
const aws = new AwsClient({ accessKeyId: R2.accessKeyId, secretAccessKey: R2.secretAccessKey, service: "s3", region: "auto" });
interface Listed {
  key: string;
  /** LastModified, real ms: what Litestream takes for a snapshot's age. */
  at: number;
}
async function list(prefix: string): Promise<Listed[]> {
  const out: Listed[] = [];
  let token = "";
  do {
    const q = new URLSearchParams({ "list-type": "2", prefix, ...(token === "" ? {} : { "continuation-token": token }) });
    const res = await fetch(await aws.sign(`${R2.endpoint}/${R2.bucket}?${q.toString()}`, { signal: AbortSignal.timeout(30_000) }));
    const xml = await res.text();
    assert.equal(res.status, 200, "the bucket lists");
    for (const m of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) out.push({ key: /<Key>([^<]*)</.exec(m[1]!)![1]!, at: Date.parse(/<LastModified>([^<]*)</.exec(m[1]!)![1]!) });
    token = /<IsTruncated>true</.test(xml) ? (/<NextContinuationToken>([^<]*)</.exec(xml)?.[1] ?? "") : "";
  } while (token !== "");
  return out;
}
/** An object's bytes, with its store's key; null when it has gone. */
async function read(key: string, keyFile: string): Promise<Buffer | null> {
  const sse = readFileSync(keyFile, "utf8").trim();
  const headers = {
    "x-amz-server-side-encryption-customer-algorithm": "AES256",
    "x-amz-server-side-encryption-customer-key": sse,
    "x-amz-server-side-encryption-customer-key-md5": createHash("md5").update(Buffer.from(sse, "base64")).digest("base64"),
  };
  const res = await fetch(await aws.sign(`${R2.endpoint}/${R2.bucket}/${key.split("/").map(encodeURIComponent).join("/")}`, { headers, signal: AbortSignal.timeout(30_000) }));
  const body = Buffer.from(await res.arrayBuffer());
  if (res.status === 404) return null;
  assert.equal(res.status, 200, `an object reads with its store's key (${String(res.status)})`);
  return body;
}

// ── the server ───────────────────────────────────────────────────────────────
mkdirSync(DIR, { recursive: true });
let child: ChildProcess | null = null;
process.on("exit", () => child?.kill("SIGKILL"));
const childEnv = { PATH: process.env["PATH"] ?? "/usr/bin:/bin", LITESTREAM_ACCESS_KEY_ID: R2.accessKeyId, LITESTREAM_SECRET_ACCESS_KEY: R2.secretAccessKey, ...(process.env["SSL_CERT_FILE"] === undefined ? {} : { SSL_CERT_FILE: process.env["SSL_CERT_FILE"] }) };
const configPath = join(DIR, "server", "data", "litestream.yml");

interface Erase {
  what: string;
  mark: string;
  /** The database it was in, its replica's prefix and its key file. */
  db: string;
  prefix: string;
  keyFile: string;
  erasedAt: number;
  /** The last look that began with an object holding it still listed. */
  lastSeen: number;
  objects: number;
  goneAt: number;
  possible: number;
  broughtBack: number;
}
let problems = 0;
const problem = (line: string): void => {
  problems += 1;
  say(`FAIL ${line}`);
};

const there = await list("");
if (there.length > 0) {
  const by = new Map<string, number>();
  for (const o of there) by.set(o.key.split("/")[0]!, (by.get(o.key.split("/")[0]!) ?? 0) + 1);
  say(`REFUSED: the bucket isn't empty (${[...by].map(([p, n]) => `${p}/ ${String(n)}`).join(", ")}). Nothing was touched.`);
  process.exit(3);
}
say(`the bucket is empty; ${String(SNAPSHOT_HOURS)} hours are ${String(TICK / 1000)} s here, an hour ${(HOUR / 1000).toFixed(1)} s`);

const sidecar = new LitestreamSidecar({
  spawnFn: (cmd, args, env) => (child = spawn(cmd, args, { stdio: ["ignore", "ignore", "inherit"], env })),
  binary: realLitestream({ dir: DIR, replicas: "", real: LITESTREAM, faster: FASTER, floor: 1_000 }),
  configPath,
  env: childEnv,
  onEvent: (name, code) => (/kill|backoff|failed/.test(name) ? say(`  ${name} ${String(code ?? "")}`) : undefined),
});
const r = await rig(join(DIR, "server"), {
  now: clock,
  storeClock: clock,
  finishEveryMs: Math.round((10 * 60_000) / FASTER),
  uploadsEveryMs: 10_000,
  backup: { wrapper: new EnvKeyWrapper(new Map([["v1", randomBytes(32)]]), "v1"), sealer: RECOVERY.sealer, objects, bucket: R2.bucket, endpoint: R2.endpoint, sidecar },
});
const stores: string[] = [];

/** A restore to `at` (real ms; absent: the newest) from the bucket, handed to `look`. False: Litestream has nothing for that moment. */
let outs = 0;
async function restored(db: string, at: number | null, look: (file: string) => void): Promise<boolean> {
  const out = join(DIR, `out-${String(++outs)}.sqlite`);
  const code = await new Promise<number>((done) => {
    const c = spawn(LITESTREAM, ["restore", "-config", `${configPath}.local`, "-o", out, ...(at === null ? [] : ["-timestamp", new Date(at).toISOString()]), db], { stdio: "ignore", env: childEnv });
    c.once("exit", (x) => done(x ?? 1));
    c.once("error", () => done(1));
  });
  try {
    if (code !== 0 || !existsSync(out)) return false;
    look(out);
    return true;
  } finally {
    for (const f of readdirSync(DIR)) if (f.startsWith(`out-${String(outs)}.`) || join(DIR, f).startsWith(out)) rmSync(join(DIR, f), { force: true });
  }
}
/** Every moment still possible, a quarter of an hour (live) apart, the oldest first: it is the next to go. */
async function everyMoment(e: Erase): Promise<void> {
  const now = Date.now();
  const moments = Array.from({ length: Math.ceil((13 * HOUR) / (HOUR / 4)) }, (_, i) => now - 13 * HOUR + (i * HOUR) / 4);
  const worker = async (): Promise<void> => {
    for (let at = moments.shift(); at !== undefined; at = moments.shift()) {
      const ok = await restored(e.db, at, (file) => {
        if (readFileSync(file).includes(e.mark)) e.broughtBack += 1;
      });
      if (ok) e.possible += 1;
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
}

const erases: Erase[] = [];
const lags: number[] = [];
let watching = true;
/** Lists what is under each erase's prefix over and over, and reads each object once: an object never changes. */
async function watch(): Promise<void> {
  const held = new Map<string, boolean>();
  const timed = new Set<string>();
  while (watching) {
    for (const e of [...erases]) {
      if (e.goneAt > 0) continue;
      const asked = Date.now();
      try {
        const now = await list(e.prefix);
        let n = 0;
        for (const o of now) {
          const k = `${o.key}|${String(o.at)}|${e.mark}`;
          let has = held.get(k);
          if (has === undefined) {
            const body = await read(o.key, e.keyFile);
            if (body === null) continue;
            held.set(k, (has = holds(body, e.mark)));
          }
          if (has) n += 1;
          // A snapshot (level 9) this run's clock asked for at a tick: how long after it does the bucket date it?
          if (/\/0009\/[^/]+$/.test(o.key) && !timed.has(o.key) && o.at > began + TICK && o.at % TICK < TICK / 12) {
            timed.add(o.key);
            lags.push(o.at % TICK);
          }
        }
        if (n > 0) Object.assign(e, { lastSeen: asked, objects: n });
        else if (e.erasedAt > 0 && asked > e.erasedAt && e.lastSeen > 0) {
          e.goneAt = asked;
          say(`${e.what}: erased ${live(e.erasedAt % TICK)} into an interval, out of every object ${live(asked - e.erasedAt)} later`);
          void everyMoment(e).then(() => say(`${e.what}: ${String(e.possible)} moments could still be restored; ${String(e.broughtBack)} brought it back`));
        }
      } catch (err) {
        say(`  a look failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    await sleep(500);
  }
}

let calls = 0;
const tool = (storeId: string, name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> =>
  r.app.tenants.withTenant(storeId, {}, (t, server) =>
    t.serial(async () => ((await server.handle({ jsonrpc: "2.0", id: ++calls, method: "tools/call", params: { name, arguments: args } })) as unknown as { result: { structuredContent: Record<string, unknown> } }).result.structuredContent),
  );
/** Letters few words share: the objects are compressed, and a run found earlier in a page isn't spelled out again. */
const newMark = (): string => Array.from(randomBytes(20), (b) => "bcdfghjklmnpqrstvwxz0123456789"[b % 30]).join("");
interface Person {
  email: string;
  browser: Browser;
  storeId: string;
}
async function person(email: string): Promise<Person> {
  const browser = new Browser(r.origin);
  await signInByLink(r, browser, email, r.app.accounts.createInvite().code, "/account");
  const storeId = r.app.accounts.person(r.app.accounts.personByIdentity("email", email)!)!.storeId!;
  stores.push(storeId);
  return { email, browser, storeId };
}
const fileOf = (id: string): string => join(tenantDir(r.app.tenants.root, id), "store", DATABASE_FILE);
/** What the server's own configuration says of one database: where its replica is, and its key file. */
function replicaOf(db: string): { prefix: string; keyFile: string } {
  const part = readFileSync(configPath, "utf8").split("\n  - path: ").find((p) => p.startsWith(JSON.stringify(db))) ?? assert.fail("the database is in the configuration");
  return { prefix: `${JSON.parse(/\n {6}path: (.*)/.exec(part)![1]!) as string}/`, keyFile: JSON.parse(/sse-customer-key-path: (.*)/.exec(part)![1]!) as string };
}
const track = (what: string, mark: string, db: string): Erase => {
  const e: Erase = { what, mark, db, ...replicaOf(db), erasedAt: 0, lastSeen: 0, objects: 0, goneAt: 0, possible: 0, broughtBack: 0 };
  erases.push(e);
  return e;
};
const salts = (db: string): string => {
  const head = Buffer.alloc(32);
  const fd = openSync(`${db}-wal`, "r");
  readSync(fd, head, 0, 32, 0);
  closeSync(fd);
  return head.subarray(16, 24).toString("hex");
};

async function run(): Promise<void> {
  await r.app.start();
  r.app.tenants.startSweeping(1_000);
  const control = join(DIR, "server", "data", "control", "accounts.sqlite");

  // ── saved ──
  // The second memory is saved, deleted and erased between two snapshots (as rows erased at once are): it is in no snapshot
  // at all, only in the small files, which is where erased words stayed for good before 2027-01-01.
  const memories: { p: Person; id: string; e: Erase }[] = [];
  const keep = async (m: (typeof memories)[number]): Promise<void> => {
    const session = String((await tool(m.p.storeId, "wake", {}))["session"]);
    m.id = String((await tool(m.p.storeId, "remember", { session, text: `The code for the garden shed is ${m.e.mark}.`, title: "The shed's code" }))["id"]);
  };
  for (const which of ["first", "second"]) {
    const p = await person(`${which}@example.com`);
    const session = String((await tool(p.storeId, "wake", {}))["session"]);
    for (let i = 0; i < 4; i++) await tool(p.storeId, "remember", { session, text: `An ordinary note ${String(i)}: the walk by the canal took ${String(20 + i)} minutes.` });
    memories.push({ p, id: "", e: track(`the ${which} memory`, newMark(), fileOf(p.storeId)) });
    if (which === "first") await keep(memories[0]!);
  }
  const accounts: { p: Person; e: Erase }[] = [];
  for (const which of ["first", "second"]) {
    const mark = newMark();
    accounts.push({ p: await person(`${mark}@example.com`), e: track(`the ${which} account's address`, mark, control) });
  }
  const busy = await person("busy@example.com");
  const watched = watch();

  // ── past a snapshot, so the others are in a full copy too; and shown to be findable both ways ──
  const findable = async (e: Erase): Promise<void> => {
    let found = false;
    const ok = await restored(e.db, null, (file) => void (found = readFileSync(file).includes(e.mark)));
    if (!ok || !found || e.objects === 0) problem(`${e.what} should be in the bucket before its erase (restored: ${String(ok)}, in it: ${String(found)}, objects: ${String(e.objects)})`);
  };
  await sleep(TICK - (Date.now() % TICK) + TICK / 4);
  for (const e of erases) if (e !== memories[1]!.e) await findable(e);

  // ── erased: the memories and the first account before the next snapshot, the second account just after it ──
  const t0 = Math.ceil(Date.now() / TICK) * TICK;
  const at = (ticks: number): Promise<void> => sleep(t0 + ticks * TICK - Date.now());
  const drop = async (m: (typeof memories)[number]): Promise<void> => {
    const session = String((await tool(m.p.storeId, "wake", {}))["session"]);
    await tool(m.p.storeId, "recall", { session, ids: [m.id] });
    assert.equal((await tool(m.p.storeId, "delete_memory", { session, id: m.id }))["ok"], true, "the delete is taken");
  };
  const leave = async (a: (typeof accounts)[number]): Promise<void> => {
    const page = await (await a.p.browser.go("/account")).text();
    const done = await a.p.browser.form("/account/delete", { csrf: csrfOf(page), when: "now", confirm: a.p.email });
    assert.equal(done.status, 200, "the account's delete is taken");
    a.e.erasedAt = Date.now();
  };
  void (async () => {
    for (const m of memories) {
      const due = (): number | null => openedDue(m.p.storeId);
      while (due() === null) await sleep(100);
      while (due() !== null) await sleep(100);
      m.e.erasedAt = Date.now();
    }
  })();
  // How far back a restore reaches, right after and right before each snapshot from here on: 5 hours, always.
  const reach: { phase: number; ok: boolean }[] = [];
  const reaching = (async () => {
    for (let t = 1; t <= 4; t++) {
      for (const phase of [0.04, 0.93]) {
        await at(t + phase);
        let ok = false;
        for (let go = 0; !ok && go < 3; go++) ok = await restored(control, Date.now() - 5 * HOUR, () => undefined);
        reach.push({ phase, ok });
      }
    }
  })();
  await at(0.2);
  await drop(memories[0]!);
  await at(0.3);
  await keep(memories[1]!);
  await at(0.5);
  await findable(memories[1]!.e);
  await drop(memories[1]!);
  say(`before the erases: each is in the bucket (${erases.map((e) => String(e.objects)).join(", ")} objects) and a restore brings it back`);
  // The clock put forward by the day both are held.
  forward += 24 * 3_600_000;
  await at(0.95);
  await leave(accounts[0]!);
  await at(1.1);
  await leave(accounts[1]!);
  // By the rule the last is out 18 hours after its erase: three intervals. Looked for until well after.
  const until = t0 + 5.5 * TICK;
  while (Date.now() < until && !erases.every((e) => e.goneAt > 0)) await sleep(250);
  await reaching;
  for (const e of erases) {
    if (e.erasedAt === 0) problem(`${e.what} was never erased`);
    else if (e.goneAt === 0) problem(`${e.what}: still in ${String(e.objects)} objects ${live(Date.now() - e.erasedAt)} after its erase`);
  }
  // The restores of every moment run on by themselves: waited for through their counts holding still.
  for (let last = -1; last !== outs; await sleep(5_000)) last = outs;
  watching = false;
  await watched;
  for (const e of erases) if (e.goneAt > 0 && (e.broughtBack > 0 || e.possible === 0)) problem(`${e.what}: ${String(e.broughtBack)} of ${String(e.possible)} moments brought it back`);
  const took = erases.filter((e) => e.goneAt > 0).map((e) => e.goneAt - e.erasedAt);
  say(`longest from an erase to out of the bucket: ${took.length === 0 ? "-" : live(Math.max(...took))} (the rule says 18 h and the bucket's own delay)`);
  say(`snapshots at their hour: ${String(lags.length)} dated ${lags.length === 0 ? "-" : `${(Math.min(...lags) / 1000).toFixed(1)} to ${(Math.max(...lags) / 1000).toFixed(1)} s (real) after it`}; live this has to stay far under an hour`);
  say(`a restore to 5 hours ago, right after and right before a snapshot: ${String(reach.filter((x) => x.ok).length)} of ${String(reach.length)} worked`);
  if (reach.some((x) => !x.ok)) problem("a restore to 5 hours ago found nothing");

  // ── Litestream away while a write-ahead file began again ──
  const file = fileOf(busy.storeId);
  const session = String((await tool(busy.storeId, "wake", {}))["session"]);
  // At the live pace from here: how far Litestream has read when it stops is what this is about.
  realLitestream({ dir: DIR, replicas: "", real: LITESTREAM });
  await sidecar.reload();
  const note = async (i: number): Promise<void> => void (await tool(busy.storeId, "remember", { session, text: `Walk ${String(i)} by the canal: ${randomBytes(900).toString("base64")}` }));
  for (let i = 0; i < 20; i++) await note(i);
  await sleep(5_000);
  await sidecar.stop();
  const before = salts(file);
  let i = 20;
  while (salts(file) === before && i < 400) await note(i++);
  await note(i++);
  if (salts(file) === before) problem("the write-ahead file never began again: this part shows nothing");
  await sidecar.reload();
  const { prefix } = replicaOf(file);
  let same = "";
  for (let still = 0; still < 4; ) {
    await sleep(2_000);
    const now = (await list(prefix)).map((o) => o.key).sort().join();
    still = now === same ? still + 1 : 0;
    same = now;
  }
  let verdict = "the restore failed";
  await restored(file, null, (out) => {
    const back = openDb(out);
    const here = openDb(file);
    try {
      const ok = back.get<{ ok: string }>("SELECT integrity_check AS ok FROM pragma_integrity_check")!.ok;
      const n = (db: typeof back): number => db.get<{ n: number }>("SELECT COUNT(*) AS n FROM memories")!.n;
      verdict = ok !== "ok" ? `integrity_check: ${ok}` : n(back) !== n(here) ? `${String(n(back))} memories in the bucket, ${String(n(here))} here` : "";
    } finally {
      back.close();
      here.close();
    }
    if (verdict === "" && databaseDigest(out) !== databaseDigest(file)) verdict = "the rows differ";
  });
  if (verdict !== "") problem(`after a restart of Litestream that missed ${String(i - 20)} saves: ${verdict}`);
  else say(`Litestream stopped, ${String(i - 20)} saves, its place in the write-ahead file gone, started again: a restore equals the store, row for row`);
}
function openedDue(storeId: string): number | null {
  const db = openDb(join(DIR, "server", "data", "control", "accounts.sqlite"));
  try {
    return db.get<{ due: number | null }>("SELECT removal_due_at AS due FROM stores WHERE id = ?", storeId)?.due ?? null;
  } finally {
    db.close();
  }
}

try {
  await run();
} catch (err) {
  problem(err instanceof Error ? (err.stack ?? err.message).split("\n").slice(0, 4).join(" / ") : String(err));
} finally {
  watching = false;
  await r.close().catch(() => undefined);
  await sidecar.stop().catch(() => undefined);
  // Only what this run made: its own stores, and the control part of a bucket that was empty when it began.
  const mine = (key: string): boolean => /^(control\/|keys\/control\.)/.test(key) || stores.some((id) => key.startsWith(`tenants/${id}/`) || key.startsWith(`keys/${id}.`) || key === `deleted/${id}`);
  const all = (await list("")).map((o) => o.key);
  for (const key of all.filter(mine)) await objects.delete(key);
  const left = (await list("")).length;
  if (left > 0) problem(`${String(left)} objects left in the bucket that this run didn't make: not touched`);
  else say(`the bucket is empty again (${String(all.length)} objects deleted)`);
}
say(problems === 0 ? "ALL PASSED" : `${String(problems)} FAILED`);
process.exit(problems === 0 ? 0 : 1);
