/**
 * A SIGN-IN IS THIS FOLDER'S, ON THIS COMPUTER: a store copied whole signs in
 * for itself, one that no longer says whose account it was in takes nobody's
 * yes. The real command, worker and server; invented people and text.
 */
import assert from "node:assert/strict";
import { cpSync, existsSync, renameSync } from "node:fs";
import { after, before, test } from "node:test";

import type { FetchLike } from "../../src/adapters/sync/http-log.js";
import { accountOf } from "../../src/adapters/sync/account.js";
import { ROUND } from "../../src/adapters/sync/round.js";
import { readSignIn, readUnanswered, signInOf, unansweredPath, writeUnanswered } from "../../src/adapters/sync/sign-in-file.js";
import { ANN, BOB, cli, dirOf, holds, on, otherOf, peek, r, remember, start, stop, worker } from "./sync-d-rig.js";

before(() => start("sync-d-copied"));
after(stop);

const real: FetchLike = (url, init) => fetch(url, init);
const signedIn = (name: string): string => peek(name, (s) => signInOf(s).is);
const computer = (name: string): string | null => peek(name, (s) => s.syncRead((t) => t.computer()));
const counting = (): { readonly asked: string[]; readonly fetch: FetchLike } => {
  const asked: string[] = [];
  return { asked, fetch: (url, init) => (asked.push(new URL(url).pathname), real(url, init)) };
};
async function synced(name: string, as = ANN): Promise<string> {
  await cli(name, ["init"]);
  const id = await remember(name);
  const said = await on(name, { as });
  assert.equal(said.code, 0, said.text);
  return id;
}

test("a store copied whole to somebody else's computer: nothing goes or comes, it says why, and only its own account's person can sign in", async () => {
  await synced("desk");
  cpSync(dirOf("desk"), dirOf("bobs"), { recursive: true });
  const his = await remember("bobs", "/work/bobs");
  const hers = await remember("desk", "/work/desk");
  const c = counting();
  await worker("bobs", undefined, c.fetch);
  const now = await cli("bobs", ["sync", "--now"], { fetch: c.fetch });
  assert.deepEqual(c.asked, []);
  assert.match(now.text, /this memory was copied or moved, so it isn't signed in here\. Run `counterparts sync --on` to sign in again/);
  await cli("desk", ["sync", "--now"]);
  await otherOf(ANN, "anns-other");
  assert.deepEqual([holds("anns-other", his), holds("anns-other", hers), holds("bobs", hers)], [false, true, false]);

  const bob = await on("bobs", { as: BOB });
  assert.match(bob.text, /synced with another account before/);
  // Turned off there, the first computer stays signed in: the sign-in was never the copy's to end.
  const off = counting();
  await cli("bobs", ["sync", "--off"], { fetch: off.fetch });
  assert.deepEqual(off.asked, []);
  assert.equal(readSignIn(dirOf("bobs")), null);
  assert.equal((await cli("desk", ["sync", "--now"])).code, 0);
});

test("the same person's copy signs in once and is a computer of its own, while on or off when it was copied", async () => {
  await synced("first");
  cpSync(dirOf("first"), dirOf("second"), { recursive: true });
  await cli("first", ["sync", "--off"]);
  cpSync(dirOf("first"), dirOf("third"), { recursive: true });
  assert.equal((await on("first")).code, 0);
  const ids = [computer("first")];
  for (const name of ["second", "third"]) {
    const said = await on(name);
    assert.equal(said.code, 0, said.text);
    ids.push(computer(name));
  }
  assert.equal(new Set(ids).size, 3);
  const names = ["first", "second", "third"];
  const saved: string[] = [];
  for (const name of names) saved.push(await remember(name, `/work/${name}`, `The ${name} loom was strung by lamplight.`));
  for (const _ of [1, 2]) for (const name of names) assert.equal((await cli(name, ["sync", "--now"])).code, 0);
  for (const name of names) assert.deepEqual(saved.map((id) => holds(name, id)), [true, true, true], name);
  // Turned off and on where it was, it stays the computer it was.
  await cli("second", ["sync", "--off"]);
  assert.equal((await on("second")).code, 0);
  assert.equal(computer("second"), ids[1]);
});

test("a folder moved on the same disk stays signed in", async () => {
  await synced("old-place");
  renameSync(dirOf("old-place"), dirOf("new-place"));
  assert.equal(signedIn("new-place"), "in");
  assert.equal((await cli("new-place", ["sync", "--now"])).code, 0);
});

test("a disk that gives the folder a new inode each time asks twice, and never again", async () => {
  await synced("share");
  const remount = (): void => peek("share", (s) => s.syncStep((t) => t.set("round.folder", JSON.stringify({ ...(JSON.parse(t.get("round.folder")!) as object), ino: "12345", made: 1 }))));
  for (const _ of [1, 2]) {
    remount();
    assert.equal(signedIn("share"), "moved");
    assert.equal((await on("share")).code, 0);
    assert.equal(signedIn("share"), "in");
  }
  remount();
  assert.equal(signedIn("share"), "in");
  // Another folder is still another one.
  cpSync(dirOf("share"), dirOf("share-copy"), { recursive: true });
  assert.equal(signedIn("share-copy"), "moved");
});

for (const [what, note] of [["gone", null], ["not to be read", "{broken"], ["of nobody", '{"id":"","email":"x"}']] as const)
  test(`a store that has synced and whose note of the account is ${what}: nobody's yes is taken, and it says what to do`, async () => {
    const name = `untold-${what.replaceAll(" ", "-")}`;
    const id = await synced(name);
    peek(name, (s) => s.syncStep((t) => t.set(ROUND.ACCOUNT, note)));
    for (const state of ["on", "off"]) {
      if (state === "off") await cli(name, ["sync", "--off"]);
      for (const as of [BOB, ANN]) {
        const c = counting();
        const said = await cli(name, ["sync", "--on", "--server", r.origin], { as, fetch: c.fetch });
        assert.notEqual(said.code, 0);
        assert.match(said.text, state === "on" ? /no note of which account it syncs with, so nothing was sent or read/ : /which account with is gone or can't be read.*Nothing was sent or changed/);
        assert.match(said.text, /counterparts backup.*counterparts import/);
        assert.deepEqual(c.asked.filter((p) => p !== "/sync/identity" && !p.startsWith("/oauth")), []);
      }
    }
    assert.equal(peek(name, (s) => s.syncRead((t) => accountOf(t))), null);
    await otherOf(BOB, "bobs-other");
    assert.equal(holds("bobs-other", id), false);
  });

test("a store that never synced says so, and is turned on", async () => {
  await synced("never");
});

test("another copy's waiting sign-in is not this one's to answer or to end", async () => {
  await cli("asked", ["init"]);
  await synced("lends");
  const signIn = readSignIn(dirOf("lends"))!;
  writeUnanswered(dirOf("asked"), { signIn, account: { id: "acc_x", email: ANN }, code: "1234", until: Date.now() + 60_000 });
  cpSync(dirOf("asked"), dirOf("asked-copy"), { recursive: true });
  assert.equal(readUnanswered(dirOf("asked-copy")), null);
  const c = counting();
  await worker("asked-copy", () => Date.now() + 120_000, c.fetch);
  assert.deepEqual(c.asked, []);
  assert.equal(existsSync(unansweredPath(dirOf("asked-copy"))), false);
  assert.notEqual(readUnanswered(dirOf("asked")), null);
});
