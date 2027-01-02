/**
 * AN ERASE'S FILES WRITTEN ANEW BY A PROCESS OF ITS OWN (`rewrite.ts`), through a real server, a real erase and the real
 * process. What is asked: the words are in no file when the record says `complete`, and not said before; nobody but the
 * person whose store it is waits; the index waits for a quiet minute and no longer than an hour; nothing owed is lost.
 * Invented words only. Hermetic.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { connect as dial } from "node:net";
import { describe, test } from "node:test";

import { holdForRemoval } from "../../src/core/removal-hold.js";
import { openDb } from "../../src/core/store/db.js";
import { FILES_OWED_KEY, REMOVAL_HOLD_MS } from "../../src/core/store/index.js";
import type { Store } from "../../src/core/store/index.js";
import { paths } from "../../src/core/store/paths.js";
import type { AppOptions } from "../src/app.js";
import { startHelper } from "../src/clear-file.js";
import type { Helper } from "../src/clear-file.js";
import { MCP_LATE, McpLimits } from "../src/limits.js";
import { AT_THE_LATEST_MS, QUIET_MS } from "../src/rewrite.js";
import { RESTS_MS } from "../src/side-file.js";
import { tenantDir } from "../src/tenants.js";
import { tempRoot, tool } from "./helpers.js";
import { bearer, connect, filesAnew, rig } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

const MINUTE = 60_000;
/** Read by another process: this one is the server, and would give up its locks on the file (`src/rewrite.ts`). */
const bytesOf = (file: string): Buffer => execFileSync("cat", [file], { maxBuffer: 1 << 28 });

interface Served {
  readonly r: Rig;
  readonly clock: { at: number };
  readonly storeId: string;
  /** A call of the person's own, and one of somebody else's. */
  readonly own: () => Promise<unknown>;
  /** Any tool, as the person's AI calls it. */
  readonly call: (name: string, args: Record<string, unknown>) => Promise<Record<string, unknown>>;
  readonly other: () => Promise<unknown>;
  readonly inStore: <T>(fn: (s: Store) => T) => Promise<T>;
  /** A long memory with this word at its beginning, in its middle and at its end, and a day later it is erased. */
  readonly erased: (word: string) => Promise<string>;
  readonly last: (id: string) => Promise<string | undefined>;
  readonly holding: (word: string) => string[];
}

