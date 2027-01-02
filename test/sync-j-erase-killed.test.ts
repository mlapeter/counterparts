/**
 * AN ERASE WHOSE PROCESS IS KILLED, WITH SYNC ON (2027-01-01): at each step, a real process with SIGKILL, and then the
 * next worker's turn finishes it. The words leave every file, the other computer is told once, nothing says the erase is
 * complete while the words are still there, and an undo works until the erase has taken the memory up, and never after.
 *
 * Through the doors: the chat's `remember` remove and undo, the worker's own run, the console's `remove --confirm`. The
 * steps are found by what reaches the database, not by any name in `core/sync/deletes.ts`.
 *
 * `ERASE_KILLED_AT_EACH=1` kills it before every single statement instead, which takes some minutes: by hand.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { runOnce } from "../src/adapters/claude-code/bin/runner.js";
import { sweepHeldRemovals } from "../src/adapters/cli/removal.js";
import { syncRound } from "../src/adapters/sync/round.js";
import { FakeLog } from "../src/core/sync/fake-log.js";
import type { AccountLog } from "../src/core/sync/log.js";
import type { AnyAction } from "../src/core/sync/types.js";
import { computer } from "./sync-d-fixture.js";
import type { Computer } from "./sync-d-fixture.js";

const NOON = Date.UTC(2026, 11, 1, 12);
const HOUR = 3_600_000;
const WORDS = "Odile keeps the spare greenhouse key under the blue watering can.";
const MARK = "blue watering can";
const OTHER = "Odile repaints the garden gate every third spring.";
const HERE = join(import.meta.dir, "..");

/** The step; whether the erase has taken the memory up by then (no undo from there on), and whether it has gone dark. */
const STEPS = {
  "before it takes the memory up": { taken: false, dark: false },
  "before it goes dark": { taken: true, dark: false },
  "as it goes dark, before that is kept": { taken: true, dark: false },
  "right after it went dark": { taken: true, dark: true },
  "in the erase, with the row blanked and not kept": { taken: true, dark: true },
  "after the row is blank, before the file is folded": { taken: true, dark: true },
  "after the file is folded, before the record says complete": { taken: true, dark: true },
  "all of it done, before the other computers are told": { taken: true, dark: true },
} as const;
type Step = keyof typeof STEPS;

let root: string;
let log: FakeLog;
let clock: number;
let a: Computer;
let b: Computer;
let id: string;
let other: string;

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "counterparts-sync-j-killed-"));
  clock = NOON;
  log = new FakeLog(() => clock);
  a = await computer(root, "laptop", log, clock);
  b = await computer(root, "desk", log, clock);
  id = String((await a.remember({ text: WORDS }))["id"]);
  other = String((await a.remember({ text: OTHER }))["id"]);
  await rounds();
  expect(b.store.row(id)!.body).toContain(MARK);
});
afterEach(() => {
  for (const c of [a, b]) c.server.counterpart.close();
  rmSync(root, { recursive: true, force: true });
});

function pass(ms: number): void {
  clock = Math.max(clock, a.now, b.now) + ms;
  a.now = b.now = clock;
}
/** The worker's own pass: the erase sweep, with no account of its own here. */
const worker = async (c: Computer): Promise<void> =>
  void (await runOnce({ config: { dataDir: c.dir, injectionBudgetBytes: 9000, snapshots: { daily: false } }, embedder: null, build: null, now: () => c.now } as Parameters<typeof runOnce>[0]));
/** One round with the account, as the worker runs it. */
async function withAccount(c: Computer, sweeps: boolean, account: AccountLog = log): Promise<string | null> {
  return (await syncRound(c.store, () => account, sweeps ? { between: () => void sweepHeldRemovals(c.store) } : {})).stopped;
}
/** The worker's turn: that round, and then its own pass. */
async function turn(c: Computer): Promise<void> {
  expect(await withAccount(c, true)).toBeNull();
  await worker(c);
}
async function rounds(): Promise<void> {
  for (let i = 0; i < 2; i += 1) for (const c of [a, b]) await turn(c);
}
async function inChat(c: Computer, undo = false): Promise<Record<string, unknown>> {
  await c.server.call("recall", undo ? { handle: "deleted" } : { ids: [id] });
  return (await c.server.call("remember", { remove: { id, ...(undo ? { undo: true } : {}) } })).structuredContent["remove"] as Record<string, unknown>;
}
/** Every file of a store that still holds the words. */
function holding(dir: string): string[] {
  return (readdirSync(dir, { recursive: true }) as string[]).filter((f) => statSync(join(dir, f)).isFile() && readFileSync(join(dir, f)).toString("latin1").toLowerCase().includes(MARK)).sort();
}
async function entries(): Promise<AnyAction[]> {
  const page = await log.read((await log.identity()).log, 0, 10_000);
  if (!page.ok) throw new Error(page.reason);
  return page.entries.map((e) => e.action as AnyAction);
}
const erases = async (): Promise<AnyAction[]> => (await entries()).filter((e) => e.kind === "erase");

