/**
 * MANY ENTRIES WAITING MAKE NOBODY ELSE WAIT (`core/sync/apply.ts#settle`):
 * through the real door. Invented words only. Hermetic.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { tempRoot } from "./helpers.js";
import { rig } from "./oauth-rig.js";
import { action, computer, save } from "./sync-b-kit.js";

test("with 20,000 entries waiting for a memory that never comes, a batch of 200 saves doesn't stand still", async () => {
  const { root, remove } = tempRoot("sync-d-waiting");
  const r = await rig(root, { sync: true });
  try {
    const c = await computer(r, "cmp_desk", { email: "ann@example.com" });
    for (let i = 0; i < 20_000; i += 200) {
      await c.append(...Array.from({ length: 200 }, (_, n) => action("archive", { id: `mem_never${String((i + n) % 977)}`, reason: "owner" })));
    }
    await r.app.tenants.withTenant(r.app.accounts.person(r.app.accounts.personByIdentity("email", "ann@example.com")!)!.storeId!, {}, (target, server) =>
      target.serial(async () => {
        const kept = server.counterpart.store.syncRead((t) => t.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM sync_aside"));
        assert.equal(kept?.n, 20_000, "every one is kept");
      }),
    );
    // How long nobody else gets a word in: a tick that is due every 5 ms.
    let worst = 0;
    let at = performance.now();
    const tick = setInterval(() => {
      worst = Math.max(worst, performance.now() - at);
      at = performance.now();
    }, 5);
    // A call that fails ends the test, not hangs it.
    tick.unref();
    const began = performance.now();
    await c.append(...Array.from({ length: 200 }, (_, n) => save(`mem_now${String(n)}`, `Pot ${String(n)} is glazed.`)));
    await c.ask("read", { after: 20_000 });
    const took = performance.now() - began;
    clearInterval(tick);
    assert.ok(worst < 2_000 && took < 5_000, `stood still for ${worst.toFixed(0)} ms, took ${took.toFixed(0)} ms`);
  } finally {
    await r.close();
    remove();
  }
});
