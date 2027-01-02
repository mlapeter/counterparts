/**
 * HOW LONG THE BACKUP KEEPS ERASED WORDS: the hosted server as it runs, the real Litestream on the server's own
 * generated configuration, and every time divided by the same number (12 hours become `--tick` seconds).
 *
 *   node --import ./src/adapters/node-hooks.mjs hosted/scripts/backup-let-go.ts \
 *     --litestream <the 0.5.17 program> --dir <an empty folder> [--what stores|emails] [--count 12] [--over 1] [--tick 24] [--ticks 5] [--snapshot 12h/12h]
 *
 *   stores   People sign up, each has one memory saved and deleted in chat (every other one in the same conversation), and the server's own timer erases it a day
 *            later, each at its own moment of a snapshot interval. Then nobody comes back.
 *   emails   People sign up (every other one only just before) and delete their account at once, each at its own moment of
 *            an interval. What is looked for is their address, in the control databases' backups.
 *
 *   --over n          the people's moments go across n intervals, not one
 *   --snapshot i/r    another snapshot interval and retention than the server's, to time a setting before it ships
 *
 * Printed, per person: how long after the erase the last backup file with the words in it went, in hours as they'd be
 * live; `STILL THERE` when one was left at the end, and then whether a restore gives the words back.
 *
 * Invented people, file replicas in `--dir`, no network. Nothing is removed from `--dir` (a few tens of MB).
 */
import { spawn, spawnSync } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

import { openDb } from "../../src/core/store/db.js";
import { LitestreamSidecar, SNAPSHOT_HOURS } from "../src/backup.js";
import { memoryObjectStore } from "../src/egress.js";
import { realLitestream } from "../test/fixtures/litestream-real.js";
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
const TICKS = Number(arg("ticks", "5"));
if (!existsSync(LITESTREAM) || arg("dir", "") === "" || !["stores", "emails"].includes(WHAT)) {
  process.stderr.write("usage: backup-let-go.ts --litestream <program> --dir <empty folder> [--what stores|emails] [--count n] [--tick seconds] [--ticks n]\n");
  process.exit(2);
}
mkdirSync(DIR, { recursive: true });
if (readdirSync(DIR).length > 0) {
  process.stderr.write("--dir must be empty\n");
  process.exit(2);
}

/** How many times faster than live. */
const FASTER = (SNAPSHOT_HOURS * 3_600_000) / TICK;
const HOUR = 3_600_000 / FASTER;
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, Math.max(0, ms)));
const began = Date.now();
/** The server's clock: live time, running `FASTER`. */
const clock = (): number => began + (Date.now() - began) * FASTER;
const replicas = join(DIR, "replicas");

/** Every backup file under `dir` that holds `mark`. A file never changes once written, so each is read once. */
const seen = new Map<string, Set<string>>();
const marks: string[] = [];
function filesWith(dir: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  if (!existsSync(dir)) return out;
  for (const rel of readdirSync(dir, { recursive: true }) as string[]) {
    if (!rel.endsWith(".ltx")) continue;
    const file = join(dir, rel);
    try {
      const s = statSync(file);
      const key = `${file}|${String(s.size)}|${String(s.mtimeMs)}|${String(marks.length)}`;
      let has = seen.get(key);
      if (has === undefined) {
        const body = readFileSync(file);
        seen.set(key, (has = new Set(marks.filter((m) => body.includes(m)))));
      }
      for (const m of has) out.set(m, [...(out.get(m) ?? []), rel]);
    } catch {
      /* gone between the list and the read */
    }
  }
  return out;
}

