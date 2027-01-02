/**
 * A SIGN-IN AND ITS KEY, in files alone: no server, so that it runs on Windows
 * too (`adapters/sync/this-computer.ts`). Invented tokens; the home is this
 * test's own, and so is the other computer's.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { syncKeyFindings } from "../src/adapters/claude-code/doctor-sync.js";
import { folderNow, noteHere, sameFolder } from "../src/adapters/sync/here.js";
import { forgetSignIn, keptIn, readSignIn, signInOf, signInPath, strayKeys, sweepLeftovers, writeSignIn } from "../src/adapters/sync/sign-in-file.js";
import type { SignIn } from "../src/adapters/sync/sign-in-file.js";
import { HttpLog } from "../src/adapters/sync/http-log.js";
import { signOutOf } from "../src/adapters/sync/sign-in.js";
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
/** What Linux and Windows say of a folder is only seen in their runs. */
test("a folder's own time is known, or its path stands in for it", () => {
  // One just made says nothing yet: its last change is the same moment.
  Bun.sleepSync(20);
  mkdirSync(join(root, "later"));
  const f = folderNow(root);
  if (process.env["CI"] !== undefined) console.log(`this disk (${process.platform}): a folder ${f.made === null ? "has no time of making" : "says when it was made"}, its number ${f.ino === "0" ? "missing" : "known"}`);
  expect(sameFolder(f, folderNow(root))).toBe(true);
});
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

test("a check value that was cut short is refused, as is one changed byte", () => {
  const dir = signedIn();
  const locked = JSON.parse(readFileSync(signInPath(dir), "utf8")) as { tag: string };
  const tag = Buffer.from(locked.tag, "base64");
  const turned = Buffer.from(tag);
  turned[0] = (turned[0] ?? 0) ^ 1;
  for (const t of [tag.subarray(0, 4), tag.subarray(0, 12), turned]) {
    writeFileSync(signInPath(dir), JSON.stringify({ ...locked, tag: t.toString("base64") }));
    expect(is(dir)).toBe("moved");
  }
  writeFileSync(signInPath(dir), JSON.stringify(locked));
  expect(is(dir)).toBe("in");
});

test("what a kill left goes at the next turning on: ours alone, a day old, and never a key that may still be used", () => {
  const dir = signedIn();
  const at = placeOf();
  const own = readdirSync(at).find((n) => n.startsWith("sign-in-"))!;
  const key = JSON.parse(readFileSync(join(at, own), "utf8")) as { key: string; folder: object };
  const put = (name: string, text: string, old = true): string => {
    writeFileSync(name, text);
    if (old) utimesSync(name, 1, 1);
    return name;
  };
  const name = (c: string): string => join(at, `sign-in-${c.repeat(32)}.json`);
  utimesSync(join(at, own), 1, 1);
  const goes = [
    put(`${name("a")}.41.tmp`, "half"), put(join(at, "computer.41.tmp"), "half"), put(join(at, `try-${"a".repeat(16)}`), "x"),
    put(`${signInPath(dir)}.41.tmp`, "half"),
    // The folder is there, and goes by another.
    put(name("b"), JSON.stringify(key)),
  ];
  const stays = [
    join(at, own), put(name("c"), JSON.stringify(key), false), put(`${name("d")}.42.tmp`, "half", false), put(join(at, "notes.41.tmp"), "the person's"),
    // Its memory was moved, or is on a disk that isn't in.
    put(name("e"), JSON.stringify({ ...key, folder: { ...key.folder, path: join(root, "elsewhere") } })),
  ];
  expect(strayKeys()).toHaveLength(3);
  sweepLeftovers(dir);
  expect(goes.filter((f) => existsSync(f))).toEqual([]);
  expect(stays.filter((f) => !existsSync(f))).toEqual([]);
  expect(is(dir)).toBe("in");
  const said = syncKeyFindings();
  expect(said.map((f) => f.key)).toEqual(["sync.keys"]);
  expect(JSON.stringify(said)).toContain("2 keys in");
  expect(JSON.stringify(said)).not.toContain("elsewhere");
  for (const c of ["c", "e"]) expect(JSON.stringify(said)).not.toContain(c.repeat(32));
});

test("signing out where the key can't be read says that the computer is still listed there", async () => {
  if (process.platform === "win32") return;
  const dir = signedIn();
  chmodSync(placeOf(), 0o000);
  const asked: string[] = [];
  const out = await signOutOf(dir, (url) => (asked.push(String(url)), Promise.resolve(new Response(""))));
  chmodSync(placeOf(), 0o700);
  expect([out, asked]).toEqual(["left", []]);
  expect(existsSync(signInPath(dir))).toBe(false);
});