/** One of the two processes that erase, on the laptop's store, killed at `at` (a step, or before the n-th statement). What it printed if it lived. */
async function killed(what: "worker" | "console", at: Step | number): Promise<{ signal: string | null; out: string }> {
  a.server.counterpart.close();
  const child = join(root, "child.ts");
  await Bun.write(child, `
    import { Database } from "bun:sqlite";
    const at = ${JSON.stringify(at)}, id = ${JSON.stringify(id)}, now = ${String(a.now)}, dir = ${JSON.stringify(a.dir)};
    // The store's own clock too: what its record says is when this runs.
    const started = performance.now();
    Date.now = () => now + Math.round(performance.now() - started);
    const die = () => process.kill(process.pid, "SIGKILL");
    let n = 0, dark = false, kept = false, blank = false, blanked = false, folded = false, armed = false;
    const around = (sql, params, go) => {
      if (!armed) return go();
      const write = !/^\\s*(SELECT|PRAGMA (?!wal_checkpoint)|EXPLAIN)/i.test(sql);
      if (write && n++ === at) die();
      const record = /INSERT[^]*removal_record/i.test(sql);
      const goesDark = record && params.includes("dark") && params.includes(id);
      if (record && params.includes("erasing") && params.includes(id) && at === "before it takes the memory up") die();
      if (goesDark && at === "before it goes dark") die();
      if (record && params.includes("complete") && params.includes(id) && at === "after the file is folded, before the record says complete") die();
      const commit = /^\\s*COMMIT/i.test(sql);
      if (commit && dark && !kept && at === "as it goes dark, before that is kept") die();
      if (/^\\s*VACUUM/i.test(sql) && blanked && at === "after the row is blank, before the file is folded") die();
      const out = go();
      if (goesDark) dark = true;
      else if (commit && dark && !kept) { kept = true; if (at === "right after it went dark") die(); }
      if (kept && /UPDATE memories[^]*body\\s*=\\s*''/i.test(sql)) { blank = true; if (at === "in the erase, with the row blanked and not kept") die(); }
      else if (commit && blank) blanked = true;
      return out;
    };
    const prepare = Database.prototype.prepare;
    Database.prototype.prepare = function (sql, ...p) {
      const st = prepare.call(this, sql, ...p);
      for (const name of ["run", "all", "get"]) {
        const real = st[name].bind(st);
        st[name] = (...q) => around(sql, q.flat(), () => real(...q));
      }
      return st;
    };
    for (const name of ["exec", "run"]) {
      const real = Database.prototype[name];
      Database.prototype[name] = function (sql, ...p) { return around(sql, p.flat(), () => real.call(this, sql, ...p)); };
    }
    const { runOnce } = await import(${JSON.stringify(join(HERE, "src/adapters/claude-code/bin/runner.ts"))});
    const { run } = await import(${JSON.stringify(join(HERE, "src/adapters/cli/index.ts"))});
    const say = (x) => console.log(x);
    armed = true;
    if (${JSON.stringify(what)} === "worker") await runOnce({ config: { dataDir: dir, injectionBudgetBytes: 9000, snapshots: { daily: false } }, embedder: null, build: null, now: () => now });
    else await run(["remove", id, "--confirm", "--dir", dir], { io: { out: say, err: say, prompt: async () => id }, now: () => now });
    if (at === "all of it done, before the other computers are told") die();
    say("lived");
  `);
  const ran = Bun.spawnSync([process.execPath, child], { cwd: HERE, env: { ...process.env, HOME: root, COUNTERPARTS_DATA_DIR: join(root, "never") } });
  const c = await computer(root, "laptop", log, a.now, { keep: true });
  a = c;
  // Windows has no signals: a process ended that way has the exit code 1.
  return { signal: ran.signalCode ?? (process.platform === "win32" && ran.exitCode === 1 ? "SIGKILL" : null), out: ran.stdout.toString() + ran.stderr.toString() };
}

/** Whatever was left: nothing may say it is done while the words are here. */
function claimsNoMoreThanIsSo(said: string): void {
  const inRow = a.store.row(id)!.body !== "";
  if (!inRow && holding(a.dir).length === 0) return;
  expect(a.store.removalRecord(id).map((r) => r.stage)).not.toContain("complete");
  expect(said).not.toContain(`Removed ${id}`);
}

async function goneEverywhereToldOnce(): Promise<void> {
  for (const c of [a, b]) {
    expect({ on: c.name, erased: c.store.isErased(id), body: c.store.row(id)!.body, in: holding(c.dir) }).toEqual({ on: c.name, erased: true, body: "", in: [] });
    expect(c.store.removalRecord(id).filter((r) => r.stage === "complete")).toHaveLength(1);
    expect(c.store.row(other)!.body).toContain("garden gate");
  }
  const told = (await erases()).filter((e) => e.computer === a.store.syncRead((t) => t.computer()));
  expect(told).toHaveLength(1);
  expect(JSON.stringify(await entries()).toLowerCase()).not.toContain(MARK);
}

