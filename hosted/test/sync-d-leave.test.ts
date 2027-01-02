/**
 * LEAVING AN ACCOUNT (`counterparts sync --leave-account`), and the copy made
 * before another's memory reaches this one. The real command, worker and
 * server; invented people and text.
 */
import assert from "node:assert/strict";
import { existsSync, renameSync } from "node:fs";
import { after, before, test } from "node:test";

import { accountOf } from "../../src/adapters/sync/account.js";
import { readSignIn, signInPath } from "../../src/adapters/sync/sign-in-file.js";
import { wayBacks } from "../../src/adapters/sync/way-back.js";
import { SYNC_TABLES } from "../../src/core/sync/tables.js";
import { ANN, BOB, cli, dirOf, holds, on, otherOf, peek, remember, start, stop, worker } from "./sync-d-rig.js";

before(() => start("sync-d-leave"));
after(stop);

const copies = (name: string): string[] => peek(name, (s) => wayBacks(s).map((w) => w.where));
async function synced(name: string, as = ANN): Promise<string> {
  await cli(name, ["init"]);
  const id = await remember(name);
  const said = await on(name, { as });
  assert.equal(said.code, 0, said.text);
  return id;
}

test("it says what happens, asks a person, and only then lets go; then this memory goes into the other account whole", async () => {
  const first = await synced("desk");
  await otherOf(ANN, "anns-other");
  const unsent = await remember("desk", "/work/desk", "The desk lamp hums when it rains.");
  const [copy] = copies("desk");

  const tables = (): string => peek("desk", (s) => s.syncRead((t) => JSON.stringify(SYNC_TABLES.map((x) => t.db.all(`SELECT * FROM ${x}`)))))!;
  const was = [tables(), readSignIn(dirOf("desk"))];
  for (const how of [{ noTerminal: true }, { leave: "yes" }]) {
    const no = await cli("desk", ["sync", "--leave-account"], how);
    assert.notEqual(no.code, 0);
    assert.match(no.text, /the account a…@example\.com.*every memory stays.*nothing is deleted.*1 change made here .* hasn't reached it, and won't.*goes to the account you sign in to, what came from the old one too.*Nothing was changed/s);
    assert.deepEqual([tables(), readSignIn(dirOf("desk"))], was);
  }

  const yes = await cli("desk", ["sync", "--leave-account"]);
  assert.equal(yes.code, 0, yes.text);
  assert.doesNotMatch(yes.text, /still lists this computer/);
  assert.equal(existsSync(signInPath(dirOf("desk"))), false);
  assert.equal(peek("desk", (s) => s.syncRead((t) => accountOf(t))), null);
  assert.deepEqual(copies("desk"), [copy], "its copy keeps its date");
  assert.match((await cli("desk", ["sync"])).text, /Sync is off\. This memory is only on this computer\./);
  assert.match((await cli("desk", ["sync", "--leave-account"])).text, /nothing to leave/);

  const bobs = await on("desk", { as: BOB });
  assert.equal(bobs.code, 0, bobs.text);
  assert.equal(copies("desk").length, 2, "a copy of its own before the other memory reaches it");
  await otherOf(BOB, "bobs-other");
  assert.deepEqual([first, unsent].map((id) => holds("bobs-other", id)), [true, true]);
  await cli("anns-other", ["sync", "--now"]);
  assert.deepEqual([first, unsent].map((id) => holds("anns-other", id)), [true, false]);
});

test("nobody who signs in as somebody else is offered it", async () => {
  await synced("quiet");
  await cli("quiet", ["sync", "--off"]);
  const said = await on("quiet", { as: BOB });
  assert.notEqual(said.code, 0);
  assert.doesNotMatch(said.text, /leave-account/);
  assert.match((await cli("quiet", ["sync", "--help"])).text, /--leave-account/);
});

test("left while a round waits for the server: nothing of the old account comes back into it", async () => {
  const id = await synced("busy");
  await remember("busy", "/work/busy", "The busy gate is painted red.");
  let once = false;
  await worker("busy", undefined, async (url, init) => {
    const res = await fetch(url, init);
    if (new URL(url).pathname === "/sync/read" && !once) {
      once = true;
      assert.equal((await cli("busy", ["sync", "--leave-account"])).code, 0);
    }
    return res;
  });
  assert.equal(once, true);
  assert.deepEqual(peek("busy", (s) => s.syncRead((t) => [t.on(), t.log(), t.computer(), accountOf(t)])), [false, null, null, null]);
  assert.equal(holds("busy", id), true);
});

test("turned on again: the copy is made anew where the first is gone, and not where it is there", async () => {
  await synced("copied");
  const [first] = copies("copied");
  const again = async (): Promise<string[]> => {
    await cli("copied", ["sync", "--off"]);
    const said = await on("copied");
    assert.equal(said.code, 0, said.text);
    return copies("copied").filter((w) => existsSync(w));
  };
  assert.deepEqual(await again(), [first]);
  renameSync(first!, `${first!}-elsewhere`);
  const [second, ...more] = await again();
  assert.ok(second !== undefined && more.length === 0);
});
