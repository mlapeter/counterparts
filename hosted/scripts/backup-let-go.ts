/**
 * HOW LONG THE BACKUP KEEPS ERASED WORDS: the hosted server as it runs, the real Litestream on the server's own
 * generated configuration, and every time divided by the same number (12 hours become `--tick` seconds).
 *
 *   node --import ./src/adapters/node-hooks.mjs hosted/scripts/backup-let-go.ts \
 *     --litestream <the 0.5.17 program> --dir <an empty folder> [--what stores|emails] [--count 12] [--over 1] [--tick 24] [--ticks 5] [--snapshot 12h/12h] [--late h] [--reach]
 *
 *   stores   People sign up, each has one memory saved and deleted in chat (every other one in the same conversation), and the server's own timer erases it a day
 *            later, each at its own moment of a snapshot interval. Then nobody comes back.
 *   emails   People sign up (every other one only just before) and delete their account at once, each at its own moment of
 *            an interval. What is looked for is their address, in the control databases' backups.
 *
 *   --over n          the people's moments go across n intervals, not one
 *   --late h          every third snapshot is taken h hours late (Litestream held still for it)
 *   --reach           in the same run, how far back a restore really reaches: the control database asked for at ever
 *                     later moments until one restores, over and over; the nearest and the farthest are printed
 *   --snapshot i/r    another snapshot interval and retention than the server's, to time a setting before it ships
 *
 * Printed, per person: how long after the erase the last backup file with the words in it went, in hours as they'd be
 * live; `STILL THERE` when one was left at the end.
 *
 * Invented people, file replicas in `--dir`, no network. Nothing is removed from `--dir` (a few tens of MB).
 */
import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";

import { LitestreamSidecar, SNAPSHOT_HOURS } from "../src/backup.js";
import { memoryObjectStore } from "../src/egress.js";
import { holds, realLitestream } from "../test/fixtures/litestream-real.js";
import { RECOVERY } from "../test/helpers.js";
import { Browser, csrfOf, rig, signInByLink } from "../test/oauth-rig.js";
import { EnvKeyWrapper } from "../src/keys.js";

const arg = (name: string, or: string): string => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? or : (process.argv[i + 1] ?? or);
};
const LITESTREAM = arg("litestream", process.env["LITESTREAM_REAL"] ?? "");
const DIR = resolve(arg("dir", ""));
const WHAT = arg("what", "stores");
const COUNT = Number(arg("count", "12"));
const TICK = Number(arg("tick", "24")) * 1000;
const OVER = Number(arg("over", "1"));
const SNAPSHOT = arg("snapshot", "");
const LATE = Number(arg("late", "0"));
const REACH = process.argv.includes("--reach");
const TICKS = Number(arg("ticks", "5"));
if (isMainThread) {
  if (!existsSync(LITESTREAM) || arg("dir", "") === "" || !["stores", "emails"].includes(WHAT)) {
    process.stderr.write("usage: backup-let-go.ts --litestream <program> --dir <empty folder> [--what stores|emails] [--count n] [--over n] [--tick seconds] [--ticks n] [--snapshot 12h/12h]\n");
    process.exit(2);
  }
  mkdirSync(DIR, { recursive: true });
  if (readdirSync(DIR).length > 0) {
    process.stderr.write("--dir must be empty\n");
    process.exit(2);
  }
}

/** How many times faster than live: one snapshot interval is one tick. */
const FASTER = ((SNAPSHOT === "" ? SNAPSHOT_HOURS : Number.parseInt(SNAPSHOT, 10)) * 3_600_000) / TICK;
const HOUR = 3_600_000 / FASTER;
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, Math.max(0, ms)));
const began = Date.now();
/** The server's clock: live time, running `FASTER`. */
const clock = (at = Date.now()): number => began + (at - began) * FASTER;
const replicas = join(DIR, "replicas");
/** Real ms as live hours. */
const live = (ms: number): string => `${(ms / HOUR).toFixed(1)} h`;

/**
 * WATCHED FROM A THREAD OF ITS OWN: an erase can hold the server's one loop for seconds. Every backup file that holds a
 * person's mark is noted at each look (a file never changes once written, so each is read once), and so is when each
 * store's erase went from due to done in the control database.
 */