const each = process.env["ERASE_KILLED_AT_EACH"] === "1";
const limit = each ? 30 * 60_000 : 60_000;

describe.skipIf(each)("the worker's erase, a day after a delete in chat", () => {
  for (const [step, is] of Object.entries(STEPS) as [Step, { taken: boolean; dark: boolean }][]) {
    test(`killed ${step}: the next turn finishes it`, async () => {
      expect(await inChat(a)).toMatchObject({ ok: true, reason: "held" });
      await rounds();
      pass(25 * HOUR);
      // It has read what the account has; nothing is due to anybody else.
      expect(await withAccount(a, false)).toBeNull();
      const ran = await killed("worker", step);
      expect(ran).toEqual({ signal: "SIGKILL", out: "" });
      expect(a.store.isErased(id)).toBe(is.dark);
      claimsNoMoreThanIsSo(ran.out);
      if (is.taken) expect((await inChat(a, true))["reason"]).toBe("not-shown");
      pass(2 * HOUR);
      await rounds();
      await goneEverywhereToldOnce();
    }, limit);
  }

  test("sent, and killed before it noted that the account had it: sent again, and told once", async () => {
    await inChat(a);
    await rounds();
    pass(25 * HOUR);
    expect(await withAccount(a, false)).toBeNull();
    await worker(a);
    // The account takes it, and the answer never comes.
    const cut: AccountLog = Object.assign(Object.create(log) as AccountLog, {
      append: async (...x: Parameters<AccountLog["append"]>) => {
        await log.append(...x);
        throw new Error("cut off");
      },
    });
    await withAccount(a, false, cut).catch(() => null);
    expect((await erases()).length).toBe(1);
    expect((a.store.syncRead((t) => t.unsent(1_000)) ?? []).map((q) => q.kind)).toContain("erase");
    await rounds();
    await goneEverywhereToldOnce();
  }, limit);
});

describe.skipIf(each)("the person's own erase at the console, inside the 24 hours of a delete in chat", () => {
  for (const [step, is] of Object.entries(STEPS) as [Step, { taken: boolean; dark: boolean }][]) {
    test(`killed ${step}: ${is.taken ? "no undo, and it is finished" : "the undo still works, on both"}`, async () => {
      await inChat(a);
      await rounds();
      pass(HOUR);
      const ran = await killed("console", step);
      expect(ran.signal).toBe("SIGKILL");
      expect(a.store.isErased(id)).toBe(is.dark);
      claimsNoMoreThanIsSo(ran.out);
      const undo = await inChat(a, true);
      if (is.taken) {
        // The person typed its id to have it gone: it isn't on the list of what can come back.
        expect(undo["reason"]).toBe("not-shown");
        pass(2 * HOUR);
        await rounds();
        if (!is.dark && !a.store.isErased(id)) {
          // It never began to go, and the chat's delete has its day to run. A computer may wait for that: hidden, and nobody told otherwise.
          claimsNoMoreThanIsSo(ran.out);
          expect(a.store.deniedIds()).toContain(id);
          expect(await erases()).toEqual([]);
          pass(25 * HOUR);
          await rounds();
        }
        await goneEverywhereToldOnce();
      } else {
        expect(undo["reason"]).toBe("waits-for-account");
        await rounds();
        pass(48 * HOUR);
        await rounds();
        for (const c of [a, b]) expect([c.name, c.store.isErased(id), c.store.holdState(id), c.store.row(id)!.body]).toEqual([c.name, false, null, WORDS]);
        expect(await erases()).toEqual([]);
      }
    }, limit);
  }
});

describe.skipIf(!each)("before every statement", () => {
  for (const what of ["worker", "console"] as const) {
    test(what, async () => {
      for (let n = 0; ; n += 1) {
        for (const c of [a, b]) c.server.counterpart.close();
        rmSync(root, { recursive: true, force: true });
        root = mkdtempSync(join(tmpdir(), "counterparts-sync-j-killed-"));
        clock = NOON;
        log = new FakeLog(() => clock);
        a = await computer(root, "laptop", log, clock);
        b = await computer(root, "desk", log, clock);
        id = String((await a.remember({ text: WORDS }))["id"]);
        other = String((await a.remember({ text: OTHER }))["id"]);
        await rounds();
        await inChat(a);
        await rounds();
        pass(what === "worker" ? 25 * HOUR : HOUR);
        await withAccount(a, false);
        const ran = await killed(what, n);
        const dark = a.store.isErased(id);
        try {
          claimsNoMoreThanIsSo(ran.out);
          // One the console never got to is still the chat's delete, and goes when its day is over.
          pass(what === "worker" || dark ? 2 * HOUR : 25 * HOUR);
          await rounds();
          await goneEverywhereToldOnce();
        } catch (err) {
          throw new Error(`killed before statement ${String(n)} (dark: ${String(dark)})`, { cause: err });
        }
        if (ran.signal === null) {
          console.log(`${what}: ${String(n)} statements`);
          break;
        }
      }
    }, limit);
  }
});
