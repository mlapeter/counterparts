/**
 * A RENEWAL THAT COMES BACK LATE, and a kill at the last step, leave the
 * sign-in as the person last put it. The real command, worker and server;
 * invented people and text. Apart from `sync-d-copied.test.ts` for the
 * server's 30 new sign-ins an hour.
 */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { after, before, test } from "node:test";

import type { FetchLike } from "../../src/adapters/sync/http-log.js";
import { readSignIn, signInOf, signInPath, unansweredPath, writeSignIn, writeUnanswered } from "../../src/adapters/sync/sign-in-file.js";
import { ANN, cli, dirOf, holds, laterThanItsLease, on, otherOf, peek, r, remember, start, stop, worker } from "./sync-d-rig.js";

before(() => start("sync-d-renewed"));
after(stop);

const real: FetchLike = (url, init) => fetch(url, init);
async function synced(name: string): Promise<void> {
  await cli(name, ["init"]);
  await remember(name);
  const said = await on(name);
  assert.equal(said.code, 0, said.text);
}

for (const path of ["/sync/identity", "/sync/read", "/sync/append", "/oauth/token"])
  test(`off and on again while a round waits at ${path}: the new sign-in stays`, async () => {
    const name = `again${path.replaceAll("/", "-")}`;
    await synced(name);
    const id = await remember(name, `/work/${name}`);
    if (path === "/oauth/token") writeSignIn(dirOf(name), { ...readSignIn(dirOf(name))!, until: 0 });
    let once = false;
    await worker(name, undefined, async (url, init) => {
      if (new URL(url).pathname === path && !once) {
        once = true;
        await cli(name, ["sync", "--off"]);
        assert.equal((await on(name)).code, 0);
      }
      return await real(url, init);
    });
    assert.equal(once, true);
    assert.equal(peek(name, (s) => signInOf(s).is), "in");
    laterThanItsLease(name);
    const now = await cli(name, ["sync", "--now"]);
    assert.equal(now.code, 0, now.text);
    await otherOf(ANN, `other-${name}`);
    assert.equal(holds(`other-${name}`, id), true);
  });

test("turned off while the sign-in is being renewed: none is left behind", async () => {
  await synced("renewed");
  writeSignIn(dirOf("renewed"), { ...readSignIn(dirOf("renewed"))!, until: 0 });
  let once = false;
  await worker("renewed", undefined, async (url, init) => {
    const res = await real(url, init);
    if (new URL(url).pathname === "/oauth/token" && !once) {
      once = true;
      await cli("renewed", ["sync", "--off"]);
    }
    return res;
  });
  assert.equal(once, true);
  assert.equal(existsSync(signInPath(dirOf("renewed"))), false);
});

test("killed between keeping the sign-in and turning sync on: the worker ends it, there and here", async () => {
  await synced("cut");
  const signIn = readSignIn(dirOf("cut"))!;
  // As such a kill leaves it: the note that it waits, the sign-in, and sync off.
  peek("cut", (s) => s.syncStep((t) => t.turnOff()));
  writeUnanswered(dirOf("cut"), { signIn, account: { id: "acc_x", email: ANN }, code: "1234", until: Date.now() + 60_000 });
  await worker("cut");
  assert.notEqual(readSignIn(dirOf("cut")), null);
  await worker("cut", () => Date.now() + 120_000);
  assert.deepEqual([readSignIn(dirOf("cut")), existsSync(unansweredPath(dirOf("cut")))], [null, false]);
  assert.equal(await r.app.oauth.authenticateSync(signIn.access), null);
});
