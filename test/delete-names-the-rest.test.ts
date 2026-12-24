/**
 * A DELETE SAYS WHAT STILL SAYS IT (2026-12-23). A night's merge keeps its originals, and a merge or a summary outlives
 * the memories it was written from. Deleting one leaves the others: the answer names them, with title and id, in chat
 * and at the console, and never takes them along. One told in confidence, or in a folder switched off, is only counted.
 *
 * Through the real doors: `remember`, a dream's own changes, `remove`, `delete_memory`, the console.
 * Hermetic: one temp directory per test, removed after. Every word is invented.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { run } from "../src/adapters/cli/index.js";
import type { Io } from "../src/adapters/cli/index.js";
import { sweepHeldRemovals } from "../src/adapters/cli/removal.js";
import { CLAUDE_AI_HOST } from "../src/adapters/hosts.js";
import { openServer } from "../src/adapters/mcp/index.js";
import type { McpServer } from "../src/adapters/mcp/index.js";
import type { SpawnPlan } from "../src/adapters/spawn.js";
import { stillSaid } from "../src/core/other-words.js";
import { REMOVAL_HOLD_MS, Store } from "../src/core/store/index.js";

const HERE = "/work/kiln";
const AWAY = "/work/orchard";
const LINES = [
  "Ottoline fires the kiln on Fridays.",
  "The kiln is Ottoline's job, at the end of the week.",
  "Every Friday evening Ottoline loads and lights the kiln.",
  "Friday is kiln day, and Ottoline does it.",
  "Ottoline lights the kiln weekly, before supper on Friday.",
];
const MERGED = "Ottoline runs the kiln every Friday evening.";
const BACKUPS = /gone from our backups|until they rotate out/;

let root: string;
let dir: string;
let n = 0;
let s: McpServer;

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "counterparts-names-rest-")));
  dir = join(root, "store");
  s = server();
});
afterEach(() => {
  s.counterpart.close();
  rmSync(root, { recursive: true, force: true });
});

function server(o: { scope?: string; host?: string; configPath?: string } = {}): McpServer {
  n += 1;
  return openServer({
    dir,
    env: {},
    scope: o.scope ?? HERE,
    session: `${String(n).padStart(8, "0")}-5555-4555-8555-555555555555`,
    ...(o.host === undefined ? {} : { host: o.host }),
    ...(o.configPath === undefined ? {} : { configPath: o.configPath }),
    lifecycle: { spawner: (_plan: SpawnPlan) => ({ pid: 4242 }) },
    manifestVersion: () => null,
  });
}
function reopen(o: Parameters<typeof server>[0] = {}): void {
  s.counterpart.close();
  s = server(o);
}
const sc = (r: { structuredContent?: Record<string, unknown> }): Record<string, unknown> => r.structuredContent ?? {};
async function save(words: string): Promise<string> {
  const r = sc(await s.call("remember", { text: words }));
  expect(r["stored"]).toBe(true);
  return String(r["id"]);
}
/** One night's change, by a dream of its own. */
function night(change: Record<string, unknown>): string {
  const d = s.counterpart.dreams;
  const session = `night-${String(n)}`;
  const b = d.begin({ session });
  if (!b.ok) throw new Error(`begin: ${b.reason}`);
  const id = b.bundle.dream;
  const out = d.propose({ dream: id, session, changes: [change] } as unknown as Parameters<typeof d.propose>[0]);
  if (!out.ok || out.results[0]?.ok !== true) throw new Error(JSON.stringify(out));
  d.journal({ dream: id, session, text: "A short dream of a warm kiln." });
  return String(out.results[0].id);
}
async function remove(id: string, more: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  await s.call("recall", { ids: [id] });
  const r = sc(await s.call("remember", { remove: { id, ...more } }))["remove"] as Record<string, unknown>;
  expect(r["ok"]).toBe(true);
  return r;
}
async function cli(args: string[], answer?: string): Promise<string> {
  const out: string[] = [];
  const io: Io = { out: (l) => out.push(l), err: (l) => out.push(l), ...(answer === undefined ? {} : { prompt: async () => answer }) };
  expect(await run([...args, "--dir", dir], { io })).toBe(0);
  return out.join("\n");
}

