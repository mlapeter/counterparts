/**
 * WHAT EARLIER ERASES LEFT IN A REFLECTION'S TITLE, ON HOSTED (2027-01-01,
 * `core/store/reflection-words.ts`). The clean-up runs in the worker child a
 * wake starts, never in the server's own process. A backup reads the store all
 * the while, so the log may not clear at once: then the next worker tries the
 * log again, and only then is it marked done. The main database is never
 * rewritten whole, which would send it all to the backup again.
 *
 * Real path: `createApp`, a `wake` through the tenant's server, and the REAL
 * worker child. Hermetic: a temp root, removed after; every word is invented.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { openDb } from "../../src/core/store/db.js";
import { OLD_REFLECTION_WORDS_KEY, REDACTED_REFLECTION } from "../../src/core/store/reflection-words.js";
import { createApp } from "../src/app.js";
import { memoryMailer } from "../src/egress.js";
import { workerPool } from "../src/tenants.js";
import { tempRoot } from "./helpers.js";

const MARK = "blue watering can";
const DAY = 24 * 60 * 60 * 1000;
let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("old-reflection-titles");
});
afterEach(async () => {
  for (const c of closers.splice(0).reverse()) {
    try {
      await c();
    } catch {
      /* closed */
    }
  }
  tmp.remove();
});

describe("an old title on a hosted store", () => {
  test("goes at the next worker, out of the rows at once and out of the files when the log is free", { timeout: 90_000 }, async () => {
    const clock = { at: Date.UTC(2026, 11, 1, 12) };
    const exits: Promise<number | null>[] = [];
    const app = createApp({
      dataRoot: join(tmp.root, "data"),
      publicOrigin: "http://127.0.0.1:1",
      mailer: memoryMailer(),
      embedder: null,
      storeClock: () => clock.at,
      spawner: workerPool({
        max: 1,
        run: (plan, env) => {
          const child = spawn(plan.command, [...plan.args], { stdio: "ignore", env, timeout: plan.timeoutMs });
          exits.push(new Promise((r) => child.once("exit", (code) => r(code))));
          return child;
        },
      }),
    });
    closers.push(() => app.close());
    await app.start();
    const storeId = app.accounts.signUpWithIdentity({ kind: "apple", value: "invented-old-title" }).storeId!;
    const look = () =>
      app.tenants.withTenant(storeId, { timeZone: "UTC" }, async (_t, s) => ({
        mark: s.counterpart.store.getMeta(OLD_REFLECTION_WORDS_KEY),
        old: JSON.parse(s.counterpart.store.reflection("rfl_old")!.detail) as Record<string, unknown>,
        live: JSON.parse(s.counterpart.store.reflection("rfl_live")!.detail) as Record<string, unknown>,
      }));
    /** A new day's wake, and the worker it starts, run to its end. */
    const night = async (): Promise<void> => {
      clock.at += DAY;
      const before = exits.length;
      await app.tenants.withTenant(storeId, { timeZone: "UTC" }, (t, s) => t.serial(() => s.call("wake", {})));
      assert.equal(exits.length, before + 1, "the wake started one worker child");
      assert.equal(await exits[before], 0);
    };

    // As a build before this one left it: the entry blanked, the title not.
    const file = await app.tenants.withTenant(storeId, { timeZone: "UTC" }, async (_t, s) => {
      const store = s.counterpart.store;
      store.setMeta("onboarding.meet", "done");
      for (const [id, entry, title] of [
        ["rfl_old", REDACTED_REFLECTION, `The key under the ${MARK}`],
        ["rfl_live", "A slow day, and I liked it.", "A slow day"],
      ] as const) {
        store.openReflection({ id, day: store.livedDay(), questions: [], shown: [] });
        store.updateReflection(id, { state: "reflected", entry, detail: { title } });
      }
      return join(store.dir, "counterparts.sqlite");
    });
    const inFiles = (): boolean => [file, `${file}-wal`].some((f) => existsSync(f) && readFileSync(f).includes(MARK));
    assert.ok(inFiles());

    // The backup's part: a reader that stays open.
    const backup = openDb(file);
    closers.push(() => backup.close());
    backup.exec("BEGIN");
    backup.get("SELECT COUNT(*) AS n FROM reflections");
    await night();
    const held = await look();
    assert.equal(held.old["title"], "");
    assert.equal(held.live["title"], "A slow day");
    assert.equal(held.mark, "log");

    backup.exec("COMMIT");
    await night();
    assert.equal((await look()).mark, "done");
    assert.equal(inFiles(), false);
  });
});
