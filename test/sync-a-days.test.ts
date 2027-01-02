/**
 * A FEW INVENTED DAYS WITH ONE OF EVERYTHING (`sync-a-session.ts`), through the
 * memory server's tools: with sync off it leaves what it always did, with sync
 * on the same rows and the actions beside them, another computer that hears them
 * ends with the same memories, and a file from before format 16 keeps every row.
 */
import { Database } from "bun:sqlite";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Counterpart } from "../src/core/counterpart.js";
import { FakeLog } from "../src/core/sync/fake-log.js";
import { SYNC_TABLES } from "../src/core/sync/tables.js";
import { openStaticEmbedder } from "../src/adapters/claude-code/embed-client.js";
import { openServer } from "../src/adapters/mcp/index.js";
import { someDays, Ticking } from "./sync-a-session.js";
import { stripV16 } from "./store-fixture.js";
import { computer, picture } from "./sync-d-fixture.js";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "counterparts-sync-days-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

/** Windows has no signals: a process ended that way has the exit code 1, and no name for it. */
const killedHere = (code: number | null): string | undefined => (process.platform === "win32" && code === 1 ? "SIGKILL" : undefined);

type Rows = Record<string, string[]>;
function rows(dir: string): Rows {
  const db = new Database(join(dir, "counterparts.sqlite"));
  try {
    const names = (db.query("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((t) => t.name);
    return Object.fromEntries(names.map((n) => [n, (db.query(`SELECT * FROM "${n}"`).all() as object[]).map((r) => JSON.stringify(r)).sort()]));
  } finally {
    db.close();
  }
}
const isSync = (name: string): boolean => (SYNC_TABLES as readonly string[]).includes(name);

async function live(dir: string, clock: Ticking): Promise<void> {
  const s = openServer({ dir, session: "sess_one", scope: "/work/one", storeNow: clock.now, timeZone: "UTC" });
  try {
    await someDays(s, clock);
  } finally {
    s.counterpart.close();
  }
}

test("sync off: nothing of it is written, whatever a session does", async () => {
  await live(join(root, "store"), new Ticking());
  const left = rows(join(root, "store"));
  expect(left["memories"]!.length).toBeGreaterThan(12);
  for (const t of SYNC_TABLES) expect([t, left[t]]).toEqual([t, []]);
  expect(left["events"]!.filter((e) => e.includes("store.sync."))).toEqual([]);
});

test("sync on: another computer that hears those days ends with the same memories", async () => {
  const clock = new Ticking();
  let at = clock.now();
  const log = new FakeLog(() => at);
  const a = await computer(root, "a", log, at);
  const b = await computer(root, "b", log, at);
  try {
    for (const c of [a, b]) c.store.syncStep((t) => t.setAddress("/work/one", "github.com/someone/kiln", at));
    const s = openServer({ dir: a.dir, session: "sess_one", scope: "/work/one", storeNow: clock.now, timeZone: "UTC" });
    try {
      await someDays(s, clock);
    } finally {
      s.counterpart.close();
    }
    at = clock.now();
    a.now = b.now = at;
    b.store.advanceClock(b.store.today());
    await a.send();
    await b.receive();
    await b.receive();
    const unlanded = b.store.syncRead((t) => [...t.aside(), ...t.waiting()]) ?? [];
    // Until the page's own handler is in, its writes are kept aside; nothing else may be.
    const pageLands = !unlanded.some((x) => x.kind === "page.write" && x.reason === "not-built");
    expect(unlanded.filter((x) => pageLands || x.kind !== "page.write").map((x) => [x.kind, x.state, x.reason])).toEqual([]);
    expect(a.store.events().filter((e) => /untold|outside-a-door/.test(e.name)).map((e) => [e.name, e.data])).toEqual([]);
    // Each store makes its own page row, so only its words are compared, below.
    const notThePage = (c: typeof a): object => Object.fromEntries(Object.entries(picture(c)).filter(([, m]) => (m as { meta?: { role?: string } }).meta?.role !== "page"));
    expect(notThePage(b)).toEqual(notThePage(a));
    expect(Object.keys(picture(b)).length).toBeGreaterThan(12);
    if (pageLands) expect(b.server.counterpart.selfPage()?.body).toBe(a.server.counterpart.selfPage()?.body);
    // When each computer heard of it is its own.
    const joined = (c: typeof a): unknown => ({ ...c.store.projectOfFolder("/work/one"), created_at: 0 });
    expect(joined(a)).toMatchObject({ folder: "/work/one", via: "owner" });
    expect(joined(b)).toEqual(joined(a));
  } finally {
    for (const c of [a, b]) c.server.counterpart.close();
  }
});

test("a file from before format 16 that holds all of it: every row is kept, and a copy is saved first", async () => {
  const dir = join(root, "base", "store");
  mkdirSync(join(root, "base"));
  const clock = new Ticking();
  await live(dir, clock);
  const db = new Database(join(dir, "counterparts.sqlite"));
  stripV16(db);
  db.run("UPDATE meta SET value = '15' WHERE key = 'schemaVersion'");
  db.close();
  const before = rows(dir);
  expect(Object.keys(before).some(isSync)).toBe(false);
  Counterpart.open({ dir, now: clock.now, timeZone: "UTC" }).close();
  const after = rows(dir);
  for (const [name, had] of Object.entries(before)) {
    if (name === "sqlite_sequence") continue;
    const now = after[name]!;
    const lost = had.filter((r) => !now.includes(r));
    expect([name, lost]).toEqual([name, name === "meta" ? ['{"key":"schemaVersion","value":"15"}'] : []]);
    expect([name, now.length - had.length]).toEqual([name, name === "events" ? 1 : 0]);
  }
  for (const t of SYNC_TABLES) expect([t, after[t]]).toEqual([t, []]);
  expect(readdirSync(join(root, "base", "snapshots")).filter((n) => n.includes("pre-migration-v15-to-v16"))).toHaveLength(1);
});

test("a process killed halfway through a save leaves neither the memory nor its action", async () => {
  const dir = join(root, "killed");
  const child = join(root, "child.ts");
  const here = join(import.meta.dir, "..");
  const table = () => openStaticEmbedder({ env: {} }).embed;
  await Bun.write(child, `
    import { openServer } from ${JSON.stringify(join(here, "src/adapters/mcp/index.ts"))};
    import { openStaticEmbedder } from ${JSON.stringify(join(here, "src/adapters/claude-code/embed-client.ts"))};
    const s = openServer({ dir: ${JSON.stringify(dir)}, session: "sess_one", scope: "/work/one", timeZone: "UTC", embed: openStaticEmbedder({ env: {} }).embed });
    const store = s.counterpart.store;
    store.syncStep((t) => { t.turnOn(); });
    await s.call("remember", { text: "The boat is moored at the north pier." });
    const real = store.withAction.bind(store);
    let deep = 0;
    store.withAction = (write, describe) => real(() => {
      deep += 1;
      try {
        const out = write();
        if (deep === 1) process.kill(process.pid, "SIGKILL");
        return out;
      } finally { deep -= 1; }
    }, describe);
    await s.call("remember", { text: "The glaze kiln needs a new flue.", people: ["Ottoline"] });
    console.log("lived");
  `);
  const ran = Bun.spawnSync([process.execPath, child], { cwd: here, env: { ...process.env, HOME: root } });
  expect(ran.stdout.toString()).not.toContain("lived");
  expect(ran.signalCode ?? killedHere(ran.exitCode)).toBe("SIGKILL");
  const again = openServer({ dir, session: "sess_two", scope: "/work/one", timeZone: "UTC", embed: table() });
  const cp = again.counterpart;
  try {
    expect(cp.store.list({ type: "memory" }).map((id) => cp.store.readProse(id).body)).toEqual(["The boat is moored at the north pier."]);
    expect((cp.store.syncRead((t) => t.allUnsent(100)) ?? []).map((q) => q.kind)).toEqual(["save"]);
    const found = (await again.call("recall", { question: "the glaze kiln flue" })).structuredContent;
    expect(JSON.stringify(found["items"] ?? [])).not.toContain("glaze");
    // Saved again, it is as new as it would have been: nothing the killed one left in the index is taken for a memory.
    const id = String((await again.call("remember", { text: "The glaze kiln needs a new flue.", people: ["Ottoline"] })).structuredContent["id"]);
    const fresh = openServer({ dir: join(root, "fresh"), session: "sess_two", scope: "/work/one", timeZone: "UTC", embed: table() });
    await fresh.call("remember", { text: "The boat is moored at the north pier." });
    const same = String((await fresh.call("remember", { text: "The glaze kiln needs a new flue.", people: ["Ottoline"] })).structuredContent["id"]);
    expect(cp.store.physicsOf(id).salience).toEqual(fresh.counterpart.store.physicsOf(same).salience);
    fresh.counterpart.close();
    const indexed = cp.store["cache"].all<{ id: string }>("SELECT memory_id AS id FROM doc_lens UNION SELECT memory_id FROM embeddings").map((r) => r.id);
    expect(indexed.filter((x) => !cp.store.has(x))).toEqual([]);
  } finally {
    cp.close();
  }
});

for (const [what, last] of [
  ["a save", 'await s.call("remember", { text: "The glaze kiln needs a new flue." });'],
  ["an edit", 'store.door(() => store.revise(boat, { body: "The glaze kiln needs a new flue.", reason: "edit" }));'],
] as const) {
  test(`${what} killed once the index has it and before the store does: the next write puts the index right by itself`, async () => {
    const dir = join(root, "between");
    const child = join(root, "between.ts");
    const here = join(import.meta.dir, "..");
    await Bun.write(child, `
      import { openServer } from ${JSON.stringify(join(here, "src/adapters/mcp/index.ts"))};
      const s = openServer({ dir: ${JSON.stringify(dir)}, session: "sess_one", scope: "/work/one", timeZone: "UTC" });
      const store = s.counterpart.store;
      store.syncStep((t) => { t.turnOn(); });
      await s.call("remember", { text: "The boat is moored at the north pier." });
      const boat = store.list({ type: "memory" })[0];
      const ops = store["ops"], real = ops.transaction.bind(ops);
      let deep = 0;
      ops.transaction = (fn) => real(() => {
        deep += 1;
        const out = fn();
        deep -= 1;
        if (deep === 0 && store["cache"].get("SELECT 1 AS one FROM doc_tokens WHERE token LIKE 'flue%'")) process.kill(process.pid, "SIGKILL");
        return out;
      });
      ${last}
      console.log("lived");
    `);
    const ran = Bun.spawnSync([process.execPath, child], { cwd: here, env: { ...process.env, HOME: root } });
    expect([ran.stdout.toString(), ran.signalCode ?? killedHere(ran.exitCode)]).toEqual(["", "SIGKILL"]);
    const again = openServer({ dir, session: "sess_two", scope: "/work/one", timeZone: "UTC" });
    const { store } = again.counterpart;
    try {
      const flue = (): number => store["cache"].all("SELECT 1 FROM doc_tokens WHERE token LIKE 'flue%'").length;
      const boat = store.list({ type: "memory" })[0]!;
      expect([store.list({ type: "memory" }).length, store.row(boat)!.body, flue()]).toEqual([1, "The boat is moored at the north pier.", 1]);
      await again.call("remember", { text: "Choir practice is every Thursday evening." });
      expect([flue(), store.search("moored").map((h) => h.id)]).toEqual([0, [boat]]);
    } finally {
      again.counterpart.close();
    }
  });
}

test("two processes writing one session's handoff at once, sync on: both are kept, one after the other, and both are queued", async () => {
  const dir = join(root, "two");
  const here = join(import.meta.dir, "..");
  const first = openServer({ dir, session: "sess_one", scope: "/work/one", timeZone: "UTC" });
  first.counterpart.store.syncStep((t) => {
    t.turnOn();
    t.setAddress("/work/one", "github.com/someone/kiln", 1);
  });
  first.counterpart.close();
  const go = join(root, "go");
  const child = join(root, "writer.ts");
  await Bun.write(child, `
    import { existsSync } from "node:fs";
    import { openServer } from ${JSON.stringify(join(here, "src/adapters/mcp/index.ts"))};
    const s = openServer({ dir: ${JSON.stringify(dir)}, session: "sess_one", scope: "/work/one", timeZone: "UTC" });
    console.log("ready");
    while (!existsSync(${JSON.stringify(go)})) await Bun.sleep(1);
    for (let i = 0; i < 5; i++) {
      const out = s.counterpart.writeHandoff(\`Next, says \${process.argv[2]}: refit flue collar number \${i}, then test the draught again.\`, { scope: "/work/one", session: "sess_one" });
      if (!out.written) throw new Error(JSON.stringify(out));
    }
    s.counterpart.close();
  `);
  const run = (who: string) => Bun.spawn([process.execPath, child, who], { cwd: here, env: { ...process.env, HOME: root }, stdout: "pipe", stderr: "pipe" });
  const two = [run("Ada"), run("Bram")];
  for (const p of two) await p.stdout.getReader().read();
  await Bun.write(go, "");
  expect(await Promise.all(two.map((p) => p.exited))).toEqual([0, 0]);
  const cp = Counterpart.open({ dir, timeZone: "UTC" });
  try {
    const handoffs = cp.store.list({ type: "schema" }).filter((id) => cp.store.row(id)!.meta.includes('"role":"handoff"'));
    // Each is a row: the one that stands, and the nine before it, all its own.
    expect(new Set(handoffs.map((id) => cp.store.readProse(id).body)).size).toBe(10);
    expect(handoffs.map((id) => cp.store.earlierHandoffs(id).length).filter((n) => n > 0)).toEqual([9]);
    expect((cp.store.syncRead((t) => t.allUnsent(100)) ?? []).length).toBe(10);
    expect(cp.store.syncRead((t) => t.get("gapSince"))).toBeUndefined();
  } finally {
    cp.close();
  }
}, 30_000);
