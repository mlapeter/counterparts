/**
 * WHAT SYNC KEEPS IN FILES OF THIS COMPUTER'S: the sign-in, and which folder it
 * is for (`adapters/sync/sign-in-file.ts`, `here.ts`). No server in it, so that
 * it runs on Windows too, where files behave otherwise (`windows.yml`, `sync`).
 * Invented tokens.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

import { hereNow, isHere, noteHere } from "../src/adapters/sync/here.js";
import { forgetSignIn, keptIn, readSignIn, readUnanswered, signInOf, signInPath, writeSignIn, writeUnanswered } from "../src/adapters/sync/sign-in-file.js";
import type { SignIn } from "../src/adapters/sync/sign-in-file.js";
import { openServer } from "../src/adapters/mcp/index.js";
import { setScope, writeScopes, emptyRegistry } from "../src/adapters/scopes.js";
import { noteFolder } from "../src/adapters/sync/folders.js";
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
  test("written, replaced by a renewal while another program reads it, and forgotten; nothing half-written is left", async () => {
    const dir = signedIn();
    // A scanner, or the console in another window: has it open for a moment.
    const reads = `const fs = require("node:fs"); const f = fs.openSync(${JSON.stringify(signInPath(dir))}, "r"); console.log("open"); setTimeout(() => fs.closeSync(f), 400);`;
    const reader = Bun.spawn([process.execPath, "-e", reads], { stdout: "pipe", env: { ...process.env } });
    await reader.stdout.getReader().read();
    within(dir, (s) => {
      expect(keptIn(s).write(signIn("2"), signIn("1"))).toEqual(signIn("2"));
      // One that asked with the earlier sign-in replaces and forgets nothing.
      expect(keptIn(s).write(signIn("3"), signIn("1"))).toEqual(signIn("2"));
      expect(keptIn(s).forget(signIn("1"))).toEqual(signIn("2"));
      expect(readdirSync(dirname(signInPath(dir)))).toEqual(["sign-in.json"]);
      expect(keptIn(s).forget(signIn("2"))).toBeNull();
      expect(readSignIn(dir)).toBeNull();
      forgetSignIn(dir);
    });
    await reader.exited;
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
    expect(readFileSync(signInPath(join(root, "store")), "utf8")).not.toContain("refresh-1");
  });
});

/** Real folders, as this system writes them: the tests beside this one name theirs `/work/shed`. */
describe("a person's folders", () => {
  async function saved(folder: string, scopes: string, text: string): Promise<{ readonly kinds: string[]; readonly sent: string; readonly address: unknown }> {
    const s = openServer({ dir: join(root, "store"), session: `sess_${text.length}`, scope: folder, scopesFile: scopes, timeZone: "UTC" });
    try {
      const store = s.counterpart.store;
      if (store.syncRead((t) => t.on()) !== true) store.syncStep((t) => t.turnOn());
      noteFolder(store, folder);
      const before = store.syncRead((t) => t.unsent(1_000).length) ?? 0;
      await s.call("remember", { text });
      await s.call("session_end", { handoff: `Next: ${text}` });
      const queued = (store.syncRead((t) => t.unsent(1_000)) ?? []).slice(before);
      return { kinds: queued.map((q) => q.kind), sent: queued.map((q) => q.action).join("\n"), address: store.syncRead((t) => t.addressOf(folder)) };
    } finally {
      s.counterpart.close();
    }
  }

  test("one that is off keeps its memories here, however its path was written; an open one sends, by its project's address and never its path", async () => {
    const [shed, quay] = [join(realpathSync(root), "shed"), join(realpathSync(root), "quay")];
    for (const [at, name] of [[shed, "shed"], [quay, "quay"]] as const) {
      mkdirSync(join(at, ".git"), { recursive: true });
      writeFileSync(join(at, ".git", "config"), `[remote "origin"]\n\turl = git@github.com:someone/${name}.git\n`);
      mkdirSync(join(at, "inner"));
    }
    const scopes = join(root, "scopes.json");
    // As `counterparts` writes it.
    writeScopes(scopes, setScope(emptyRegistry(), shed, "off", { at: "2026-12-01T00:00:00.000Z" }));
    expect((await saved(shed, scopes, "The shed door sticks in the rain.")).kinds).toEqual([]);
    expect((await saved(join(shed, "inner"), scopes, "The shelf inside the shed is loose.")).kinds).toEqual([]);
    const out = await saved(quay, scopes, "The quay lamp is green at night.");
    expect(out.kinds).toContain("save");
    expect(out.kinds).toContain("handoff.write");
    expect(out.address).toBe("github.com/someone/quay");
    expect(out.sent).toContain("github.com/someone/quay");
    for (const path of [quay, quay.replaceAll("\\", "/"), JSON.stringify(quay).slice(1, -1), "RUNNER~1"]) expect(out.sent).not.toContain(path);
    if (process.platform !== "win32") return;
    // Typed by hand: slashes, and a small drive letter.
    const typed = quay.replaceAll("\\", "/").replace(/^[A-Z]/, (c) => c.toLowerCase());
    writeFileSync(scopes, JSON.stringify({ version: 1, scopes: { [typed]: { mode: "off", since: "2026-12-01T00:00:00.000Z" } } }));
    expect((await saved(quay, scopes, "The quay lamp was changed on Tuesday for a brighter one.")).kinds).toEqual([]);
  });
});
