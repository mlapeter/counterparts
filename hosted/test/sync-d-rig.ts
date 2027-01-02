/** Invented people with computers and a browser, over the real account server on 127.0.0.1: for builder D's tests of `counterparts sync`. */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { runOnce } from "../../src/adapters/claude-code/bin/runner.js";
import { run } from "../../src/adapters/cli/index.js";
import { openServer } from "../../src/adapters/mcp/index.js";
import type { FetchLike } from "../../src/adapters/sync/http-log.js";
import { ROUND } from "../../src/adapters/sync/round.js";
import { useHome } from "./own-home.js";
import { Store } from "../../src/core/store/index.js";
import { Browser, csrfOf, followAllow, rig, signInByLink } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

export const ANN = "ann@example.com";
export const BOB = "bob@example.com";
export let root: string;
let back: () => void;
export let r: Rig;
/** For a test file's own `before` and `after`: an account server, and a folder for the computers. */
export async function start(name: string): Promise<void> {
  root = mkdtempSync(join(tmpdir(), `counterparts-${name}-`));
  back = useHome(join(root, "home"));
  r = await rig(join(root, "hosted"), { sync: true, syncLimits: { perMinute: 100_000, perHour: 100_000 } });
  writeFileSync(join(root, "claude-code.json"), "{}");
  browsers.clear();
  made.clear();
}
export async function stop(): Promise<void> {
  await r.close();
  back();
  rmSync(root, { recursive: true, force: true });
}

const browsers = new Map<string, Browser>();
/** What a person does in the browser page the command opened. */
export async function press(url: string, email: string): Promise<void> {
  const who = browsers.get(email) ?? new Browser(r.origin);
  browsers.set(email, who);
  let res = await who.go(url);
  for (let i = 0; i < 12; i += 1) {
    if (res.status === 200) {
      res = await followAllow(who, await who.form(new URL(res.url).pathname, { csrf: csrfOf(await res.text()), decision: "allow" }));
      continue;
    }
    const at = new URL(res.headers.get("location") ?? "", r.origin);
    if (at.origin !== r.origin) return void (await fetch(at));
    res = at.pathname === "/login" ? await signInByLink(r, who, email, "", at.searchParams.get("next")!) : await who.go(at.toString());
  }
  throw new Error(`the browser stopped at ${res.url}`);
}

/** Their account deleted for good, as at the end of its two weeks; the next sign-in with the address makes another. */
export async function accountGone(email: string): Promise<void> {
  await r.app.deleteAccount(r.app.accounts.personByIdentity("email", email)!);
  browsers.delete(email);
}

export const dirOf = (name: string): string => join(root, name);
interface How { readonly as?: string; readonly fetch?: FetchLike; readonly mine?: () => Promise<string>; readonly leave?: string; readonly noTerminal?: boolean }
export async function cli(name: string, args: string[], how: How = {}): Promise<{ code: number; text: string }> {
  const out: string[] = [];
  let pressed: Promise<void> = Promise.resolve();
  const code = await run([...args, "--dir", dirOf(name)], {
    io: { out: (l) => out.push(l), err: (l) => out.push(l), ...(how.noTerminal === true ? {} : { prompt: async (q: string) => (q.startsWith("Is that your account?") ? await (how.mine?.() ?? "yes") : q.startsWith("Type leave") ? (how.leave ?? "leave") : new URL(r.origin).host) }) },
    env: {},
    home: join(root, "home"),
    sync: { ...(how.fetch === undefined ? {} : { fetch: how.fetch }), open: (url) => void (pressed = press(url, how.as ?? ANN)) },
  });
  await pressed;
  return { code, text: out.join("\n") };
}
export const on = (name: string, how: How = {}): ReturnType<typeof cli> => cli(name, ["sync", "--on", "--server", r.origin], how);

export async function remember(name: string, scope = dirOf(name), text = `The kiln of ${name} was bought at an auction in spring.`): Promise<string> {
  const server = openServer({ dir: dirOf(name), session: `sess_${name}`, scope, timeZone: "UTC" });
  try {
    return String((await server.call("remember", { text })).structuredContent["id"]);
  } finally {
    server.counterpart.close();
  }
}
export function peek<T>(name: string, f: (s: Store) => T): T {
  const store = Store.open({ dir: dirOf(name) });
  try {
    return f(store);
  } finally {
    store.close();
  }
}
export const holds = (name: string, id: string): boolean => peek(name, (s) => s.row(id) !== undefined);
export const worker = (name: string, now = (): number => Date.now(), f: FetchLike = (url, init) => fetch(url, init)): ReturnType<typeof runOnce> =>
  runOnce({ config: { dataDir: dirOf(name), snapshots: { daily: false } }, embedder: null, now, sync: { fetch: f, only: true } });
/** What a killed round held until its time ran out. */
export const laterThanItsLease = (name: string): void => peek(name, (s) => s.syncStep((t) => t.set(ROUND.LEASE, null)));
/** Another computer of theirs, with everything their account has. */
export async function otherOf(email: string, name: string): Promise<void> {
  if (!peekable(name)) await cli(name, ["init"]);
  const said = await on(name, { as: email });
  assert.equal(said.code, 0, said.text);
}
const made = new Set<string>();
const peekable = (name: string): boolean => made.has(name) || !made.add(name);
