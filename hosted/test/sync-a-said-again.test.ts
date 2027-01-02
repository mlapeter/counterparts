/**
 * A FORGOTTEN MEMORY SAID AGAIN, over the real account server (builder A, 2027-01-02): two computers, the command's own
 * rounds, and the memory online. The rest is in `test/sync-a-said-again.test.ts`. Invented people and text.
 */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { openServer } from "../../src/adapters/mcp/index.js";
import { ANN, cli, dirOf, on, otherOf, peek, r, remember, start, stop } from "./sync-d-rig.js";
import type { Store } from "../../src/core/store/index.js";

before(() => start("sync-a-said-again"));
after(stop);

const OLD = "The herring nets are mended in the long shed.";
const NEW = "The herring nets are mended by the harbour wall.";

async function say(name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const server = openServer({ dir: dirOf(name), session: `sess_${name}`, scope: dirOf(name), timeZone: "UTC" });
  try {
    return (await server.call("remember", args)).structuredContent;
  } finally {
    server.counterpart.close();
  }
}
async function rounds(...names: string[]): Promise<void> {
  for (let i = 0; i < 2; i += 1)
    for (const n of names) {
      const now = await cli(n, ["sync", "--now"]);
      assert.equal(now.code, 0, now.text);
    }
}
const standing = (s: Store, text: string): string[] => s.list({ type: "memory", archived: false }).filter((x) => s.row(x)?.body === text);
const online = <T>(f: (s: Store) => T): Promise<T> => r.app.tenants.withTenant(r.app.accounts.person(r.app.accounts.personByIdentity("email", ANN)!)!.storeId!, {}, async (_t, server) => f(server.counterpart.store));
/** On both computers, and online. */
const all = async (text: string): Promise<string[][]> => [
  peek("laptop", (s) => standing(s, text)),
  peek("desk", (s) => standing(s, text)),
  await online((s) => standing(s, text)),
];

test("forgotten on the desk and online, said again on the desk: one memory, and the laptop's correction takes it everywhere", { timeout: 120_000 }, async () => {
  await cli("laptop", ["init"]);
  const id = await remember("laptop", dirOf("laptop"), OLD);
  assert.equal((await on("laptop")).code, 0);
  await otherOf(ANN, "desk");
  await rounds("laptop", "desk");
  assert.deepEqual(await all(OLD), [[id], [id], [id]]);
  const forget = (s: Store): void => void s.withAction(() => s.archive(id, "pruned"));
  peek("desk", forget);
  await online(forget);
  const back = await say("desk", { text: OLD });
  assert.deepEqual([back["reason"], back["id"]], ["brought-back", id]);
  await rounds("desk", "laptop");
  assert.deepEqual(await all(OLD), [[id], [id], [id]]);
  const now = String((await say("laptop", { text: NEW, updates: id, how: "corrected" }))["id"]);
  await rounds("laptop", "desk");
  assert.deepEqual([await all(OLD), await all(NEW)], [[[], [], []], [[now], [now], [now]]]);
});
