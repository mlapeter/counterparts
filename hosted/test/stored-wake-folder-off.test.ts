/**
 * A HOSTED STORE WITH A FOLDER SWITCHED OFF (2027-01-02): hosted gives its wakes no budget, so they are the published
 * bundle, which lists every folder's open items. Today a hosted store has one place, so the other folder is put in here
 * by hand, as a store carried over from a computer would have it. Through `wake` on `/mcp` and the hooks door, against a
 * real `createApp` in a temp dir. Invented words.
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";

import { setScope, writeScopes } from "../../src/adapters/scopes.js";
import { HOOKS_VERSION, HOOKS_WAKE_PATH } from "../src/hooks-door.js";
import { tenantDir } from "../src/tenants.js";
import { rpc, tempRoot } from "./helpers.js";
import { bearer, connect, rig } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

const MINE = "The garden gate squeaks";
const THEIRS = "The shed roof leaks over Wendell's boat";
const PAGE = "## Who I am\n\nI am new here, and careful with small things.";
let tmp: { root: string; remove: () => void };
let r: Rig;
let storeId: string;
let wakes: () => Promise<string[]>;

beforeEach(async () => {
  tmp = tempRoot("stored-wake");
  r = await rig(tmp.root, { hooksDoor: true });
  const c = await connect(r, { email: "folders@example.com", invite: r.app.accounts.createInvite().code });
  const personId = r.app.accounts.sessionPerson(c.browser.jar.get("cp_session|/")!.v)!;
  storeId = r.app.accounts.person(personId)!.storeId!;
  const made = r.app.accounts.hooksKeys.issue(personId, "test");
  assert.ok(made.ok);
  const tool = async (name: string, args: Record<string, unknown> = {}): Promise<{ text: string; out: Record<string, unknown> }> => {
    const a = await rpc(`${r.origin}/mcp`, "tools/call", { name, arguments: args }, bearer(c.access));
    const result = a.body["result"] as { content: { text: string }[]; structuredContent: Record<string, unknown> };
    return { text: result.content.map((x) => x.text).join("\n"), out: result.structuredContent };
  };
  wakes = async () => [
    (await tool("wake")).text,
    await (await fetch(`${r.origin}${HOOKS_WAKE_PATH}`, { method: "POST", headers: { "content-type": "application/json", ...bearer(made.key) }, body: JSON.stringify({ v: HOOKS_VERSION, event: "SessionStart", budgetMs: 5_000 }) })).text(),
  ];
  const session = (await tool("wake")).out["session"];
  assert.equal((await tool("remember", { session, text: `${MINE}.`, title: MINE, about: "us", unresolved: true })).out["stored"], true);
  await r.app.tenants.withTenant(storeId, {}, async (_t, s) => {
    const store = s.counterpart.store;
    const day = store.livedDay();
    store.put({ type: "memory", kind: "fact", title: THEIRS, body: `${THEIRS}.`, about: "work", origin: { scope: "/shed" }, meta: { unresolved: true }, salience: { relevance: 0, emotional: 0, predictive: 0 }, physics: { birthDay: day, lastUsedDay: day } });
    assert.equal(s.counterpart.self.revisePage(PAGE, { by: "session", reason: "first" }).reason, "created");
    s.counterpart.rebrief({ budgetBytes: 9_000, at: store.today() });
    // The worker publishes in a process of its own: the server itself has heard of no budget.
    s.counterpart["reportedBudget"] = null;
  });
});
afterEach(async () => {
  await r.close().catch(() => undefined);
  tmp.remove();
});

const shed = (mode: "on" | "off" | "paused" | "observer"): void => writeScopes(join(tenantDir(r.app.tenants.root, storeId), "scopes.json"), setScope(null, "/shed", mode, { at: "2026-12-01" }));

test("the other folder on: the wake is as it was with no setting; off: nothing of it, and the rest stays", async () => {
  for (const w of await wakes()) assert.ok(w.includes("Wendell") && w.includes(MINE), w);
  shed("on");
  for (const w of await wakes()) assert.ok(w.includes("Wendell") && w.includes(MINE), w);
  for (const mode of ["off", "paused", "observer"] as const) {
    shed(mode);
    for (const w of await wakes()) {
      assert.ok(!w.includes("Wendell"), w);
      assert.ok(w.includes(MINE) && w.includes("careful with small things"), w);
    }
  }
});
