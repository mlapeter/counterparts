/**
 * LOOSE LINES on hosted (2026-12-23, `src/adapters/mcp/facts-loose.ts`): off
 * unless `HOSTED_LOOSE_LINES=1` (`AppOptions.looseLines`). Over `/mcp`, with the
 * real embedder: unset, a small store's facts answer has none; on, today's answer
 * comes first word for word, a deleted memory is never a line, and the starter
 * memories are neither lines nor counted.
 *
 * Hermetic: a temp data root per test, removed after; every word is invented.
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";

import { openEmbedder } from "../../src/adapters/claude-code/embed-client.js";
import { withEmbedderDefault } from "../../src/adapters/config.js";
import { setScope, writeScopes } from "../../src/adapters/scopes.js";
import type { ScopeRegistry } from "../../src/adapters/scopes.js";
import { LOOSE_LABEL } from "../../src/adapters/mcp/facts-loose.js";
import { Tenants, tenantDir } from "../src/tenants.js";
import type { SharedEmbedder } from "../src/tenants.js";
import { storeId, tempRoot, tool } from "./helpers.js";
import { bearer, connect, rig } from "./oauth-rig.js";

const realEmbedder = (): SharedEmbedder => openEmbedder(withEmbedderDefault({})) as SharedEmbedder;

let tmp: { root: string; remove: () => void };
const closers: (() => Promise<void>)[] = [];
beforeEach(() => {
  tmp = tempRoot("loose-lines");
});
afterEach(async () => {
  for (const c of closers.splice(0).reverse()) await c().catch(() => undefined);
  tmp.remove();
});

test("a store with two places: one paused, its memories are never lines in the other", async () => {
  let place = "/invented/there";
  const id = storeId();
  const tenants = new Tenants({ root: join(tmp.root, "two"), embedder: realEmbedder(), spawner: () => ({ pid: 1 }), looseLines: true, placeFor: () => place });
  closers.push(() => tenants.closeAll());
  const save = (texts: readonly string[]): Promise<string[]> =>
    tenants.withTenant(id, {}, async (_t, s) => {
      const session = ((await s.call("wake", {})).structuredContent as { session?: string }).session;
      const out: string[] = [];
      for (const text of texts) out.push(String(((await s.call("remember", { session, kind: "fact", about: "owner", text })).structuredContent as { id?: string }).id));
      return out;
    });
  const ask = (): Promise<string> => tenants.withTenant(id, {}, async (_t, s) => String(((await s.call("recall", { question: QUESTION, mode: "facts" })).structuredContent as { answer: string }).answer));
  const [there] = await save([LIFE[0]!]);
  await tenants.closeAll();
  place = "/invented/here";
  await save(LIFE.slice(1));
  assert.ok((await ask()).includes(there!), "not vacuous: a line while its place is on");
  writeScopes(join(tenantDir(tenants.root, id), "scopes.json"), setScope({ version: 1, scopes: {} } as ScopeRegistry, "/invented/there", "paused", { at: "2026-12-01T17:00:00Z" }));
  const after = await ask();
  assert.ok(after.includes(LOOSE_LABEL) && !after.includes(there!), after);
});

const LIFE = [
  "They run a small bakery on Harrow Street and are up at four most mornings.",
  "They work nights as a hospital porter.",
  "Their sister Odile is moving to Ghent in the spring.",
  "They can't stand coriander.",
  "Pilchard, a grey lurcher, sleeps on the landing.",
];
const QUESTION = "What do they do for a living?";

for (const on of [false, true]) {
  test(`looseLines ${on ? "on: after today's answer, never a deleted memory, never a starter one" : "unset: none"}`, async () => {
    const r = await rig(tmp.root, { embedder: realEmbedder(), ...(on ? { looseLines: true } : {}) });
    closers.push(r.close);
    const c = await connect(r, { email: "loose@example.com", invite: r.app.accounts.createInvite().code });
    const url = `${r.origin}/mcp`;
    const auth = bearer(c.access);
    const session = String((await tool(url, "wake", {}, auth))["session"]);
    const ids: string[] = [];
    for (const text of LIFE) ids.push(String((await tool(url, "remember", { session, kind: "fact", about: "owner", text }, auth))["id"]));
    const ask = async (): Promise<string> => String((await tool(url, "recall", { session, question: QUESTION, mode: "facts" }, auth))["answer"]);
    const first = await ask();
    assert.equal(first.includes(LOOSE_LABEL), on, first);
    if (!on) return;
    const block = first.slice(first.indexOf(LOOSE_LABEL));
    assert.ok(block.includes(LIFE[0]!), first);
    assert.ok(block.includes(LIFE[1]!), first);
    for (const id of block.match(/mem_[0-9a-f]+/g) ?? []) assert.ok(ids.includes(id), `a line of no memory of theirs: ${id}`);
    await tool(url, "recall", { session, ids: [ids[1]!] }, auth);
    assert.equal((await tool(url, "delete_memory", { session, id: ids[1]! }, auth))["reason"], "held");
    const after = await ask();
    assert.ok(after.includes(LOOSE_LABEL) && after.includes(LIFE[0]!), after);
    assert.ok(!after.includes("porter") && !after.includes(ids[1]!), after);
    // Corrected, then the place paused.
    const later = String((await tool(url, "wake", {}, auth))["session"]);
    // Being a line is not being shown: it is opened before it is settled.
    await tool(url, "recall", { session: later, ids: [ids[0]!] }, auth);
    await tool(url, "remember", { session: later, kind: "fact", about: "owner", text: "They don't run the small bakery on Harrow Street; a cousin does.", updates: ids[0]!, how: "corrected" }, auth);
    const corrected = await ask();
    assert.ok(corrected.includes(LOOSE_LABEL) && !corrected.slice(corrected.indexOf(LOOSE_LABEL)).includes(ids[0]!), corrected);
    await tool(url, "scope", { mode: "pause" }, auth);
    const paused = await tool(url, "recall", { session, question: QUESTION, mode: "facts" }, auth);
    assert.equal(paused["reason"], "scope-off");
  });
}
