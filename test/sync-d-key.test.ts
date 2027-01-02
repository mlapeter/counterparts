/**
 * A SIGN-IN AND ITS KEY, in files alone: no server, so that it runs on Windows
 * too (`adapters/sync/this-computer.ts`). Invented tokens; the home is this
 * test's own, and so is the other computer's.
 */
import { afterEach, beforeEach, expect, test } from "bun:test";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { noteHere } from "../src/adapters/sync/here.js";
import { forgetSignIn, keptIn, readSignIn, signInOf, signInPath, writeSignIn } from "../src/adapters/sync/sign-in-file.js";
import type { SignIn } from "../src/adapters/sync/sign-in-file.js";
import { cantKeep, placeOf } from "../src/adapters/sync/this-computer.js";
import { Store } from "../src/core/store/index.js";

const NAMES = ["HOME", "USERPROFILE", "LOCALAPPDATA", "XDG_STATE_HOME"] as const;
const was = Object.fromEntries(NAMES.map((n) => [n, process.env[n]]));
let root: string;
function useHome(name: string): string {
  const home = join(root, name);
  mkdirSync(home, { recursive: true });
  Object.assign(process.env, { HOME: home, USERPROFILE: home, LOCALAPPDATA: join(home, "AppData", "Local") });
  delete process.env["XDG_STATE_HOME"];
  return placeOf();
}
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "counterparts-sync-d-key-"));
  useHome("ann");
});
afterEach(() => {
  for (const n of NAMES)
    if (was[n] === undefined) delete process.env[n];
    else process.env[n] = was[n];
  rmSync(root, { recursive: true, force: true });
});

const ANNS = (n = "1"): SignIn => ({ origin: "https://memory.example", client: "cli", access: `access-${n}`, refresh: `refresh-${n}`, until: 2_000_000_000_000 });
function within<T>(dir: string, f: (s: Store) => T): T {
  const store = Store.open({ dir });
  try {
    return f(store);
  } finally {
    store.close();
  }
}
const is = (dir: string): string => within(dir, (s) => signInOf(s).is);
function signedIn(): string {
  const dir = join(root, "store");
  within(dir, (s) => {
    expect(cantKeep(dir)).toBeNull();
    s.syncStep((t) => noteHere(t, dir));
    writeSignIn(dir, ANNS());
  });
  return dir;
}

test("the folder holds nothing that opens the account, and the key is in the user's own place, one for the sign-in's whole life", () => {
  const dir = signedIn();
  expect(is(dir)).toBe("in");
  const file = readFileSync(signInPath(dir), "utf8");
  for (const secret of ["access-1", "refresh-1", "memory.example"]) expect(file).not.toContain(secret);
  const names = readdirSync(placeOf()).sort();
  expect(names).toHaveLength(2);
  const key = (JSON.parse(readFileSync(join(placeOf(), names.find((n) => n.startsWith("sign-in-"))!), "utf8")) as { key: string }).key;
  expect(Buffer.from(key, "base64")).toHaveLength(32);
  expect(file).not.toContain(key);
  within(dir, (s) => expect(keptIn(s).write(ANNS("2"), ANNS())).toEqual(ANNS("2")));
  expect(readdirSync(placeOf()).sort()).toEqual(names);
  if (process.platform !== "win32") for (const n of names) expect(statSync(join(placeOf(), n)).mode & 0o777).toBe(0o600);
  forgetSignIn(dir);
  expect(readdirSync(placeOf())).toEqual(["computer"]);
});

test("the very same folder with another user's home: signed out, and signing in there leaves the first one's key alone", () => {
  const dir = signedIn();
  const anns = placeOf();
  const keys = readdirSync(anns).sort();
  // Her home isn't on his computer.
  renameSync(join(root, "ann"), join(root, "far"));
  useHome("bob");
  expect(is(dir)).toBe("moved");
  expect(readSignIn(dir)).toBeNull();
  within(dir, (s) => {
    expect(cantKeep(dir)).toBeNull();
    s.syncStep((t) => noteHere(t, dir));
    writeSignIn(dir, ANNS("3"));
  });
  expect(is(dir)).toBe("in");
  renameSync(join(root, "far"), join(root, "ann"));
  expect(readdirSync(anns).sort()).toEqual(keys);
});

test("the home and the store copied together: the folder is another one, so it is signed out", () => {
  const dir = signedIn();
  for (const what of ["store", "ann"]) {
    cpSync(join(root, what), join(root, `${what}-2`), { recursive: true });
    renameSync(join(root, what), join(root, `${what}-1`));
    renameSync(join(root, `${what}-2`), join(root, what));
  }
  expect(is(dir)).toBe("moved");
});

test("a key that says nothing, or another sign-in's text under it: signed out", () => {
  const dir = signedIn();
  const locked = JSON.parse(readFileSync(signInPath(dir), "utf8")) as { key: string; at: string };
  expect(existsSync(join(locked.at, `sign-in-${locked.key}.json`))).toBe(true);
  for (const change of [{ text: "AAAA" }, { key: "0".repeat(32) }, { key: "../../x" }, { at: "here" }]) {
    writeFileSync(signInPath(dir), JSON.stringify({ ...locked, ...change }));
    expect(["moved", "none"]).toContain(is(dir));
  }
});
