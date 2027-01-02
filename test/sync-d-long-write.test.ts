/**
 * TURNING SYNC ON WITH A LARGE MEMORY HOLDS NO OTHER WINDOW UP: another process
 * saves, corrects and deletes all the while. No save fails, none waits long, and
 * what was deleted before the first batch left is in no batch.
 *
 * `SYNC_LONG=50000 bun test test/sync-d-long-write.test.ts` makes that many
 * memories and says how long the longest wait was (about two minutes).
 */
import { expect, test } from "bun:test";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { fenceBeside } from "../src/adapters/scopes.js";
import { syncRound, turnOn } from "../src/adapters/sync/round.js";
import { FakeLog } from "../src/core/sync/fake-log.js";
import { Store } from "../src/core/store/index.js";

const MANY = Number(process.env["SYNC_LONG"] ?? 2_000);
const SRC = join(import.meta.dir, "../src");

const WINDOW = `
const { openServer } = await import(${JSON.stringify(join(SRC, "adapters/mcp/index.ts"))});
const [dir, scopesFile, deletes, edits] = process.argv.slice(-4);
const s = openServer({ dir, session: "sess_window", scope: "/work/window", timeZone: "UTC", scopesFile });
const gone = JSON.parse(deletes), changed = JSON.parse(edits);
const did = async (what, f) => { const t = performance.now(); let ok = true, why = ""; try { const r = await f(); ok = r === true || r === undefined; } catch (e) { ok = false; why = String(e); } console.log(JSON.stringify({ what, ok, why, ms: Math.round(performance.now() - t), at: Date.now() })); };
let stop = false; process.stdin.on("data", () => { stop = true; }); console.log("ready");
for (let i = 0; !stop; i += 1) {
  await did("save", async () => (await s.call("remember", { text: "Window note " + i + ": the lamp was lit at " + i })).structuredContent.stored === true);
  if (i % 4 === 1 && gone.length > 0) { const id = gone.shift(); await s.call("recall", { ids: [id] }); await did("delete " + id, async () => (await s.call("remember", { remove: { id } })).structuredContent.remove.ok); }
  if (i % 4 === 3 && changed.length > 0) { const id = changed.shift(); await did("edit", () => { s.counterpart.store.door(() => s.counterpart.store.revise(id, { body: "Corrected meanwhile: " + id, reason: "edit" })); }); }
  await new Promise((r) => setTimeout(r, 20));
}
s.counterpart.close(); process.exit(0);`;

test(`${String(MANY)} memories, and another window at work`, async () => {
  const root = mkdtempSync(join(tmpdir(), "counterparts-sync-d-long-"));
  try {
    const open = (name: string): Store => {
      const store = Store.open({ dir: join(root, name), timeZone: "UTC" });
      fenceBeside(store, join(root, name));
      return store;
    };
    writeFileSync(join(root, "claude-code.json"), "{}");
    const a = open("a");
    const ids = a.syncStep(() => Array.from({ length: MANY }, (_, i) => a.put({ type: "memory", kind: "fact", body: `Invented note number ${String(i)}. The quill${String(i)}feather ferry left the harbour at ${String(i % 24)}, and the bell rang twice before it was out of sight.`, source: "authored", salience: { novelty: null, relevance: 0.5, emotional: 0, predictive: 0 } })));
    const some = (from: number, n: number): string[] => Array.from({ length: n }, (_, i) => ids[Math.floor(((i + from) * MANY) / n) % MANY] as string);
    const deletes = some(0.5, 20);
    const edits = some(0.25, 20);

    const p = spawn(process.execPath, ["-e", WINDOW, "--", join(root, "a"), join(root, "scopes.json"), JSON.stringify(deletes), JSON.stringify(edits)], { stdio: ["pipe", "pipe", "inherit"], env: { PATH: process.env["PATH"], HOME: root, COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1" } });
    let out = "";
    const ready = new Promise<void>((done) => p.stdout.on("data", (d: Buffer) => ((out += String(d)), out.includes("ready") && done())));
    await ready;

    const log = new FakeLog();
    let first = 0;
    const sent: string[] = [];
    const real = log.append.bind(log);
    log.append = (id, batch) => {
      first ||= Date.now();
      sent.push(JSON.stringify(batch));
      return real(id, batch);
    };
    const from = Date.now();
    turnOn(a, (await log.identity()).log);
    const on = Date.now();
    expect((await syncRound(a, () => log)).stopped).toBeNull();
    const until = Date.now();
    p.stdin.write("stop");
    await new Promise((done) => p.once("exit", done));
    expect((await syncRound(a, () => log)).stopped).toBeNull();

    const did = out.split("\n").filter((l) => l.startsWith("{")).map((l) => JSON.parse(l) as { what: string; ok: boolean; why: string; ms: number; at: number }).filter((d) => d.at >= from);
    expect(did.filter((d) => !d.ok)).toEqual([]);
    const longest = Math.max(...did.map((d) => d.ms));
    const early = did.filter((d) => d.what.startsWith("delete ") && d.at < first).map((d) => d.what.slice(7));
    if (MANY > 2_000) console.log(`on in ${String(on - from)} ms, first sent after ${String(first - from)} ms, done after ${String(until - from)} ms; ${String(did.length)} things done meanwhile, the longest wait ${String(longest)} ms; ${String(early.length)} deletes before the first batch`);
    expect(longest).toBeLessThan(2_500);
    expect(early.length).toBeGreaterThan(0);
    const all = sent.join("\n");
    for (const id of early) expect(all.includes(`quill${String(ids.indexOf(id))}feather`)).toBe(false);

    if (MANY <= 2_000) {
      const b = open("b");
      turnOn(b, (await log.identity()).log);
      expect((await syncRound(b, () => log)).stopped).toBeNull();
      const held = new Set(a.holds().map((h) => h.id));
      expect(new Set(b.holds().map((h) => h.id))).toEqual(held);
      const bodies = (s: Store): unknown[] => s.list().filter((id) => !held.has(id)).sort().map((id) => [id, s.row(id)?.body]);
      expect(bodies(b)).toEqual(bodies(a));
      b.close();
    }
    a.close();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 600_000);
