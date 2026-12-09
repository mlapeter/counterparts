/**
 * WS1 (2026-12-09) on hosted: a held memory's words leave the wake at once —
 * the `wake` tool over `/mcp` with no `wakeBudgetBytes` (hosted's default,
 * "wakes delivered as published") and the hooks door (`POST /hooks/wake`).
 *
 * Hosted's bundle is published by the worker child, a process the tenant's
 * server never shares a ceiling with: so the tenant's server delivers the
 * published bundle as it is, and before WS1 a memory deleted in chat stayed in
 * that bundle's words until the next publish. Each test first shows the
 * frozen road carries the memory (not vacuous), then deletes it, then reads
 * through both doors: no word of it, the other memory still there.
 *
 * Hermetic: a temp data root per test, removed after it. No network, no
 * bucket, no live store.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";

import { HOOKS_VERSION, HOOKS_WAKE_PATH } from "../src/hooks-door.js";
import { holdForRemoval } from "../../src/core/removal-hold.js";
import { BRIEFING_KEY } from "../../src/core/self/index.js";
import { localDate } from "../../src/core/time.js";
import { rpc, tempRoot, tool } from "./helpers.js";
import { bearer, connect, rig } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

const SECRET = "marmalade-quill";
const VICTIM = `Still deciding where the ${SECRET} lantern goes: the blue shed or the garage loft?`;
const OTHER_WORD = "hygienist";
const OTHER = `Still deciding whether the second-Tuesday cleaning with the new ${OTHER_WORD} works.`;

let tmp: { root: string; remove: () => void };
const closers: (() => Promise<void>)[] = [];
beforeEach(() => {
  tmp = tempRoot("ws1-wake");
});
afterEach(async () => {
  for (const c of closers.splice(0).reverse()) await c().catch(() => undefined);
  tmp.remove();
});

interface Person {
  url: string;
  access: string;
  key: string;
  storeId: string;
  session: string;
  id: string;
}

/**
 * A person connected as claude.ai, with two open questions written through
 * `/mcp` and a bundle published that carries both — as the worker publishes
 * it: the tenant's server is told no ceiling by it, so the published ceiling
 * is reset after the test's own publish.
 */
async function written(r: Rig): Promise<Person> {
  const c = await connect(r, { email: "ws1@example.com", invite: r.app.accounts.createInvite().code });
  const cookie = c.browser.jar.get("cp_session|/")!.v;
  const personId = r.app.accounts.sessionPerson(cookie)!;
  const storeId = r.app.accounts.person(personId)!.storeId!;
  const made = r.app.accounts.hooksKeys.issue(personId, "test");
  assert.ok(made.ok);
  const url = `${r.origin}/mcp`;
  const session = String((await tool(url, "wake", {}, bearer(c.access)))["session"]);
  const id = String((await tool(url, "remember", { session, kind: "fact", text: VICTIM, title: "Lantern spot", unresolved: true, about: "owner" }, bearer(c.access)))["id"]);
  await tool(url, "remember", { session, kind: "fact", text: OTHER, title: "Cleaning day", unresolved: true, about: "owner" }, bearer(c.access));
  const stored = await r.app.tenants.withTenant(storeId, {}, async (_t, server) => {
    const cp = server.counterpart;
    assert.equal(cp.rebrief({ budgetBytes: 9000, at: localDate(Date.now(), cp.store.zone()) }).published, true);
    // The worker's publish, not this server's: this server was told no ceiling.
    (cp as unknown as { reportedBudget: number | null }).reportedBudget = null;
    return cp.store.getMeta(BRIEFING_KEY) ?? "";
  });
  assert.ok(stored.includes(SECRET) && stored.includes(OTHER_WORD), "the published bundle carries both");
  await tool(url, "recall", { session, ids: [id] }, bearer(c.access));
  return { url, access: c.access, key: made.key, storeId, session, id };
}

/** Both of hosted's wake doors, as text. */
async function wakes(r: Rig, p: Person): Promise<Record<string, string>> {
  const viaTool = await rpc(p.url, "tools/call", { name: "wake", arguments: {} }, bearer(p.access));
  assert.equal(viaTool.status, 200);
  const res = await fetch(`${r.origin}${HOOKS_WAKE_PATH}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...bearer(p.key) },
    body: JSON.stringify({ v: HOOKS_VERSION, event: "SessionStart", budgetMs: 5000 }),
  });
  assert.equal(res.status, 200);
  const hook = (await res.json()) as { hookSpecificOutput: { additionalContext: string } };
  return { "wake tool (no wakeBudgetBytes)": JSON.stringify(viaTool.body["result"]), "hooks door": hook.hookSpecificOutput.additionalContext };
}

const carrying = (read: Record<string, string>, word: string): string[] => Object.keys(read).filter((d) => (read[d] ?? "").includes(word));

describe("WS1 on hosted: a deleted memory's words leave the wake tool and the hooks door", () => {
  test("held with no republish (the store's own door): both doors get a fresh assembly with the deny-list", async () => {
    const r = await rig(tmp.root, { hooksDoor: true });
    closers.push(r.close);
    const p = await written(r);
    // NOT VACUOUS: before the delete, both doors hand the frozen bundle over, the memory's words in it.
    assert.deepEqual(carrying(await wakes(r, p), SECRET), ["wake tool (no wakeBudgetBytes)", "hooks door"]);
    await r.app.tenants.withTenant(p.storeId, {}, async (_t, server) => {
      assert.equal(holdForRemoval(server.counterpart.store, p.id).ok, true);
      // Still the frozen bundle in the store: the doors must read past it.
      assert.ok((server.counterpart.store.getMeta(BRIEFING_KEY) ?? "").includes(SECRET));
    });
    const after = await wakes(r, p);
    assert.deepEqual(carrying(after, SECRET), []);
    assert.deepEqual(carrying(after, OTHER_WORD), ["wake tool (no wakeBudgetBytes)", "hooks door"]);
  });

  test("delete_memory over /mcp: the bundle is composed again at once, and both doors carry no word of it", async () => {
    const r = await rig(tmp.root, { hooksDoor: true });
    closers.push(r.close);
    const p = await written(r);
    const held = await tool(p.url, "delete_memory", { session: p.session, id: p.id }, bearer(p.access));
    assert.equal(held["reason"], "held");
    const stored = await r.app.tenants.withTenant(p.storeId, {}, async (_t, server) => server.counterpart.store.getMeta(BRIEFING_KEY) ?? "");
    assert.ok(!stored.includes(SECRET), "the stored bundle has no word of it");
    assert.ok(stored.includes(OTHER_WORD));
    const after = await wakes(r, p);
    assert.deepEqual(carrying(after, SECRET), []);
    assert.deepEqual(carrying(after, OTHER_WORD), ["wake tool (no wakeBudgetBytes)", "hooks door"]);
  });
});