interface Seen {
  /** By mark: the last look that found it in a file, and the files. */
  marks: Record<string, { at: number; files: string[] }>;
  /** By store: the first look that found its erase no longer due. */
  erased: Record<string, number>;
}
if (!isMainThread) {
  const { replicas, accounts, marks } = workerData as { replicas: string; accounts: string; marks: string[] };
  const out: Seen = { marks: {}, erased: {} };
  const read = new Map<string, string[]>();
  const due = new Set<string>();
  const db = new DatabaseSync(accounts, { readOnly: true });
  db.exec("PRAGMA busy_timeout = 2000");
  const rows = db.prepare("SELECT id, removal_due_at AS due FROM stores");
  const look = (): void => {
    for (const { id, due: at } of rows.all() as { id: string; due: number | null }[]) {
      if (at !== null) due.add(id);
      else if (due.delete(id)) out.erased[id] = Date.now();
    }
    const at = Date.now();
    const files = new Map<string, string[]>();
    for (const rel of existsSync(replicas) ? (readdirSync(replicas, { recursive: true }) as string[]) : []) {
      if (!rel.endsWith(".ltx")) continue;
      try {
        const s = statSync(join(replicas, rel));
        const key = `${rel}|${String(s.size)}|${String(s.mtimeMs)}`;
        let has = read.get(key);
        if (has === undefined) {
          const body = readFileSync(join(replicas, rel));
          read.set(key, (has = marks.filter((m) => holds(body, m))));
        }
        for (const m of has) files.set(m, [...(files.get(m) ?? []), rel]);
      } catch {
        /* gone between the list and the read */
      }
    }
    for (const m of marks) {
      const now = files.get(m);
      if (now !== undefined) out.marks[m] = { at, files: now };
      else if (out.marks[m] !== undefined) out.marks[m].files = [];
    }
    parentPort!.postMessage(out);
  };
  setInterval(look, 100);
} else await main();