let child: ChildProcess | null = null;
// This run stopped short leaves no Litestream behind.
process.on("exit", () => child?.kill("SIGKILL"));
const sidecar = new LitestreamSidecar({
  spawnFn: (cmd, args, env) => (child = spawn(cmd, args, { stdio: ["ignore", "ignore", "inherit"], env })),
  binary: realLitestream({ dir: DIR, replicas, real: LITESTREAM, faster: FASTER, snapshot: SNAPSHOT }),
  configPath: join(DIR, "server", "data", "litestream.yml"),
  env: { PATH: process.env["PATH"] ?? "/usr/bin:/bin" },
  onEvent: (name, code) => (name === "sidecar.kill" || name === "sidecar.backoff" || name === "sidecar.launch.failed" ? process.stderr.write(`${name} ${code ?? ""}\n`) : undefined),
});
const events = new Map<string, number>();
const r = await rig(join(DIR, "server"), {
  now: clock,
  storeClock: clock,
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
  marks.push(mark);
  const email = WHAT === "emails" ? `${mark}@example.com` : `person${String(i)}@example.com`;
  const p: Person = { mark, email, browser: new Browser(r.origin), storeId: "", erasedAt: null, lastSeen: 0, files: [], memory: "" };
  people.push(p);
  if (WHAT === "stores" || i % 2 === 0) await signUp(p);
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

/** When each store's erase falls due, as the control database says while it waits. */
const due = new Map<string, number>();

// One person's moment after another, across one whole interval.
const first = Math.ceil(Date.now() / TICK) * TICK;
const watching = (async (): Promise<void> => {
  const end = first + OVER * TICK + (WHAT === "stores" ? 24 * HOUR : 0) + TICKS * TICK;
  while (Date.now() < end) {
    for (const p of people) if (WHAT === "stores" && p.erasedAt === null && erasedNow(p)) p.erasedAt = Date.now();
    const at = Date.now();
    const found = filesWith(replicas);
    for (const p of people) {
      p.files = found.get(p.mark) ?? [];
      if (p.files.length > 0) p.lastSeen = at;
    }
    await sleep(100);
  }
})();
function erasedNow(p: Person): boolean {
  const at = r.app.accounts.removalDueAt(p.storeId);
  if (at !== null) due.set(p.storeId, at);
  return at === null && due.has(p.storeId);
}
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
await watching;
await r.close();

const live = (ms: number): string => `${(ms / HOUR).toFixed(1)} h`;
let left = 0;
for (const p of people) {
  const phase = p.erasedAt === null ? "?" : live(p.erasedAt % TICK);
  const where = WHAT === "stores" ? p.storeId.slice(0, 6) : "address";
  if (p.erasedAt === null || p.lastSeen === 0) process.stdout.write(`${where}  ${p.erasedAt === null ? "never erased" : "never seen in the backup: this run can't say"}\n`);
  else if (p.files.length === 0) process.stdout.write(`${where}  erased ${phase} into an interval; gone from the backup ${live(Math.max(0, p.lastSeen - p.erasedAt))} later\n`);
  else {
    left += 1;
    let back = "";
    if (WHAT === "stores") {
      // The newest moment the words can be had from, asked of Litestream as anyone with the backup could.
      const txid = p.files.map((f) => /-([0-9a-f]{16})\.ltx$/.exec(f)![1]!).sort().at(-1)!;
      const out = join(DIR, `back-${where}.sqlite`);
      const got = spawnSync(LITESTREAM, ["restore", "-o", out, "-txid", txid, `file://${join(replicas, "tenants", p.storeId)}`], { encoding: "utf8" });
      if (got.status === 0) {
        const db = openDb(out);
        back = `; a restore to that point gives the words back: ${String(JSON.stringify(db.all("SELECT * FROM memories")).includes(p.mark))}`;
        db.close();
      } else back = `; restore said ${got.stderr.trim().split("\n").at(-1) ?? ""}`;
    }
    process.stdout.write(`${where}  erased ${phase} into an interval; STILL THERE ${live(Date.now() - p.erasedAt)} later, in ${p.files.map((f) => f.split("/").slice(-2).join("/")).join(" ")}${back}\n`);
  }
}
const gone = people.filter((p) => p.erasedAt !== null && p.files.length === 0).map((p) => Math.max(0, p.lastSeen - p.erasedAt!));
process.stdout.write(`${WHAT}: ${String(people.length)}, gone ${String(gone.length)}, longest ${gone.length === 0 ? "-" : live(Math.max(...gone))}, still there ${String(left)}. Events: ${JSON.stringify(Object.fromEntries(events))}\n`);
