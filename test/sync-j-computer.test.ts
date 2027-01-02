/**
 * WHAT SYNC KEEPS IN FILES OF THIS COMPUTER'S: the sign-in, and which folder it
 * is for (`adapters/sync/sign-in-file.ts`, `here.ts`). No server in it, so that
 * it runs on Windows too, where files behave otherwise (`windows.yml`, `sync`).
 * Invented tokens.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { cpSync, closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

import { hereNow, isHere, noteHere } from "../src/adapters/sync/here.js";
import { forgetSignIn, keptIn, readSignIn, readUnanswered, signInOf, signInPath, writeSignIn, writeUnanswered } from "../src/adapters/sync/sign-in-file.js";
import type { SignIn } from "../src/adapters/sync/sign-in-file.js";
import { Store } from "../src/core/store/index.js";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "counterparts-sync-j-computer-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const signIn = (n: string): SignIn => ({ origin: "https://memory.example", client: "cli", access: `access-${n}`, refresh: `refresh-${n}`, until: 2_000_000_000_000 });
function within<T>(dir: string, f: (s: Store) => T): T {
  const store = Store.open({ dir });
  try {
    return f(store);
  } finally {
    store.close();
  }
}
/** A store somebody signed in from. */
function signedIn(name = "store"): string {
  const dir = join(root, name);
  within(dir, (s) => {
    writeSignIn(dir, signIn("1"));
    s.syncStep((t) => noteHere(t, dir));
  });
  return dir;
}
const how = (dir: string): string => within(dir, (s) => signInOf(s).is);

describe("the sign-in's file", () => {
  test("written, replaced by a renewal while somebody has it open, and forgotten; nothing half-written is left", () => {
    const dir = signedIn();
    within(dir, (s) => {
      const open = openSync(signInPath(dir), "r");
      try {
        expect(keptIn(s).write(signIn("2"), signIn("1"))).toEqual(signIn("2"));
      } finally {
        closeSync(open);
      }
      // One that asked with the earlier sign-in replaces and forgets nothing.
      expect(keptIn(s).write(signIn("3"), signIn("1"))).toEqual(signIn("2"));
      expect(keptIn(s).forget(signIn("1"))).toEqual(signIn("2"));
      expect(readdirSync(dirname(signInPath(dir)))).toEqual(["sign-in.json"]);
      expect(keptIn(s).forget(signIn("2"))).toBeNull();
      expect(readSignIn(dir)).toBeNull();
      forgetSignIn(dir);
    });
  });

  // Windows has no such modes: who may read the file is the folder's, which is the person's own.
  test.skipIf(process.platform === "win32")("is the person's alone to read", () => {
    const dir = signedIn();
    expect(statSync(signInPath(dir)).mode & 0o777).toBe(0o600);
    expect(statSync(dirname(signInPath(dir))).mode & 0o777).toBe(0o700);
  });
});

describe("which folder this is", () => {
  test("the same one is known again, after writing in it, and once it was moved on its disk", () => {
    const dir = signedIn();
    expect(how(dir)).toBe("in");
    mkdirSync(join(dir, "sessions", "later"), { recursive: true });
    expect(how(dir)).toBe("in");
    const moved = join(root, "moved");
    renameSync(dir, moved);
    expect(how(moved)).toBe("in");
  });

  test("a copy, and one put where the first was, are other folders: the sign-in and an unanswered one count as none", () => {
    const dir = signedIn();
    writeUnanswered(dir, { signIn: signIn("9"), account: { id: "acc_1", email: "odile@example.com" }, code: "123456", until: 2_000_000_000_000 });
    expect(readUnanswered(dir)?.code).toBe("123456");
    const copy = join(root, "copy");
    cpSync(dir, copy, { recursive: true });
    expect([how(copy), readUnanswered(copy)]).toEqual(["moved", null]);
    expect(how(dir)).toBe("in");
    renameSync(dir, join(root, "away"));
    renameSync(copy, dir);
    expect(how(dir)).toBe("moved");
  });

  test("Node and bun say the same of one folder", () => {
    const node = Bun.which("node");
    const version = node === null ? [0, 0] : Bun.spawnSync([node, "--version"]).stdout.toString().slice(1).split(".").map(Number);
    if (node === null || version[0]! < 22 || (version[0] === 22 && version[1]! < 15)) return;
    const dir = signedIn();
    const src = (p: string): string => JSON.stringify(pathToFileURL(join(import.meta.dir, "..", "src", p)).href);
    const ran = Bun.spawnSync([node, "--import", pathToFileURL(join(import.meta.dir, "..", "src", "adapters", "node-hooks.mjs")).href, "--input-type=module", "-e", `const { hereNow } = await import(${src("adapters/sync/here.ts")}); console.log(JSON.stringify(hereNow(${JSON.stringify(dir)})));`], { env: { ...process.env } });
    expect(ran.stderr.toString().replace(/.*Warning.*\n?/g, "")).not.toContain("Error");
    const theirs = JSON.parse(ran.stdout.toString()) as ReturnType<typeof hereNow>;
    expect(theirs.ino).toBe(hereNow(dir).ino);
    expect(isHere(dir, theirs)).toBe(true);
  });

  test("on this disk a folder has a number and a time it was made, so a copy is told by more than its path", () => {
    const here = hereNow(signedIn());
    expect(here.ino).toMatch(/^[1-9]\d*$/);
    if (process.platform !== "linux") expect(here.made).not.toBeNull();
    expect(readFileSync(signInPath(join(root, "store")), "utf8")).toContain("refresh-1");
  });
});