async function served(extra: Partial<AppOptions>, run: (s: Served) => Promise<void>): Promise<void> {
  const { root, remove } = tempRoot("rewrite-app");
  const clock = { at: Date.now() };
  const r = await rig(root, { now: () => clock.at, ...extra });
  try {
    const who = await connect(r, { email: "ann@example.com" });
    const call = (name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> => tool(`${r.origin}/mcp`, name, args, bearer(who.access));
    const own = (): Promise<unknown> => call("wake", {});
    await own();
    const storeId = r.app.accounts.liveStoreIds()[0]!;
    const else_ = await connect(r, { email: "bert@example.com" });
    const other = (): Promise<unknown> => tool(`${r.origin}/mcp`, "wake", {}, bearer(else_.access));
    await other();
    const inStore = <T>(fn: (s: Store) => T): Promise<T> => r.app.tenants.withTenant(storeId, {}, (t, server) => t.serial(async () => fn(server.counterpart.store)));
    const dir = join(tenantDir(r.app.tenants.root, storeId), "store");
    await run({
      r, clock, storeId, own, call, other, inStore,
      erased: async (word) => {
        const id = await inStore((s) => {
          const fill = Array.from({ length: 2_500 }, (_, i) => `plank${String(i)}`).join(" ");
          const made = s.put({ type: "memory", kind: "fact", body: `${word} ${fill} ${word} ${fill} ${word}` });
          assert.equal(holdForRemoval(s, made).ok, true);
          return made;
        });
        clock.at += REMOVAL_HOLD_MS + MINUTE;
        r.app.accounts.noteRemovalDue(storeId, clock.at - 1);
        assert.equal(await r.app.finishDueHolds(), 1);
        return id;
      },
      last: (id) => inStore((s) => s.removalRecord(id).at(-1)?.stage),
      holding: (word) =>
        (readdirSync(dir, { recursive: true }) as string[]).filter((f) => statSync(join(dir, f)).isFile() && bytesOf(join(dir, f)).includes(word)).sort(),
    });
  } finally {
    await r.close();
    remove();
  }
}

/** The real process, let on by hand. */
function gated(): { start: () => Promise<Helper>; waiting: () => boolean; go: () => void } {
  let go: (() => void) | null = null;
  return {
    start: async () => {
      const real = await startHelper();
      return { ...real, rewrite: async (database, ms) => (await new Promise<void>((done) => (go = done)), real.rewrite(database, ms)) };
    },
    waiting: () => go !== null,
    go: () => {
      const g = go;
      go = null;
      g?.();
    },
  };
}
const until = async (so: () => boolean): Promise<void> => {
  for (let i = 0; i < 1_000 && !so(); i += 1) await new Promise((done) => setTimeout(done, 10));
  assert.ok(so(), "it never came");
};

describe("a store's files after an erase", () => {
  test("the words are in no file once it says complete, which it doesn't say before", { timeout: 60_000 }, () =>
    served({}, async ({ r, clock, storeId, erased, last, holding }) => {
      const id = await erased("ottermoss");
      assert.equal(await last(id), "chased");
      assert.notDeepEqual(holding("ottermoss"), [], "pages that no row points at");
      await filesAnew(r.app, storeId, clock);
      assert.equal(await last(id), "complete");
      assert.deepEqual(holding("ottermoss"), []);
      assert.equal(r.app.accounts.removalDueAt(storeId), null, "and nothing comes back for it");
    }));

  test("while it is written everybody else is answered; the person whose store it is waits, and gets in between the two", { timeout: 60_000 }, () => {
    const gate = gated();
    return served({ startRewriting: gate.start }, async ({ r, clock, storeId, own, other, erased }) => {
      await erased("ottermoss");
      for (const file of ["store", "index"]) {
        clock.at += QUIET_MS + 1;
        const pass = r.app.rewriteFiles();
        await until(gate.waiting);
        let answered = false;
        const call = own().finally(() => (answered = true));
        for (let i = 0; i < 3; i += 1) await other();
        await new Promise((done) => setTimeout(done, 50));
        assert.equal(answered, false, file);
        gate.go();
        await call;
        await pass;
      }
      assert.equal(r.app.accounts.rewrite(storeId), null);
    });
  });

  test("what the person's AI sends meanwhile is late and never an error: a save, a search and a delete, with the file locked", { timeout: 60_000 }, () => {
    const gate = gated();
    return served({ startRewriting: gate.start }, async ({ r, clock, storeId, call, inStore, erased }) => {
      await erased("ottermoss");
      const session = (await call("wake", {}))["session"];
      for (const file of ["store", "index"] as const) {
        const old = (await call("remember", { session, text: `The ferry to Larkholm leaves on platform ${file}.` }))["id"] as string;
        await call("recall", { session, ids: [old] });
        clock.at += QUIET_MS + 1;
        const pass = r.app.rewriteFiles();
        await until(gate.waiting);
        // As the other process has it.
        const dir = join(tenantDir(r.app.tenants.root, storeId), "store");
        const theirs = openDb(file === "store" ? paths.operational(dir) : paths.cache(dir));
        theirs.exec("BEGIN IMMEDIATE");
        const text = `Tamsin paints the ${file} boat on Thursdays.`;
        let came = 0;
        const calls = [call("remember", { session, text }), call("recall", { session, question: `Who paints the ${file} boat?` }), call("delete_memory", { session, id: old })];
        // More than one account may have under way (`MCP_IN_FLIGHT`): late too, and not refused.
        for (let i = 0; i < 20; i += 1) calls.push(call("recall", { session, question: `Where is jetty ${String(i)}?` }));
        for (const c of calls) void c.then(() => (came += 1), () => (came += 1));
        await new Promise((done) => setTimeout(done, 700));
        assert.equal(came, 0, `${file}: they wait`);
        theirs.exec("COMMIT");
        theirs.close();
        gate.go();
        const answers = await Promise.all(calls);
        const [saved, found, deleted] = answers;
        assert.deepEqual(answers.filter((a) => a["ok"] === false || a["isError"] === true), []);
        assert.equal(await inStore((s) => s.row(saved!["id"] as string)?.body), text);
        assert.match(JSON.stringify(found), new RegExp(`Tamsin paints the ${file} boat`), "and it finds what was just saved");
        assert.equal(deleted!["ok"], true, JSON.stringify(deleted));
        await pass;
      }
      assert.equal(r.app.accounts.rewrite(storeId), null);
    });
  });

  test("the server's own work, a sweep each 20 seconds, doesn't put off the quiet minute", { timeout: 60_000 }, () =>
    served({}, async ({ r, clock, storeId, erased }) => {
      await erased("ottermoss");
      const since = clock.at;
      assert.equal(await r.app.rewriteFiles(), 1);
      for (let i = 0; i < 10 && r.app.accounts.rewrite(storeId) !== null; i += 1) {
        clock.at += 20_000;
        r.app.accounts.noteRemovalDue(storeId, clock.at);
        await r.app.finishDueHolds();
        await r.app.rewriteFiles();
      }
      assert.ok(clock.at - since <= QUIET_MS + 20_000, `${String((clock.at - since) / 1000)} s`);
    }));

  test("a store that nobody has open: a call that comes meanwhile waits too, and opens it after", { timeout: 60_000 }, () => {
    const gate = gated();
    return served({ startRewriting: gate.start }, async ({ r, clock, storeId, call, erased }) => {
      await erased("ottermoss");
      const session = (await call("wake", {}))["session"];
      for (const file of ["store", "index"]) {
        clock.at += 24 * 60 * MINUTE;
        for (let i = 0; i < 100 && r.app.tenants.isOpen(storeId); i += 1) {
          await r.app.tenants.sweepIdle();
          await new Promise((done) => setTimeout(done, 20));
        }
        assert.equal(r.app.tenants.isOpen(storeId), false);
        const pass = r.app.rewriteFiles();
        await until(gate.waiting);
        let came = 0;
        const calls = Array.from({ length: 12 }, () => call("recall", { session, question: "Where is the jetty?" }));
        for (const c of calls) void c.then(() => (came += 1), () => (came += 1));
        await new Promise((done) => setTimeout(done, 300));
        assert.deepEqual([came, r.app.tenants.isOpen(storeId)], [0, false], file);
        gate.go();
        for (const a of await Promise.all(calls)) assert.notEqual(a["ok"], false, JSON.stringify(a));
        await pass;
      }
      assert.equal(r.app.accounts.rewrite(storeId), null);
    });
  });

  test("of those who wait for a slot meanwhile, one that hangs up gives its place back, and there is an end to how many", { timeout: 60_000 }, () => {
    const gate = gated();
    return served({ startRewriting: gate.start, mcpLimits: { inFlight: 1 } }, async ({ r, clock, call, own, erased }) => {
      await erased("ottermoss");
      const auth = await connect(r, { email: "ann@example.com" });
      clock.at += QUIET_MS + 1;
      const pass = r.app.rewriteFiles();
      await until(gate.waiting);
      const first = own();
      const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "wake", arguments: {} } });
      // bun 1.3 tells its server nothing of a hang-up after the body was read (INTERFACE-GAPS §50): there, those three
      // keep their places until their turn. The hosted server runs on Node, which says so at once.
      const sockets = Array.from({ length: process.versions.bun === undefined ? 3 : 0 }, () => {
        const s = dial(Number(new URL(r.origin).port), "127.0.0.1");
        s.on("error", () => undefined);
        s.write(`POST /mcp HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\nAuthorization: Bearer ${auth.access}\r\nContent-Length: ${String(body.length)}\r\n\r\n${body}`);
        return s;
      });
      await new Promise((done) => setTimeout(done, 300));
      for (const s of sockets) s.destroy();
      await new Promise((done) => setTimeout(done, 100));
      const rest = Array.from({ length: MCP_LATE }, () => own());
      await new Promise((done) => setTimeout(done, 300));
      await assert.rejects(own(), /HTTP 429/, "one more than may wait");
      gate.go();
      await Promise.all([first, pass, ...rest]);
      assert.equal(typeof (await call("status", {})), "object", "the one slot is free again");
      // The client is gone at the very moment its turn comes.
      const limits = new McpLimits({ inFlight: 1, sizeOf: () => 0 });
      assert.equal(limits.enter("p"), true);
      const late = limits.enterLate("p")!;
      limits.leave("p");
      await late.turn;
      assert.equal(limits.enter("p"), false);
      late.gone();
      assert.deepEqual([limits.isLate("p"), limits.enter("p")], [false, true]);
    });
  });

  test("the index waits for a minute without a call, and for no more than an hour", { timeout: 60_000 }, () =>
    served({}, async ({ r, clock, storeId, own, erased }) => {
      const { accounts } = r.app;
      await erased("ottermoss");
      const since = accounts.rewrite(storeId)!.since;
      assert.equal(await r.app.rewriteFiles(), 1, "the database's own at once");
      let calls = 0;
      for (; accounts.rewrite(storeId) !== null && calls < 300; calls += 1) {
        await own();
        clock.at += 20_000;
        await r.app.rewriteFiles();
      }
      const took = clock.at - since;
      assert.ok(took >= AT_THE_LATEST_MS && took < AT_THE_LATEST_MS + MINUTE, `${String(took / MINUTE)} minutes`);
    }));

  test("another erase between the two begins it anew: neither is complete before both files are", { timeout: 60_000 }, () =>
    served({}, async ({ r, clock, storeId, erased, last, holding }) => {
      const { accounts } = r.app;
      const first = await erased("ottermoss");
      assert.equal(await r.app.rewriteFiles(), 1, "the database's own at once");
      const since = accounts.rewrite(storeId)!.since;
      const second = await erased("quillfen");
      assert.equal(accounts.rewrite(storeId)!.since, since, "the hour counts from the first");
      assert.deepEqual([await last(first), await last(second)], ["chased", "chased"]);
      await filesAnew(r.app, storeId, clock);
      assert.deepEqual([await last(first), await last(second), holding("ottermoss"), holding("quillfen")], ["complete", "complete", [], []]);
    }));

  test("a process that dies, or never starts, is a fault: said, tried again after a rest, and nothing is called complete", { timeout: 60_000 }, () => {
    let how: "dies" | "never starts" | "works" = "never starts";
    let tries = 0;
    const startRewriting = async (): Promise<Helper> => {
      tries += 1;
      if (how === "never starts") throw new Error("didn't start");
      const real = await startHelper();
      return how === "works" ? real : { ...real, rewrite: async (database, ms) => (real.end(), real.rewrite(database, ms)) };
    };
    return served({ startRewriting }, async ({ r, clock, storeId, own, erased, last, holding }) => {
      const id = await erased("ottermoss");
      await r.app.rewriteFiles();
      assert.equal(tries, 1);
      how = "dies";
      await r.app.rewriteFiles();
      assert.equal(tries, 1, "not at once");
      clock.at += RESTS_MS[0]! + 1;
      await r.app.rewriteFiles();
      assert.equal(tries, 2);
      await own();
      assert.equal(await last(id), "chased");
      how = "works";
      clock.at += RESTS_MS[1]!;
      await filesAnew(r.app, storeId, clock);
      assert.deepEqual([await last(id), holding("ottermoss")], ["complete", []]);
    });
  });

  test("asked for by the clean-up of what earlier erases left, with nothing erased now: done the same way, and the note goes", { timeout: 60_000 }, () =>
    served({}, async ({ r, clock, storeId, own, inStore, holding }) => {
      await inStore((s) => {
        const id = s.put({ type: "memory", kind: "fact", body: "ottermoss ".repeat(3_000) });
        s.revise(id, { body: "Short." });
        s["ops"].run("DELETE FROM versions WHERE memory_id = ?", id);
        // As the worker, a process of its own, leaves it.
        s.setMeta(FILES_OWED_KEY, "a word of its own");
      });
      assert.notDeepEqual(holding("ottermoss"), []);
      assert.equal(r.app.accounts.removalDueAt(storeId), null, "the server hasn't heard");
      await r.app.tenants.close(storeId);
      await own();
      clock.at += MINUTE;
      await r.app.finishDueHolds();
      assert.notEqual(r.app.accounts.rewrite(storeId), null);
      await filesAnew(r.app, storeId, clock);
      assert.deepEqual([await inStore((s) => s.getMeta(FILES_OWED_KEY)), holding("ottermoss")], [undefined, []]);
      await r.app.tenants.close(storeId);
      await own();
      assert.equal(r.app.accounts.removalDueAt(storeId), null);
    }));

  test("a server that stopped between the two: the next one goes on from there, with the store still shut", { timeout: 60_000 }, async () => {
    const { root, remove } = tempRoot("rewrite-restart");
    const clock = { at: Date.now() };
    let r = await rig(root, { now: () => clock.at });
    try {
      const who = await connect(r, { email: "ann@example.com" });
      await tool(`${r.origin}/mcp`, "wake", {}, bearer(who.access));
      const storeId = r.app.accounts.liveStoreIds()[0]!;
      const id = await r.app.tenants.withTenant(storeId, {}, (t, server) =>
        t.serial(async () => {
          const made = server.counterpart.store.put({ type: "memory", kind: "fact", body: "ottermoss ".repeat(3_000) });
          assert.equal(holdForRemoval(server.counterpart.store, made).ok, true);
          return made;
        }),
      );
      clock.at += REMOVAL_HOLD_MS + MINUTE;
      r.app.accounts.noteRemovalDue(storeId, clock.at - 1);
      await r.app.finishDueHolds();
      assert.equal(await r.app.rewriteFiles(), 1);
      await r.close();
      r = await rig(root, { now: () => clock.at });
      const row = r.app.accounts.rewrite(storeId)!;
      assert.deepEqual([row.storeMark === null, row.indexMark, r.app.tenants.isOpen(storeId)], [false, null, false]);
      // Nobody has it open, so there is no minute to wait for.
      assert.equal(await r.app.rewriteFiles(), 1);
      assert.equal(r.app.accounts.rewrite(storeId), null);
      const stage = await r.app.tenants.withTenant(storeId, {}, (_t, server) => Promise.resolve(server.counterpart.store.removalRecord(id).at(-1)?.stage));
      assert.equal(stage, "complete");
      const dir = join(tenantDir(r.app.tenants.root, storeId), "store");
      for (const f of ["counterparts.sqlite", "cache/cache.sqlite"]) assert.ok(!bytesOf(join(dir, f)).includes("ottermoss"), f);
    } finally {
      await r.close();
      remove();
    }
  });
});
