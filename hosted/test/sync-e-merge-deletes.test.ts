/**
 * A DELETE A MERGE BROUGHT, WHERE THE OTHER SIDE SAID THE SAME (sync, 2027-01-01):
 * the online memory has the words under a name of its own, and never had the one
 * that was deleted. It is listed, undone and erased as a delete of its own.
 *
 * Real doors both ways: a local store through its memory server, `export
 * --move-up`'s own function, the account page's upload, `/mcp`, and the
 * sweep the server's timer runs. Hermetic: a temp data root, no network.
 * Invented text only.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { moveUpExport } from "../../src/adapters/cli/move-up.js";
import { sweepHeldRemovals } from "../../src/adapters/cli/removal.js";
import { openServer } from "../../src/adapters/mcp/index.js";
import { Store } from "../../src/core/store/index.js";
import { tenantDir } from "../src/tenants.js";
import { tempRoot, tool } from "./helpers.js";
import { bearer, connect, csrfOf, rig } from "./oauth-rig.js";

const HOUR = 3_600_000;
const MOVE = "Odile is moving to the coast in the spring.";

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("sync-e-merge");
});
afterEach(async () => {
  for (const c of closers.splice(0).reverse()) await c();
  tmp.remove();
});

/** The same sentence on both sides, deleted on the computer, and the two put together. */
async function merged() {
  const dir = join(tmp.root, "laptop", "store");
  const laptop = openServer({ dir, host: "claude-code", env: {}, scopesFile: join(tmp.root, "laptop", "scopes.json"), lifecycle: { spawner: () => ({ pid: 4242 }) }, manifestVersion: () => null });
  closers.push(() => laptop.counterpart.close());
  const local = async (name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> => (await laptop.call(name, { session: "s1", ...args })).structuredContent as Record<string, unknown>;

  const r = await rig(tmp.root, { moveIn: true, sync: true });
  closers.push(() => r.close());
  const { browser, access } = await connect(r, { email: "owner@example.com", invite: r.app.accounts.createInvite().code });
  const person = r.app.accounts.sessionPerson([...browser.jar].find(([k]) => k.startsWith("cp_session|"))?.[1].v ?? null)!;
  const storeId = r.app.accounts.person(person)!.storeId!;
  const mcp = `${r.origin}/mcp`;
  const session = String((await tool(mcp, "wake", {}, bearer(access)))["session"]);
  const online = (name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> => tool(mcp, name, { session, ...args }, bearer(access));

  const here = String((await local("remember", { title: "Odile's move", text: MOVE }))["id"]);
  const there = String((await online("remember", { title: "Odile and the coast", text: MOVE }))["id"]);
  await local("recall", { handle: here });
  await local("remember", { remove: { id: here } });
  assert.notEqual(laptop.counterpart.store.holdState(here), null);

  let files = 0;
  const bring = async (): Promise<void> => {
    const from = Store.open({ dir, observer: true });
    const out = await moveUpExport(from, { file: join(tmp.root, "up", `mine-${String((files += 1))}`), version: "0.0.1" });
    from.close();
    assert.equal(out.reason, "");
    const token = csrfOf(await (await browser.go("/account")).text());
    const res = await browser.go("/account/import", { method: "POST", headers: { origin: r.origin, "content-type": "application/octet-stream", "x-csrf-token": token, "x-put-together": "1" }, body: new Uint8Array(readFileSync(out.file)) });
    assert.equal(res.status, 200, await res.text());
  };
  await bring();
  /** The online store itself, with the server's own hand off it. */
  const inside = async <T>(fn: (s: Store) => T): Promise<T> => {
    await r.app.tenants.close(storeId);
    const s = Store.open({ dir: join(tenantDir(r.app.tenants.root, storeId), "store") });
    try {
      return fn(s);
    } finally {
      s.close();
    }
  };
  const said = async (): Promise<boolean> => JSON.stringify(await online("recall", { question: "Odile moving coast spring", mode: "facts" })).includes("moving to the coast");
  return { here, there, online, bring, inside, said };
}

describe("deleted on the computer just before the merge, with the same words online under another name", () => {
  test("a day later the online words are erased, and nothing is left to try again", async () => {
    const { here, there, inside, said } = await merged();
    assert.equal(await said(), false);
    await inside((s) => {
      const out = sweepHeldRemovals(s, { now: Date.now() + 25 * HOUR });
      assert.deepEqual(out.failed, []);
      assert.ok(s.isErased(there));
      assert.ok(s.isErased(here));
      assert.notEqual(s.row(there)?.body, MOVE);
      assert.deepEqual(s.holds(), []);
      assert.equal(out.nextAt, null);
    });
  });

  test("the deleted list shows it by its own title, and undone from there it is back, also after the computer is brought again", async () => {
    const { here, there, online, bring, inside, said } = await merged();
    const list = JSON.stringify(await online("recall", { handle: "deleted" }));
    assert.ok(list.includes("Odile and the coast"), list);
    assert.ok(!list.includes(here), list);
    const back = await online("delete_memory", { id: there, undo: true });
    assert.equal(back["ok"], true, JSON.stringify(back));
    assert.ok(await said());
    // The computer's own delete stands on the computer; here it was taken back.
    await bring();
    assert.ok(await said());
    await inside((s) => {
      sweepHeldRemovals(s, { now: Date.now() + 25 * HOUR });
      assert.equal(s.row(there)?.body, MOVE);
      assert.equal(s.isErased(there), false);
    });
  });
});
