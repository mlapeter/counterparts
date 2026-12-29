/**
 * A new account whose backup set-up fails while the server runs, through the real app: a person signs up at the
 * sign-in page with the bucket refusing their key object. Everyone else's place in Litestream's configuration holds,
 * and the ten-minute timer backs the new one up once the bucket answers (`Backups.finishSetups`, 2026-12-28).
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";

import { keyObject } from "../src/backup.js";
import { memoryObjectStore } from "../src/egress.js";
import { EnvKeyWrapper } from "../src/keys.js";
import { eventLine } from "../src/main.js";
import { storeTag } from "../src/tenants.js";
import { RECOVERY, tempRoot } from "./helpers.js";
import { Browser, rig, signInByLink } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

let tmp: { root: string; remove: () => void };
let r: Rig | null = null;
beforeEach(() => {
  tmp = tempRoot("backup-finish");
});
afterEach(async () => {
  await r?.close();
  r = null;
  tmp.remove();
});

test("the bucket refuses a new person's key: others stay backed up, and the timer finishes theirs, saying so by tag", async () => {
  const objects = memoryObjectStore();
  const put = objects.put.bind(objects);
  let refusing = false;
  objects.put = async (key, body) => {
    if (refusing && key.startsWith("keys/")) throw new Error("R2 answered 503");
    return put(key, body);
  };
  const events: [string, string][] = [];
  const wrapper = new EnvKeyWrapper(new Map([["v1", randomBytes(32)]]), "v1");
  const x = (r = await rig(tmp.root, {
    finishEveryMs: 50,
    onEvent: (name, arg) => void events.push([name, arg]),
    backup: { wrapper, sealer: RECOVERY.sealer, objects, bucket: "bkt", endpoint: "https://acct.r2.cloudflarestorage.com", sidecar: { reload: () => undefined, stop: async () => undefined } },
  }));
  await x.app.start();
  const signUp = async (email: string): Promise<string> => {
    await signInByLink(x, new Browser(x.origin), email, x.app.accounts.createInvite().code, "/account");
    return x.app.accounts.person(x.app.accounts.personByIdentity("email", email)!)!.storeId!;
  };
  const config = (): string => readFileSync(join(tmp.root, "data", "litestream.yml"), "utf8");
  const missing = (): string[] => [...config().matchAll(/sse-customer-key-path: "([^"]+)"/g)].map((m) => m[1]!).filter((f) => !existsSync(f));
  const until = async (name: string): Promise<[string, string]> => {
    const end = Date.now() + 5000;
    for (;;) {
      const e = events.find(([n]) => n === name);
      if (e !== undefined) return e;
      if (Date.now() > end) throw new Error(`no ${name}: ${events.map(([n]) => n).join(", ")}`);
      await new Promise((res) => setTimeout(res, 10));
    }
  };

  const wren = await signUp("wren@example.com");
  refusing = true;
  const kitto = await signUp("kitto@example.com");
  assert.equal((await until("backup.ensure.failed"))[1], storeTag(kitto));
  assert.ok(config().includes(wren) && !config().includes(kitto));
  assert.deepEqual(missing(), []);

  refusing = false;
  const done = await until("backup.ensure.finished");
  assert.equal(done[1], storeTag(kitto));
  assert.ok(config().includes(wren) && config().includes(kitto));
  assert.deepEqual(missing(), []);
  assert.ok(objects.objects.has(keyObject(kitto)));
  assert.match(eventLine(...done), /is backed up now/);
  assert.ok(!eventLine(...done).includes(kitto));
});