describe("in chat", () => {
  test("a merged memory: its originals are named, kept, and can be deleted on a yes", async () => {
    const ids = [await save(LINES[0]!), await save(LINES[1]!), await save(LINES[2]!)];
    const merged = night({ action: "merge", ids, text: MERGED });
    const r = await remove(merged);
    const note = String(r["note"]);
    expect(note).toContain(
      `This memory was put together from 3 earlier ones, and those are still here: "${LINES[0]!}" (${ids[0]!}), "${LINES[1]!}" (${ids[1]!}) and "${LINES[2]!}" (${ids[2]!}). They may say the same thing or more. ` +
        "Tell the person, and ask whether to delete them too; on a yes, recall each one by id and delete it as usual.",
    );
    expect(note).not.toMatch(BACKUPS);
    const store = s.counterpart.store;
    expect(ids.map((i) => store.isHeld(i))).toEqual([false, false, false]);
    // On a yes: the ordinary delete, a hold and an undo of its own.
    const two = await remove(ids[0]!);
    expect(two["reason"]).toBe("held");
    expect(String(two["note"])).toMatch(BACKUPS);
    // Asked again about the first: one fewer is still here.
    expect(String((await remove(merged))["note"])).toContain("put together from 3 earlier ones, and 2 of those are still here");
    sweepHeldRemovals(store, { now: Date.now() + REMOVAL_HOLD_MS + 60_000 });
    expect([merged, ...ids].map((i) => store.row(i)?.body !== "")).toEqual([false, false, true, true]);
  });

  test("the other way round: an original names the merged memory that still says it", async () => {
    const ids = [await save(LINES[0]!), await save(LINES[1]!)];
    const merged = night({ action: "merge", ids, text: MERGED });
    const note = String((await remove(ids[0]!))["note"]);
    expect(note).toContain(`A memory put together from this one is still here: "${MERGED}" (${merged}). It may say the same thing or more. Tell the person, and ask whether to delete it too`);
    expect(note).not.toMatch(BACKUPS);
    expect(s.counterpart.store.isHeld(merged)).toBe(false);
  });

  test("a gist, both ways, by delete_memory", async () => {
    const ids = [await save(LINES[0]!), await save(LINES[1]!)];
    const gist = night({ action: "gist", sources: ids, text: "Fridays belong to the kiln." });
    reopen({ host: CLAUDE_AI_HOST });
    await s.call("recall", { ids: [gist, ids[0]!] });
    let r = sc(await s.call("delete_memory", { id: gist }));
    expect(String(r["note"])).toContain("put together from 2 earlier ones, and those are still here");
    expect((r["stillHere"] as { named: { id: string }[] }).named.map((x) => x.id)).toEqual(ids);
    await s.call("delete_memory", { id: gist, undo: true });
    r = sc(await s.call("delete_memory", { id: ids[0]! }));
    expect(String(r["note"])).toContain(`Fridays belong to the kiln." (${gist})`);
  });

  test("many: a few named, the rest counted", async () => {
    const ids: string[] = [];
    for (const l of LINES) ids.push(await save(l));
    const merged = night({ action: "merge", ids, text: MERGED });
    const r = await remove(merged);
    expect(String(r["note"])).toContain(`"${LINES[2]!}" (${ids[2]!}) and 2 more. They may`);
    expect(r["stillHere"]).toMatchObject({ unnamed: 2 });
  });

  test("told in confidence: only counted, no title and no id", async () => {
    const plain = await save(LINES[0]!);
    const held = await save("Ottoline is selling the kiln in May. Please don't mention it to Bram.");
    const merged = night({ action: "merge", ids: [plain, held], text: MERGED });
    const said = JSON.stringify(await remove(merged));
    expect(said).toContain("and 1 not named here (in a folder that is switched off, or told in confidence)");
    expect(said).toContain(plain);
    expect(said).not.toContain(held);
    expect(said).not.toContain("selling");
  });

  test("a later request that covers one: only counted", async () => {
    const plain = await save(LINES[0]!);
    const covered = await save("Ottoline is selling the kiln and the workshop in May.");
    await save("Please don't mention the workshop to anyone, that Ottoline is selling.");
    const merged = night({ action: "merge", ids: [plain, covered], text: MERGED });
    const said = JSON.stringify(await remove(merged));
    expect(said).not.toContain(covered);
    expect(said).not.toContain("workshop");
  });

  test("a folder switched off: only counted", async () => {
    reopen({ scope: AWAY });
    const away = await save(LINES[1]!);
    reopen();
    const here = await save(LINES[0]!);
    const merged = night({ action: "merge", ids: [here, away], text: MERGED });
    const on = stillSaid(s.counterpart.store, merged, [], { on: (f) => f !== AWAY, here: HERE });
    expect(on.named.map((x) => x.id)).toEqual([here]);
    expect(on.unnamed).toBe(1);
    expect(on.said).not.toContain(away);
    // Nothing nameable: said, and still no title.
    const none = stillSaid(s.counterpart.store, merged, [], { on: () => false });
    expect(none.said).toBe("This memory was put together from 2 earlier ones, and those are still here, but not named here (in a folder that is switched off, or told in confidence). They may say the same thing or more.");
  });

  test("a plain memory's answer is as it was", async () => {
    const id = await save(LINES[0]!);
    const r = await remove(id);
    expect(String(r["note"])).toMatch(BACKUPS);
    expect(r["stillHere"]).toBeUndefined();
  });
});

describe("at the console", () => {
  test("the plan and the report say the same, and the originals stay", async () => {
    const ids = [await save(LINES[0]!), await save(LINES[1]!)];
    const merged = night({ action: "merge", ids, text: MERGED });
    s.counterpart.close();
    const line = `This memory was put together from 2 earlier ones, and those are still here: "${LINES[0]!}" (${ids[0]!}) and "${LINES[1]!}" (${ids[1]!}). They may say the same thing or more. Each can be removed by its own id.`;
    expect(await cli(["remove", merged])).toContain(`STILL HERE after it — ${line}`);
    expect(await cli(["remove", merged, "--confirm"], merged)).toContain(`still here: ${line}`);
    const at = Store.open({ dir, observer: true });
    expect(ids.map((i) => at.row(i)?.body)).toEqual([LINES[0]!, LINES[1]!]);
    at.close();
    s = server();
  });
});