async function main(): Promise<void> {
  let child: ChildProcess | null = null;
  // This run stopped short leaves no Litestream behind.
  process.on("exit", () => child?.kill("SIGKILL"));
  for (const sig of ["SIGTERM", "SIGINT", "SIGHUP"] as const) process.on(sig, () => process.exit(1));
  const sidecar = new LitestreamSidecar({
    spawnFn: (cmd, args, env) => (child = spawn(cmd, args, { stdio: ["ignore", "ignore", "inherit"], env })),
    binary: realLitestream({ dir: DIR, replicas, real: LITESTREAM, faster: FASTER, snapshot: SNAPSHOT }),
    configPath: join(DIR, "server", "data", "litestream.yml"),
    env: { PATH: process.env["PATH"] ?? "/usr/bin:/bin" },
    onEvent: (name, code) => (name === "sidecar.kill" || name === "sidecar.backoff" || name === "sidecar.launch.failed" ? process.stderr.write(`${name} ${code ?? ""}\n`) : undefined),
  });
  const events = new Map<string, number>();
  const r = await rig(join(DIR, "server"), {
    now: () => clock(),
    storeClock: () => clock(),
    finishEveryMs: Math.round((10 * 60_000) / FASTER),
    uploadsEveryMs: Math.round((10 * 60_000) / FASTER),
    onEvent: (name) => void events.set(name, (events.get(name) ?? 0) + 1),
    backup: { wrapper: new EnvKeyWrapper(new Map([["v1", randomBytes(32)]]), "v1"), sealer: RECOVERY.sealer, objects: memoryObjectStore(), bucket: "local", endpoint: "https://local.invalid", sidecar },
  });
  await r.app.start();
  // As `main.ts` has it: a store nobody uses is closed.
  r.app.tenants.startSweeping(Math.max(20, Math.round(60_000 / FASTER)));

  interface Person {
    mark: string;
    email: string;
    browser: Browser;
    storeId: string;
    /** When the server erased it (real ms), and the last moment a backup file held the words. */
    erasedAt: number | null;
    lastSeen: number;
    files: string[];
    memory: string;
  }
  const people: Person[] = [];
  const signUp = async (p: Person): Promise<void> => {
    await signInByLink(r, p.browser, p.email, r.app.accounts.createInvite().code, "/account");
    p.storeId = r.app.accounts.person(r.app.accounts.personByIdentity("email", p.email)!)!.storeId!;
  };
  for (let i = 0; i < COUNT; i++) {
    // Letters few words share: the backup's files are compressed (LZ4), and a run found earlier in a page isn't spelled out again.
    const mark = Array.from(randomBytes(20), (b) => "bcdfghjklmnpqrstvwxz0123456789"[b % 30]).join("");
    const email = WHAT === "emails" ? `${mark}@example.com` : `person${String(i)}@example.com`;
    const p: Person = { mark, email, browser: new Browser(r.origin), storeId: "", erasedAt: null, lastSeen: 0, files: [], memory: "" };
    people.push(p);
    // An hour between batches: 20 sign-in links an address an hour is the server's limit.
    if (i > 0 && i % 15 === 0) await sleep(1.1 * HOUR);
    if (WHAT === "stores" || i % 2 === 0) await signUp(p);
  }
  let seen: Seen = { marks: {}, erased: {} };
  const watcher = new Worker(new URL(import.meta.url), { workerData: { replicas, accounts: join(DIR, "server", "data", "control", "accounts.sqlite"), marks: people.map((p) => p.mark) } });
  watcher.on("message", (m: Seen) => (seen = m));
  const end = (): number => first + OVER * TICK + (WHAT === "stores" ? 24 * HOUR : 0) + TICKS * TICK;
  if (LATE > 0) {
    void (async () => {
      for (let t = Math.ceil(Date.now() / TICK); ; t++) {
        await sleep(t * TICK - 50 - Date.now());
        if (t % 3 !== 0) continue;
        const held = child as ChildProcess | null;
        held?.kill("SIGSTOP");
        await sleep(LATE * HOUR);
        held?.kill("SIGCONT");
      }
    })();
  }
  /** Each look at how far back a restore reaches, in real ms, with the moment it was asked at. */
  const reaches: { at: number; back: number; held: string }[] = [];
  let wrong = 0;
  if (REACH) {
    void (async () => {
      const db = join(replicas, "control", "accounts.sqlite");
      const out = join(DIR, "reach.sqlite");
      // From the third interval on: before that there is no older snapshot to lose.
      await sleep(began + 3 * TICK - Date.now());
      for (;;) {
        const at = Date.now();
        const held = readdirSync(join(db, "ltx", "9"))
          .filter((f) => f.endsWith(".ltx"))
          .map((f) => live(at - (statSync(join(db, "ltx", "9", f), { throwIfNoEntry: false })?.mtimeMs ?? at)))
          .join(", ");
        for (let back = 2.5 * TICK; back > 0; back -= TICK / 24) {
          for (const f of [out, `${out}-wal`, `${out}-shm`, `${out}.tmp`]) rmSync(f, { force: true });
          // Litestream tidies its small files many times a second at this speed: a restore can lose one it had just listed.
          let code = 1;
          for (let go = 0; code !== 0 && go < 4; go++) {
            code = await new Promise<number>((done) => {
              const c = spawn(LITESTREAM, ["restore", "-o", out, "-timestamp", new Date(at - back).toISOString(), `file://${db}`], { stdio: "ignore" });
              c.once("exit", (x) => done(x ?? 1));
              c.once("error", () => done(1));
            });
          }
          if (code !== 0) continue;
          // It is that moment's: nothing in it is later.
          const got = new DatabaseSync(out, { readOnly: true });
          const last = (got.prepare("SELECT MAX(at) AS at FROM audit").get() as { at: number | null }).at;
          got.close();
          if (last !== null && last > clock(at - back + 1_000)) wrong += 1;
          reaches.push({ at, back, held });
          break;
        }
        await sleep(20);
      }
    })();
  }
  let n = 0;
  const tool = (storeId: string, name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> =>
    r.app.tenants.withTenant(storeId, {}, (t, server) =>
      t.serial(async () => {
        const a = (await server.handle({ jsonrpc: "2.0", id: ++n, method: "tools/call", params: { name, arguments: args } })) as unknown as { result: { structuredContent: Record<string, unknown> } };
        return a.result.structuredContent;
      }),
    );
  const save = async (p: Person): Promise<void> => {
    const session = String((await tool(p.storeId, "wake", {}))["session"]);
    p.memory = String((await tool(p.storeId, "remember", { session, text: `The code for the garden shed is ${p.mark}.`, title: "The shed's code" }))["id"]);
  };
  if (WHAT === "stores") {
    for (const [i, p] of people.entries()) {
      const session = String((await tool(p.storeId, "wake", {}))["session"]);
      for (let k = 0; k < 5; k++) await tool(p.storeId, "remember", { session, text: `An ordinary note ${String(k)}: the walk by the canal took ${String(20 + k)} minutes.` });
      // Every other one is saved only in the conversation that deletes it.
      if (i % 2 === 0) await save(p);
    }
  }
  // Past one snapshot, so the words are in a full copy as well as in the small files.
  await sleep(TICK - (Date.now() % TICK) + TICK / 3);

  // One person's moment after another, across one whole interval.
  const first = Math.ceil(Date.now() / TICK) * TICK;
  for (const [i, p] of people.entries()) {
    await sleep(first + ((i + 0.5) / COUNT) * OVER * TICK - Date.now());
    if (WHAT === "stores") {
      if (p.memory === "") await save(p);
      const session = String((await tool(p.storeId, "wake", {}))["session"]);
      await tool(p.storeId, "recall", { session, ids: [p.memory] });
      const said = await tool(p.storeId, "delete_memory", { session, id: p.memory });
      if (said["ok"] !== true) throw new Error(`the delete was refused: ${JSON.stringify(said)}`);
    } else {
      if (p.storeId === "") {
        await signUp(p);
        // Long enough for the address to be in a backup file of its own.
        await sleep(400);
      }
      const page = await (await p.browser.go("/account")).text();
      const done = await p.browser.form("/account/delete", { csrf: csrfOf(page), when: "now", confirm: p.email });
      if (done.status !== 200) throw new Error(`the account delete answered ${String(done.status)}`);
      p.erasedAt = Date.now();
    }
  }
  await sleep(end() - Date.now());
  await watcher.terminate();
  for (const p of people) {
    const m = seen.marks[p.mark];
    if (m !== undefined) Object.assign(p, { lastSeen: m.at, files: m.files });
    if (WHAT === "stores") p.erasedAt = seen.erased[p.storeId] ?? null;
  }
  await r.close();

  let left = 0;
  for (const p of people) {
    const phase = p.erasedAt === null ? "?" : live(p.erasedAt % TICK);
    const where = WHAT === "stores" ? p.storeId.slice(0, 6) : "address";
    if (p.erasedAt === null || p.lastSeen === 0) process.stdout.write(`${where}  ${p.erasedAt === null ? "never erased" : "never seen in the backup: this run can't say"}\n`);
    else if (p.files.length === 0) process.stdout.write(`${where}  erased ${phase} into an interval; gone from the backup ${live(Math.max(0, p.lastSeen - p.erasedAt))} later\n`);
    else {
      left += 1;
      process.stdout.write(`${where}  erased ${phase} into an interval; STILL THERE ${live(Date.now() - p.erasedAt)} later, in ${p.files.map((f) => f.split("/").slice(-2).join("/")).join(" ")}\n`);
    }
  }
  const gone = people.filter((p) => p.erasedAt !== null && p.lastSeen > 0 && p.files.length === 0).map((p) => Math.max(0, p.lastSeen - p.erasedAt!));
  process.stdout.write(`${WHAT}: ${String(people.length)}, gone ${String(gone.length)}, longest ${gone.length === 0 ? "-" : live(Math.max(...gone))}, still there ${String(left)}. Events: ${JSON.stringify(Object.fromEntries(events))}\n`);
  if (REACH && reaches.length > 0) {
    const nearest = reaches.reduce((a, b) => (b.back < a.back ? b : a));
    const back = reaches.map((x) => x.back);
    process.stdout.write(`reach: ${String(reaches.length)} looks; a restore reached back at least ${live(Math.min(...back))} (asked ${live(nearest.at % TICK)} into an interval, with snapshots aged ${nearest.held}), at most ${live(Math.max(...back))}; ${String(wrong)} gave a later moment than asked\n`);
  }
  process.exit(0);
}