test("under `bun test` the real home is refused even with nothing else set", () => {
  expect(() => placeOf({ HOME: "/home/ann" }, "linux")).toThrow("refused");
  expect(() => placeOf({ HOME: "/home/ann", XDG_STATE_HOME: join(root, "state") }, "linux")).not.toThrow();
});

describe("two programs renew one sign-in", () => {
  const WIRE = { "x-counterparts-sync": "1" };
  const given = (n: string, date?: string): Response => new Response(JSON.stringify({ access_token: `access-${n}`, refresh_token: `refresh-${n}`, expires_in: 900, token_type: "Bearer" }), { status: 200, headers: date === undefined ? {} : { Date: date } });
  const RAN_OUT = { ...ANNS(), until: 0 };
  /** What a program asks with once its renewal was answered with `answer`; then it is stopped. */
  async function renews(s: Store, answer: () => Promise<Response>): Promise<string | undefined> {
    let used: string | undefined;
    const log = new HttpLog({
      kept: keptIn(s), computer: "cmp_a", level: 1, account: "acc",
      fetch: (url, init) => {
        if (String(url).endsWith("/oauth/token")) return answer();
        used = new Headers(init?.headers as HeadersInit).get("authorization")?.slice("Bearer access-".length);
        return Promise.resolve(new Response("{}", { status: 500, headers: WIRE }));
      },
    });
    await log.identity().catch(() => undefined);
    return used;
  }

  test("the one asked for later is kept, whichever answer comes last", async () => {
    const dir = signedIn();
    const s = Store.open({ dir });
    try {
      for (const [slow, kept] of [["first", "b"], ["second", "b"]] as const) {
        writeSignIn(dir, RAN_OUT);
        const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
        const a = renews(s, async () => (await wait(slow === "first" ? 120 : 30), given("a")));
        await wait(20);
        // It had read the old one before the first was kept.
        const b = renews(s, async () => (await wait(slow === "first" ? 20 : 80), given("b")));
        expect([slow, await a, await b]).toEqual([slow, slow === "first" ? "b" : "a", "b"]);
        expect([slow, readSignIn(dir)?.access]).toEqual([slow, `access-${kept}`]);
      }
    } finally {
      s.close();
    }
  });

  test("a request that hung on its way, and was heard after one asked for later: the server's clock says whose lives", async () => {
    const dir = signedIn();
    const s = Store.open({ dir });
    try {
      for (const first of ["a", "b"]) {
        writeSignIn(dir, RAN_OUT);
        const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
        const a = renews(s, async () => (await wait(first === "a" ? 40 : 120), given("a", "Fri, 01 Jan 2027 10:00:36 GMT")));
        await wait(10);
        const b = renews(s, async () => (await wait(first === "a" ? 110 : 30), given("b", "Fri, 01 Jan 2027 10:00:01 GMT")));
        await Promise.all([a, b]);
        expect([first, readSignIn(dir)?.access]).toEqual([first, "access-a"]);
      }
    } finally {
      s.close();
    }
  });

  test("told to try again, it waits for the other program's and goes on with that; with none, it is offline and nothing is lost", async () => {
    const dir = signedIn();
    const s = Store.open({ dir });
    const busy = (): Response => new Response('{"error":"temporarily_unavailable"}', { status: 503 });
    try {
      writeSignIn(dir, RAN_OUT);
      const used = await renews(s, () => {
        setTimeout(() => keptIn(s).write({ ...ANNS("other"), given: Date.now() }, RAN_OUT), 300);
        return Promise.resolve(busy());
      });
      expect(used).toBe("other");
      writeSignIn(dir, RAN_OUT);
      expect(await renews(s, () => Promise.resolve(busy()))).toBeUndefined();
      expect(readSignIn(dir)?.refresh).toBe("refresh-1");
    } finally {
      s.close();
    }
  });

  test("turned off, or off and on again meanwhile: a late answer puts nothing back", async () => {
    const dir = signedIn();
    const s = Store.open({ dir });
    try {
      for (const then of [() => forgetSignIn(dir), () => writeSignIn(dir, { ...ANNS("new"), client: "another" })]) {
        writeSignIn(dir, RAN_OUT);
        expect(await renews(s, () => (then(), Promise.resolve(given("late"))))).toBeUndefined();
        expect([undefined, "access-new"]).toContain(readSignIn(dir)?.access);
      }
    } finally {
      s.close();
    }
  });
});
