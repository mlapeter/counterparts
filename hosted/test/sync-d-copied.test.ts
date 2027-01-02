/**
 * A SIGN-IN IS THIS FOLDER'S, ON THIS COMPUTER: a store copied whole signs in
 * for itself, one that no longer says whose account it was in takes nobody's
 * yes. The real command, worker and server; invented people and text.
 */
import assert from "node:assert/strict";
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";

import type { FetchLike } from "../../src/adapters/sync/http-log.js";
import { accountOf } from "../../src/adapters/sync/account.js";
import { sameFolder } from "../../src/adapters/sync/here.js";
import type { Folder } from "../../src/adapters/sync/here.js";
import { ROUND } from "../../src/adapters/sync/round.js";
import { placeOf } from "../../src/adapters/sync/this-computer.js";
import { useHome } from "./own-home.js";
import { readSignIn, readUnanswered, signInOf, signInPath, unansweredPath, writeUnanswered } from "../../src/adapters/sync/sign-in-file.js";
import { ANN, BOB, accountGone, cli, dirOf, holds, on, otherOf, peek, r, remember, start, stop, worker } from "./sync-d-rig.js";

before(() => start("sync-d-copied"));
after(stop);

const real: FetchLike = (url, init) => fetch(url, init);
const placeIn = (home: string): string => placeOf({ HOME: dirOf(home), USERPROFILE: dirOf(home), LOCALAPPDATA: join(dirOf(home), "AppData", "Local") });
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
  assert.match(now.text, /this memory isn't signed in on this computer: it was copied, moved or put back from a backup, or its sign-in here was removed\. Run `counterparts sync --on` to sign in again/);
  await cli("desk", ["sync", "--now"]);
  await otherOf(ANN, "anns-other");
  assert.deepEqual([holds("anns-other", his), holds("anns-other", hers), holds("bobs", hers)], [false, true, false]);

  const bob = await on("bobs", { as: BOB });
  assert.match(bob.text, /first used with another account.*Sign in with the account this memory was first used with \(a…@example\.com\)/s);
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

test("however often a path was another folder, a copy that lies at it later is signed out", async () => {
  await synced("abode");
  const kept = (n: number): string => dirOf(`kept-${String(n)}`);
  for (const n of [1, 2, 3]) {
    cpSync(dirOf("abode"), kept(n), { recursive: true });
    renameSync(dirOf("abode"), `${kept(n)}-was`);
    renameSync(kept(n), dirOf("abode"));
    assert.equal(signedIn("abode"), "moved");
    assert.equal((await on("abode")).code, 0);
    assert.equal(signedIn("abode"), "in");
  }
  cpSync(dirOf("abode"), kept(4), { recursive: true });
  renameSync(dirOf("abode"), dirOf("the-first"));
  renameSync(kept(4), dirOf("abode"));
  assert.equal(signedIn("the-first"), "in");
  const his = await remember("abode", "/work/bobs");
  const c = counting();
  await worker("abode", undefined, c.fetch);
  await cli("abode", ["sync", "--now"], { fetch: c.fetch });
  assert.deepEqual([signedIn("abode"), c.asked], ["moved", []]);
  await otherOf(ANN, "anns-other");
  await cli("anns-other", ["sync", "--now"]);
  assert.equal(holds("anns-other", his), false);
});

test("the same folder: its inode and the time it was made, and its path where that isn't known", () => {
  const seen = (was: Partial<Folder>, now: Partial<Folder>): boolean => sameFolder({ ino: "7", made: 1_000_000, path: "/data", ...was }, { ino: "7", made: 1_000_000, path: "/data", ...now });
  const other = { path: "/other" };
  assert.deepEqual([seen({}, {}), seen({}, other), seen({}, { made: 1_000_001 }), seen({}, { made: 1_000_500 }), seen({}, { ino: "8" })], [true, true, true, false, false]);
  assert.deepEqual([seen({ made: null }, {}), seen({ made: null }, { made: null }), seen({ made: null }, other), seen({}, { made: null, ...other })], [true, true, false, false]);
  const none = { ino: "0" };
  assert.deepEqual([seen(none, none), seen(none, { ...none, ...other }), seen({ ...none, made: null }, none), seen({ ...none, made: null }, { ...none, made: null }), seen(none, {})], [true, false, false, false, false]);
});

/** Everything that could travel, the folder itself included: the same inode, dates and path, on a computer whose user is another. */
test("the very same folder on another computer isn't signed in, whatever came with it; the first one still is", async () => {
  await synced("stick");
  const file = readFileSync(signInPath(dirOf("stick")), "utf8");
  const mine = readSignIn(dirOf("stick"))!;
  for (const secret of [mine.access, mine.refresh, mine.client]) assert.ok(!file.includes(secret));
  const home = useHome(dirOf("bobs-home"));
  // A path kept in it leads to the first one's place, which isn't on his computer.
  renameSync(placeIn("home"), `${placeIn("home")}-far`);
  try {
    assert.equal(signedIn("stick"), "moved");
    const his = await remember("stick", "/work/bobs");
    const c = counting();
    await worker("stick", undefined, c.fetch);
    const now = await cli("stick", ["sync", "--now"], { fetch: c.fetch });
    assert.notEqual(now.code, 0);
    assert.deepEqual(c.asked, []);
    const [was, bob, ann] = [computer("stick"), await on("stick", { as: BOB }), await on("stick")];
    assert.match(bob.text, /first used with another account/);
    assert.equal(ann.code, 0, ann.text);
    assert.notEqual(computer("stick"), was);
    assert.equal(holds("stick", his), true);
  } finally {
    home();
    renameSync(`${placeIn("home")}-far`, placeIn("home"));
  }
  assert.deepEqual(readdirSync(placeIn("bobs-home")).map((f) => f.replace(/-[0-9a-f]{32}/, "")).sort(), ["computer", "sign-in.json"]);
});

test("the place for the key can't be written: said before anybody signs in, and nothing is on", async () => {
  await cli("shut", ["init"]);
  const home = useHome(dirOf("shut-home"));
  mkdirSync(dirname(placeIn("shut-home")), { recursive: true });
  try {
    writeFileSync(placeIn("shut-home"), "a file is in the way");
    const c = counting();
    const no = await on("shut", { fetch: c.fetch });
    assert.notEqual(no.code, 0);
    assert.match(no.text, /Not turned on: this computer's half of the sign-in is kept in .*counterparts, outside the memory's own folder.*Make that folder yours to write/);
    assert.deepEqual([c.asked, signedIn("shut"), peek("shut", (s) => s.syncRead((t) => t.on()))], [[], "none", false]);
  } finally {
    home();
  }
});

test("a home inside the memory's own folder: refused before anything is written into it", async () => {
  await cli("holds-home", ["init"]);
  const home = useHome(dirOf("holds-home"));
  try {
    assert.match((await on("holds-home")).text, /which is inside the memory's own folder/);
  } finally {
    home();
  }
  assert.equal((await cli("holds-home", ["sync"])).code, 0);
});

test("the place can't be read later: it pauses, says why, sends nothing, and goes on by itself", async () => {
  await synced("dark");
  const place = placeIn("home");
  chmodSync(place, 0o000);
  try {
    assert.equal(signedIn("dark"), "blocked");
    const c = counting();
    await worker("dark", undefined, c.fetch);
    const now = await cli("dark", ["sync", "--now"], { fetch: c.fetch });
    assert.match(now.text, /this computer's half of the sign-in can't be read, so nothing is sent or read\. Make the folder .*counterparts yours to read again, and sync goes on by itself/);
    assert.match((await on("dark", { fetch: c.fetch })).text, /Not turned on: this computer's half/);
    assert.deepEqual(c.asked, []);
  } finally {
    chmodSync(place, 0o700);
  }
  assert.equal((await cli("dark", ["sync", "--now"])).code, 0);
  chmodSync(place, 0o000);
  try {
    assert.match((await cli("dark", ["sync", "--off"])).text, /signed out\. The memory here is whole\.\s+Your online account couldn't be told, so your account page still lists this computer: choose Disconnect/);
  } finally {
    chmodSync(place, 0o700);
  }
});

test("another database put into a signed-in folder isn't signed in by it", async () => {
  await synced("hers");
  await synced("his", BOB);
  for (const f of readdirSync(dirOf("his")).filter((x) => x.startsWith("counterparts.sqlite"))) rmSync(join(dirOf("his"), f));
  cpSync(join(dirOf("hers"), "counterparts.sqlite"), join(dirOf("his"), "counterparts.sqlite"));
  assert.equal(signedIn("his"), "moved");
});

test("turning it off takes the key along, and a copy's turning off takes none", async () => {
  const keys = (): number => readdirSync(placeIn("home")).filter((f) => f.startsWith("sign-in-")).length;
  const was = keys();
  await synced("keyed");
  assert.equal(keys(), was + 1);
  assert.equal(statSync(placeIn("home")).mode & 0o777, 0o700);
  for (const f of readdirSync(placeIn("home"))) assert.equal(statSync(join(placeIn("home"), f)).mode & 0o777, 0o600);
  cpSync(dirOf("keyed"), dirOf("keyed-copy"), { recursive: true });
  await cli("keyed-copy", ["sync", "--off"]);
  assert.deepEqual([keys(), signedIn("keyed")], [was + 1, "in"]);
  // No copy of the memory has it, and none of its names.
  const out = dirOf("keyed-backup");
  await cli("keyed", ["backup", "--out", out]);
  assert.deepEqual(readdirSync(out, { recursive: true }).map(String).filter((f) => /sign-in|sessions/.test(f)), []);
  const said = await cli("keyed", ["sync"]);
  const key = (JSON.parse(readFileSync(signInPath(dirOf("keyed")), "utf8")) as { key: string }).key;
  assert.ok(!said.text.includes(key));
  await cli("keyed", ["sync", "--off"]);
  assert.equal(keys(), was);
});

test("a test that names no home of its own is refused", () => {
  const env = { HOME: "/home/somebody", COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1" };
  for (const platform of ["darwin", "linux"]) {
    assert.throws(() => placeOf(env, platform), /isn't a temporary one/);
    assert.throws(() => placeOf({ HOME: env.HOME, NODE_TEST_CONTEXT: "child" }, platform), /isn't a temporary one/);
  }
  const plain = { HOME: "/tmp/somebody", USERPROFILE: "/tmp/u" };
  assert.deepEqual(
    [placeOf(plain, "darwin"), placeOf(plain, "linux"), placeOf({ ...plain, XDG_STATE_HOME: "/tmp/state" }, "linux"), placeOf({ ...plain, XDG_STATE_HOME: "not/whole" }, "linux"), placeOf({ ...plain, LOCALAPPDATA: "/tmp/local" }, "win32")],
    ["/tmp/somebody/Library/Application Support/counterparts", "/tmp/somebody/.local/state/counterparts", "/tmp/state/counterparts", "/tmp/somebody/.local/state/counterparts", "/tmp/local/counterparts"],
  );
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
        assert.match(said.text, /counterparts backup --out <folder>.*close every other app.*counterparts import/);
        assert.deepEqual(c.asked.filter((p) => p !== "/sync/identity" && !p.startsWith("/oauth")), []);
      }
    }
    assert.equal(peek(name, (s) => s.syncRead((t) => accountOf(t))), null);
    await otherOf(BOB, "bobs-other");
    assert.equal(holds("bobs-other", id), false);
  });

test("an account deleted and made again with the same address: it says so, and what it says to do works", async () => {
  const cat = "cat@example.com";
  const before = await synced("again", cat);
  await accountGone(cat);
  await cli("again", ["sync", "--now"]);
  const since = await remember("again", "/work/again", "The cat door was painted green.");
  const no = await on("again", { as: cat });
  assert.notEqual(no.code, 0);
  assert.match(no.text, /an older account that had the same address, cat@example\.com.*counterparts backup --out <folder>.*counterparts import <file>/s);
  assert.doesNotMatch(no.text, /sign out|first used with/i);

  const out = dirOf("again-copy");
  assert.equal((await cli("again", ["backup", "--out", out])).code, 0);
  const file = readdirSync(out, { recursive: true }).map(String).find((f) => f.endsWith(".sqlite"))!;
  const came = await cli("again", ["import", join(out, file), "--yes", "--nothing-is-open"]);
  assert.equal(came.code, 0, came.text);
  const yes = await on("again", { as: cat });
  assert.equal(yes.code, 0, yes.text);
  await otherOf(cat, "cats-other");
  await cli("cats-other", ["sync", "--now"]);
  assert.deepEqual([before, since].map((id) => [holds("again", id), holds("cats-other", id)]), [[true, true], [true, true]]);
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
