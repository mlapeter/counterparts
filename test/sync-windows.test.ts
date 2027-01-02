/**
 * WHAT SYNC'S SIGN-IN RELIES ON THAT ONLY WINDOWS CAN SHOW (2027-01-02): a copy
 * made with Windows' own tools is another folder, the key is nobody else's to
 * read, and a file another program has open is waited for. Runs on Windows alone
 * (`windows.yml`, `sync`). Invented tokens.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

import { noteHere } from "../src/adapters/sync/here.js";
import { forgetSignIn, keptIn, readSignIn, signInOf, signInPath, writeSignIn } from "../src/adapters/sync/sign-in-file.js";
import type { SignIn } from "../src/adapters/sync/sign-in-file.js";
import { placeOf } from "../src/adapters/sync/this-computer.js";
import { Store } from "../src/core/store/index.js";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "counterparts-sync-windows-"));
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
function signedIn(): string {
  const dir = join(root, "store");
  within(dir, (s) => {
    writeSignIn(dir, signIn("1"));
    s.syncStep((t) => noteHere(t, dir));
  });
  return dir;
}
const how = (dir: string): string => within(dir, (s) => signInOf(s).is);
const keyFile = (dir: string): string => join(placeOf(), `sign-in-${(JSON.parse(readFileSync(signInPath(dir), "utf8")) as { key: string }).key}.json`);
/** A path in PowerShell's own quotes. */
const q = (path: string): string => `'${path.replaceAll("'", "''")}'`;
const powershell = (script: string): string[] => ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", script];
function ran(cmd: string[], ok: (code: number) => boolean = (c) => c === 0): string {
  const r = Bun.spawnSync(cmd, { env: { ...process.env } });
  const text = r.stdout.toString() + r.stderr.toString();
  expect([ok(r.exitCode), ok(r.exitCode) ? "" : text]).toEqual([true, ""]);
  return text;
}

describe.skipIf(process.platform !== "win32")("on Windows", () => {
  const COPIES: readonly (readonly [string, (from: string, to: string) => void])[] = [
    // Everything NTFS keeps of a file, and the time each folder was made. Under 8 it copied.
    ["robocopy /COPYALL /DCOPY:T", (from, to) => void ran(["robocopy", from, to, "/E", "/COPYALL", "/DCOPY:T"], (c) => c < 8)],
    ["Copy-Item", (from, to) => void ran(powershell(`$ErrorActionPreference = 'Stop'; Copy-Item -LiteralPath ${q(from)} -Destination ${q(to)} -Recurse -Force`))],
  ];
  for (const [name, copy] of COPIES)
    test(`a store copied with ${name} is another folder, beside the first and in its place`, () => {
      const dir = signedIn();
      const to = join(root, "copy");
      copy(dir, to);
      expect([how(dir), how(to)]).toEqual(["in", "moved"]);
      renameSync(dir, join(root, "away"));
      renameSync(to, dir);
      expect([how(dir), how(join(root, "away"))]).toEqual(["moved", "in"]);
    }, 60_000);

  test("the key, and what is made where it belongs, is for this user, the system and administrators alone", () => {
    const allowed = (path: string): string[] =>
      ran(powershell(`$ErrorActionPreference = 'Stop'; [IO.File]::GetAccessControl(${q(path)}).Access | Where-Object { $_.AccessControlType -eq 'Allow' } | ForEach-Object { $_.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value }`)).split(/\s+/).filter((s) => s !== "");
    const me = ran(powershell("[Security.Principal.WindowsIdentity]::GetCurrent().User.Value")).trim();
    const ours = [me, "S-1-5-18", "S-1-5-32-544"];
    // The tests' place is a temporary folder, so the real one is asked with a file that has nothing in it.
    const real = join(homedir(), "AppData", "Local", `counterparts-try-${String(process.pid)}`);
    mkdirSync(real);
    try {
      writeFileSync(join(real, "empty"), "");
      for (const path of [keyFile(signedIn()), join(real, "empty")]) {
        const who = allowed(path);
        expect(who).toContain(me);
        expect([path, who.filter((s) => !ours.includes(s))]).toEqual([path, []]);
      }
    } finally {
      rmSync(real, { recursive: true, force: true });
    }
  }, 60_000);

  /** Another program has it open and shares it with readers alone, as a scanner may: it can be neither replaced nor deleted until it lets go. */
  async function held<T>(file: string, f: () => T): Promise<T> {
    const p = Bun.spawn(powershell(`$f = [IO.File]::Open(${q(file)}, 'Open', 'Read', 'Read'); [Console]::Out.WriteLine('open'); Start-Sleep -Milliseconds 900; $f.Close()`), { stdout: "pipe", env: { ...process.env } });
    await p.stdout.getReader().read();
    expect(() => rmSync(file)).toThrow();
    const out = f();
    await p.exited;
    return out;
  }
  test("renewed and turned off while another program has the files open: it waits, and nothing is left behind", async () => {
    const dir = signedIn();
    await held(signInPath(dir), () => within(dir, (s) => expect(keptIn(s).write(signIn("2"), signIn("1"))).toEqual(signIn("2"))));
    await held(signInPath(dir), () => forgetSignIn(dir));
    expect([readSignIn(dir), readdirSync(join(signInPath(dir), ".."))]).toEqual([null, []]);
    writeSignIn(dir, signIn("3"));
    const key = keyFile(dir);
    await held(key, () => forgetSignIn(dir));
    expect(readdirSync(placeOf())).not.toContain(key.split("\\").at(-1));
  }, 60_000);
});
