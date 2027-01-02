/**
 * A PERSON'S COMPUTERS AND THEIR ONLINE MEMORY, WHOLE, for the end-to-end tests
 * of sync (`sync-end-to-end*.test.ts`). Everything is done the way the person or
 * their AI does it: the memory server's tools, the `counterparts` command, the
 * background worker, the nightly run with a made-up seat, and `/mcp` online. The
 * real server runs in this process. Stores are opened from outside only to look.
 *
 * ONE MADE-UP CLOCK for the whole process (`time`), so a month takes seconds:
 * tokens run out, holds fall due and words age as they would. Only `setTimeout`
 * is real. Given back when a world closes, for the next test file in the process.
 *
 * NOTHING LEAVES THIS COMPUTER: while a world is open any address but 127.0.0.1
 * is refused, and every request of a person's computer is kept, to be searched.
 * Invented words only. Hermetic: each world is one temp folder, removed.
 */
import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { spawn } from "node:child_process";
import fs, { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { createRequire, syncBuiltinESMExports } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { runOnce } from "../../src/adapters/claude-code/bin/runner.js";
import { nightRound } from "../../src/adapters/claude-code/night-claim.js";
import { openNightCounterpart, runNight } from "../../src/adapters/claude-code/night-run.js";
import type { NightAnswer } from "../../src/adapters/claude-code/night-run.js";
import { run } from "../../src/adapters/cli/index.js";
import type { AdapterConfig } from "../../src/adapters/config.js";
import { McpServer, openServer } from "../../src/adapters/mcp/index.js";
import { NODE_HOOKS } from "../../src/adapters/runtime.js";
import type { FetchLike } from "../../src/adapters/sync/http-log.js";
import type { Seat, SeatAct } from "../../src/core/counterpart.js";
import type { NightRun } from "../../src/core/dream/index.js";
import { Store } from "../../src/core/store/index.js";
import { signInPath } from "../../src/adapters/sync/sign-in-file.js";
import { troubleOf } from "../../src/adapters/sync/round.js";
import { syncState } from "../../src/adapters/sync/state.js";
import { picture } from "../../test/sync-d-fixture.js";
import type { Computer as Pictured } from "../../test/sync-d-fixture.js";
import { sweepBefore } from "../src/move-in-merge.js";
import { tenantDir } from "../src/tenants.js";
import { rpc, tempRoot, tool } from "./helpers.js";
import { Browser, bearer, connect, csrfOf, followAllow, rig, signInByLink } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
export const ZONE = "America/Denver";
/** A Monday morning in Denver, far enough ahead that no run of these tests comes after it. */
export const START = Date.UTC(2035, 3, 2, 15);

export type Said = Record<string, unknown>;

// ── the clock ───────────────────────────────────────────────────────────────

const RealDate = Date;
const clock = { base: START, at: 0 };
/** How wrong the clock is of the computer that is at work: the server, which answers it in this process, has the right time. */
const wrongBy = new AsyncLocalStorage<number>();
const skew = (): number => wrongBy.getStore() ?? 0;
/** Goes on by itself a little, so that no two moments are one. */
const now = (): number => clock.base + Math.floor(performance.now() - clock.at) + skew();
const MadeUpDate: DateConstructor = new Proxy(RealDate, {
  construct: (d, args, to): object => Reflect.construct(d, args.length === 0 ? [now()] : args, to === MadeUpDate ? d : to) as object,
  apply: () => new RealDate(now()).toString(),
  get: (d, key) => (key === "now" ? now : Reflect.get(d, key)),
});
/** Each step of the made-up clock: when it was taken, and what it said. Empty: real time. */
let steps: { readonly real: number; readonly said: number }[] = [];
const step = (): void => void steps.push({ real: RealDate.now(), said: now() - skew() });
export const time = {
  now,
  set(at: number): void {
    clock.base = at;
    clock.at = performance.now();
    globalThis.Date = MadeUpDate;
    steps = [];
    step();
  },
  pass(ms: number): void {
    clock.base += ms;
    step();
  },
  real(): void {
    globalThis.Date = RealDate;
    steps = [];
  },
};

/**
 * THE DISK KEEPS REAL TIME, and some things are as old as their file says (a
 * session's record, a stale lock). So a file written in this world was written
 * when its clock said so. Nothing is changed outside one.
 */
const realStat = fs.statSync;
const stat = ((...args: Parameters<typeof realStat>) => {
  const s = realStat(...args);
  if (s !== undefined && typeof s.mtimeMs === "number") {
    const wrote = s.mtimeMs;
    const then = steps.filter((x) => x.real <= wrote + 5).at(-1);
    if (then !== undefined) s.mtimeMs = Math.min(now(), then.said + Math.max(0, wrote - then.real) + skew());
  }
  return s;
}) as typeof realStat;
if (process.versions["bun"] === undefined) {
  fs.statSync = stat;
  syncBuiltinESMExports();
} else {
  // Not an import that waits: the files after this one would then be read inside a test.
  const { mock } = createRequire(import.meta.url)("bun:test") as { mock: { module(name: string, made: () => unknown): void } };
  const as = { ...fs, statSync: stat };
  mock.module("node:fs", () => ({ ...as, default: as }));
}

/**
 * THE SERVER PUTS TWO MEMORIES TOGETHER IN A PROCESS OF ITS OWN, with an
 * environment of its own, and real time in it: a delete an hour old would be
 * years old there. So this runtime is started by way of a script that first
 * sets that process's clock to ours. Returns what puts the real one back.
 */
function childrenKeepOurTime(root: string): () => void {
  const real = process.execPath;
  const bun = process.versions["bun"] !== undefined;
  const dir = mkdtempSync(join(root, "clock-"));
  const clock = join(dir, "clock.mjs");
  const by = now() - RealDate.now();
  writeFileSync(clock, `const Real = Date; const now = () => Real.now() + ${String(by)}; globalThis.Date = new Proxy(Real, { construct: (d, a, to) => Reflect.construct(d, a.length === 0 ? [now()] : a, to), get: (d, k) => (k === "now" ? now : Reflect.get(d, k)) });\n`);
  const exe = join(dir, bun ? "bun" : "node");
  writeFileSync(exe, `#!/bin/sh\nexec '${real}' ${bun ? "--preload" : "--import"}='${clock}' "$@"\n`, { mode: 0o755 });
  process.execPath = exe;
  return () => void (process.execPath = real);
}

// ── the world ───────────────────────────────────────────────────────────────

export interface Sent {
  readonly from: string;
  readonly path: string;
  /** Address, headers and body: everything of it. */
  readonly all: string;
}

export class World {
  readonly root: string;
  readonly r: Rig;
  readonly sent: Sent[] = [];
  readonly machines: Machine[] = [];
  readonly people: Person[] = [];
  /** Every word given to a tool, and the memory it became. */
  readonly told: { readonly words: string; readonly id: string | null }[] = [];
  /** The texts saved as memories, as JSON writes them. */
  private readonly saved: string[] = [];
  /** Each memory somebody asked to delete, with all it said until then. */
  readonly removed = new Map<string, string>();
  /** By name, each memory that was at some time on one computer only (K-7, K-9): a wording of it goes to the others without the link to it, so that link is not compared. Any other is. */
  readonly alone = new Set<string>();
  private readonly remove: () => void;
  private readonly net: typeof globalThis.fetch;
  private readonly env: Record<string, string | undefined>;

  private constructor(root: string, remove: () => void, r: Rig, net: typeof globalThis.fetch, env: Record<string, string | undefined>) {
    this.root = root;
    this.remove = remove;
    this.r = r;
    this.net = net;
    this.env = env;
  }

  static async open(label: string, start = START): Promise<World> {
    const { root, remove } = tempRoot(`e2e-${label}`);
    const net = globalThis.fetch;
    globalThis.fetch = ((to: string | URL | Request, init?: RequestInit) => {
      const { hostname } = new URL(to instanceof Request ? to.url : String(to));
      if (hostname !== "127.0.0.1") throw new Error(`a test asked for ${hostname}`);
      return net(to, init);
    }) as typeof globalThis.fetch;
    const env = Object.fromEntries(["COUNTERPARTS_DATA_DIR", "COUNTERPARTS_CONFIG", "COUNTERPARTS_UPDATE_CHECK"].map((k) => [k, process.env[k]]));
    process.env["COUNTERPARTS_DATA_DIR"] = join(root, "never");
    process.env["COUNTERPARTS_UPDATE_CHECK"] = "off";
    delete process.env["COUNTERPARTS_CONFIG"];
    time.set(start);
    try {
      return new World(root, remove, await rig(join(root, "hosted"), { sync: true, moveIn: true }), net, env);
    } catch (err) {
      time.real();
      globalThis.fetch = net;
      throw err;
    }
  }

  async close(): Promise<void> {
    await this.r.close();
    time.real();
    globalThis.fetch = this.net;
    for (const [k, v] of Object.entries(this.env)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    this.remove();
  }

  person(email: string): Person {
    const p = new Person(this, email);
    this.people.push(p);
    return p;
  }

  /** Time goes by, and the server's own timer comes round. */
  async pass(ms: number): Promise<void> {
    for (const p of this.people) if (this.removed.size > 0 && p.online.used) await this.takenOver(p.online);
    time.pass(ms);
    // What the server's own ten-minute timer does.
    await this.r.app.finishDueHolds();
    // And the one after it, which writes an erase's files anew: the store's own, then the index's (`src/rewrite.ts`).
    for (let i = 0; i < 4 && (await this.r.app.rewriteFiles()) > 0; i += 1);
    sweepBefore(this.r.app.tenants.root, now());
    for (const p of this.people) if (p.online.talked) await p.online.worker();
  }

  /**
   * A TITLE A NEWER WORDING TOOK OVER, and may keep: a new wording takes the title of the old one when it fits, on a single
   * computer too, and it stays when the old one is deleted afterwards. Here it may where the newer wording was there as the
   * delete was made, or had reached the account before the old one was erased there: others have it under that title by then.
   * One that no one else had heard of by the erase has no such excuse (`deletes.ts#dropTakenOver`).
   */
  private readonly titles = new Set<string>();
  async takenOver(p: Place): Promise<void> {
    for (const [id, said] of this.removed)
      for (const t of await p.look((s) => (stands(s, id).is === "erased" ? [] : titlesOfOthers(s, id)))) if (said.includes(JSON.stringify(t).slice(1, -1))) this.titles.add(t);
  }

  /** A few quiet minutes, in which the server writes anew what an erase left in a store's files: the word index waits for one without a call. */
  async quiet(): Promise<void> {
    for (let i = 0; i < 4; i += 1) {
      time.pass(61_000);
      await this.r.app.rewriteFiles();
    }
  }

  heard(args: Said, out: Said): Said {
    // A night, or an answer's reason, may quote a memory word for word: that is no other place where its words were said.
    const quotes = typeof args["phase"] === "string" || args["settle"] !== undefined;
    this.told.push({ words: quotes ? this.saved.reduce((w, t) => w.replaceAll(t, " | "), JSON.stringify(args)) : JSON.stringify(args), id: typeof out["id"] === "string" ? out["id"] : null });
    if (typeof args["text"] === "string" && !quotes) this.saved.push(JSON.stringify(args["text"]).slice(1, -1));
    return out;
  }

  /**
   * THE END OF A STORY: where a memory is erased, no words of it are left, byte for byte, in that computer's whole home
   * folder or in the account, whichever computer the delete was made on. Words are three in a row that were said of nothing else.
   * Allowed, and nothing more: a title a newer wording took over in time (`takenOver`); `snapshots/`, the copy from before sync that the person is told of and its day.
   */
  async nothingOfErased(places?: readonly Place[]): Promise<void> {
    const everywhere: Place[] = [...this.machines, ...this.people.map((x) => x.online).filter((x) => x.used)];
    // The same words said on two computers are one memory with two ids: none of them is somebody else's words.
    const same = new Map<string, Set<string>>();
    for (const p of everywhere)
      for (const names of await p.look((s) => [...this.removed.keys()].map((id) => [id, ...(s.syncRead((t) => [t.here(id), ...t.otherNames(t.here(id))]) ?? [])])))
        for (const x of names) same.set(x, new Set([...(same.get(x) ?? []), ...names]));
    await this.quiet();
    const wrong: string[] = [];
    for (const p of places ?? everywhere) {
      if (p instanceof Online && !p.used) continue;
      // One that never came here, along the way: this place may not have heard of its erase yet, and then it may still be taken
      // back, and a night that quotes it with it. At the end everybody has.
      const gone = await p.look((s) => [...this.removed].filter(([id]) => ((is) => is === "erased" || (is === "never here" && places === undefined))(stands(s, id).is)));
      if (gone.length === 0) continue;
      const ids = new Set(gone.flatMap(([id]) => [id, ...(same.get(id) ?? [])]));
      // Where the other of two such ids stands by itself still, or is on its own delete and not through with it, its words are there by right.
      const standing = new Set(await p.look((s) => [...ids].filter((id) => !s.isErased(id) && (s.row(id)?.body ?? "") !== "")));
      const others = new Set(this.told.filter((x) => x.id === null || !ids.has(x.id) || standing.has(x.id)).flatMap((x) => inRows(x.words)));
      for (const t of this.titles) for (const row of inRows(t)) others.add(row);
      const words = [...new Set(gone.flatMap(([, said]) => inRows(said)))].filter((r) => !others.has(r));
      const found = searched(p instanceof Machine ? p.home : join(this.root, "hosted"), words);
      for (const [row, files] of found) {
        const left = files.filter((f) => !(p instanceof Machine && f.startsWith("snapshots/")));
        if (left.length > 0) wrong.push(`${p.name}: "${row}" is still in ${left.join(", ")}${await whereIn(p, row)}`);
      }
    }
    assert.deepEqual(wrong, []);
  }

  /** Every request whose address, headers or body says this. */
  requestsSaying(words: string): string[] {
    return this.sent.filter((s) => says(s.all, words)).map((s) => `${s.from} ${s.path}`);
  }
}

/** Three words in a row, each such row of a text. */
function inRows(text: string): string[] {
  const words = text.toLowerCase().match(/[a-z0-9'-]+|[^a-z0-9' -]/g) ?? [];
  return words.slice(2).map((_, i) => words.slice(i, i + 3)).filter((r) => r.every((x) => /^[a-z0-9]/.test(x))).map((r) => r.join(" "));
}

/** Which tables say so, and the row. */
async function whereIn(p: Place, words: string): Promise<string> {
  const at = await p.look((s) => s.syncRead((t) => t.db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'").flatMap(({ name }) => t.db.all<Record<string, unknown>>(`SELECT * FROM "${name}"`).filter((row) => says(JSON.stringify(row), words)).map((row) => `${name} ${String(row["id"] ?? row["key"] ?? row["memory_id"] ?? "")}`))));
  return at === undefined || at === null || at.length === 0 ? " (in no row)" : ` (${at.slice(0, 4).join(", ")})`;
}

/** Whatever the case, and as JSON writes it. */
const says = (text: string, words: string): boolean => text.toLowerCase().includes(words.toLowerCase());

/** The files under a folder that hold these words, byte for byte in any case (UTF-8 or UTF-16), SQLite's write-ahead files included. */
export const filesSaying = (dir: string, words: string): string[] => searched(dir, [words]).get(words) ?? [];
/** The same for many, each file read once. */
function searched(dir: string, words: readonly string[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  if (!existsSync(dir)) return out;
  for (const f of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!f.isFile()) continue;
    const at = join(f.parentPath, f.name);
    const text = readFileSync(at).toString("latin1").toLowerCase();
    for (const w of words) {
      const low = w.toLowerCase();
      if (text.includes(low) || text.includes([...low].join("\0"))) out.set(w, [...(out.get(w) ?? []), at.slice(dir.length + 1)]);
    }
  }
  return out;
}

export class Person {
  readonly world: World;
  readonly email: string;
  readonly browser: Browser;
  /** Their AI on the phone. */
  readonly online: Online;
  constructor(world: World, email: string) {
    this.world = world;
    this.email = email;
    this.browser = new Browser(world.r.origin);
    this.online = new Online(this);
  }

  async computer(name: string): Promise<Machine> {
    const m = new Machine(this, name);
    this.world.machines.push(m);
    assert.equal((await m.cli(["init"])).code, 0);
    return m;
  }

  /** What they do in the browser page a command opened. */
  async press(url: string, decision: "allow" | "deny" = "allow"): Promise<void> {
    const { r } = this.world;
    let res = await this.browser.go(url);
    for (let i = 0; i < 12; i += 1) {
      if (res.status === 200) {
        const html = await res.text();
        if (!html.includes("decision")) break;
        res = await followAllow(this.browser, await this.browser.form(new URL(res.url).pathname, { csrf: csrfOf(html), decision }));
        continue;
      }
      const at = new URL(res.headers.get("location") ?? "", r.origin);
      if (at.origin !== r.origin) return void (await fetch(at));
      res = at.pathname === "/login" ? await signInByLink(r, this.browser, this.email, "", at.searchParams.get("next")!) : await this.browser.go(at.toString());
    }
    throw new Error(`the browser stopped at ${res.url}: ${String(res.status)}`);
  }

  /** Their computers, a line for each, as their account page lists them. */
  async computers(): Promise<string[]> {
    await this.page();
    const html = await (await this.browser.go("/account")).text();
    return [...html.matchAll(/<li><strong>Sync: (.*?)<\/li>/gsu)].map((m) => m[1]!.replace(/<details.*?<\/details>/su, "").replace(/<[^>]*>/gu, " ").replace(/\s+/gu, " ").trim());
  }

  /** Signed in at their account page, and the token its forms carry. */
  private async page(): Promise<string> {
    let res = await this.browser.go("/account");
    if (res.status !== 200) {
      await signInByLink(this.world.r, this.browser, this.email, "", "/account");
      res = await this.browser.go("/account");
    }
    return csrfOf(await res.text());
  }
  /** "Bring your local memory": the command's file, sent by the account page; `together` is its second button. */
  async moveIn(from: Machine, together = false): Promise<{ readonly status: number; readonly body: Said }> {
    const file = join(from.home, `up-${String(time.now())}`);
    const out = await from.cli(["export", "--move-up", file]);
    assert.equal(out.code, 0, out.text);
    const made = readdirSync(from.home).find((f) => join(from.home, f).startsWith(file))!;
    const headers = { origin: this.world.r.origin, "content-type": "application/octet-stream", "x-csrf-token": await this.page(), ...(together ? { "x-put-together": "1" } : {}) };
    const back = childrenKeepOurTime(this.world.root);
    try {
      const res = await this.browser.go("/account/import", { method: "POST", headers, body: new Uint8Array(readFileSync(join(from.home, made))) });
      return { status: res.status, body: (await res.json()) as Said };
    } finally {
      back();
    }
  }
  /** "Undo", on the same page. */
  async undoMoveIn(): Promise<{ readonly status: number; readonly text: string }> {
    const res = await this.browser.form("/account/import/undo", { csrf: await this.page() });
    return { status: res.status, text: await res.text() };
  }

  get storeId(): string {
    const { accounts } = this.world.r.app;
    return accounts.person(accounts.personByIdentity("email", this.email)!)!.storeId!;
  }
  /** The folder of their account on the server. */
  get tenant(): string {
    return tenantDir(this.world.r.app.tenants.root, this.storeId);
  }
}

/** One place a memory is kept, as a test looks at it: a computer, or the account. */
export interface Place {
  readonly name: string;
  readonly world: World;
  tool(name: string, args: Said, at?: string): Promise<Said>;
  look<T>(fn: (s: Store) => T): Promise<T>;
}

export class Online implements Place {
  readonly name = "online";
  private readonly of: Person;
  /** Somebody used it, or a computer syncs with it. */
  get used(): boolean {
    return this.r.app.accounts.personByIdentity("email", this.of.email) != null && this.of.storeId !== undefined;
  }
  /** Said or asked something since its worker last ran. */
  talked = false;
  private signedIn: { access: string; refresh: string; client: string } | null = null;
  private session: string | null = null;
  private woke = 0;
  constructor(of: Person) {
    this.of = of;
  }
  get world(): World {
    return this.of.world;
  }

  private get r(): Rig {
    return this.of.world.r;
  }

  /** The server's background worker on this store, as it runs after a conversation: the rig starts none (`oauth-rig.ts`). In this process, for its clock. */
  async worker(): Promise<void> {
    this.talked = false;
    const configPath = join(this.of.tenant, "config.json");
    const out = await runOnce({ config: JSON.parse(readFileSync(configPath, "utf8")) as AdapterConfig, embedder: null, build: null, configPath, session: String(this.session) });
    assert.equal(out.ran, true, String(out.code));
  }

  /** A new conversation. */
  async wake(): Promise<Said> {
    const out = await this.raw("wake", {});
    this.session = String(out["session"]);
    this.woke = now();
    return out;
  }

  async tool(name: string, args: Said): Promise<Said> {
    // A conversation a day.
    if (this.session === null || now() - this.woke > DAY) await this.wake();
    const out = await this.raw(name, { session: this.session, ...args });
    this.talked = true;
    assert.equal(out["sessionRefused"], undefined, JSON.stringify(out).slice(0, 400));
    return this.of.world.heard(args, out);
  }

  private async raw(name: string, args: Said): Promise<Said> {
    if (this.signedIn === null) {
      const c = await connect(this.r, { email: this.of.email, browser: new Browser(this.r.origin) });
      this.signedIn = { access: c.access, refresh: c.refresh, client: c.clientId };
    }
    const url = `${this.r.origin}/mcp`;
    if ((await rpc(url, "ping", undefined, bearer(this.signedIn.access))).status === 401) await this.renew(this.signedIn);
    return await tool(url, name, args, bearer(this.signedIn.access));
  }

  private async renew(s: { access: string; refresh: string; client: string }): Promise<void> {
    const res = await fetch(`${this.r.origin}/oauth/token`, { method: "POST", body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: s.refresh, client_id: s.client, resource: `${this.r.origin}/mcp` }) });
    const said = (await res.json()) as { access_token?: string; refresh_token?: string };
    if (said.access_token === undefined) {
      this.signedIn = null;
      const c = await connect(this.r, { email: this.of.email, browser: new Browser(this.r.origin) });
      this.signedIn = { access: c.access, refresh: c.refresh, client: c.clientId };
      return;
    }
    s.access = said.access_token;
    s.refresh = said.refresh_token ?? s.refresh;
  }

  look<T>(fn: (s: Store) => T): Promise<T> {
    return this.r.app.tenants.withTenant(this.of.storeId, {}, async (_t, server) => fn(server.counterpart.store));
  }
}

/** What the made-up seat does in each act of a night, with the tools a real one is given. */
export type Call = (tool: string, args: Said) => Promise<Said>;
export type Acts = Partial<Record<SeatAct, (call: Call) => Promise<void>>>;

export class Machine implements Place {
  readonly of: Person;
  readonly name: string;
  readonly home: string;
  readonly dir: string;
  readonly config: string;
  /** The folder they usually work in. */
  readonly work: string;
  /** With no network every request fails. */
  offline = false;
  /** Stands between this computer and the server: may answer for it, throw, or let it through. */
  wire: ((path: string, go: () => Promise<Response>, body: string) => Promise<Response>) | null = null;
  /** Its clock is wrong by this, ms. */
  skew = 0;
  private nights = 0;

  /** What runs on this computer has its clock, and the folders of whoever uses it. */
  private async here<T>(fn: () => Promise<T>): Promise<T> {
    const env = { ...this.env };
    const was = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]));
    Object.assign(process.env, env);
    try {
      return await wrongBy.run(this.skew, fn);
    } finally {
      for (const [k, v] of Object.entries(was)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  }
  /** The user's own places on this computer: macOS's by HOME, Linux's and Windows's by name. */
  private get env(): Record<string, string> {
    return { HOME: this.home, XDG_STATE_HOME: join(this.home, ".local", "state"), LOCALAPPDATA: join(this.home, "AppData", "Local") };
  }

  constructor(of: Person, name: string) {
    this.of = of;
    this.name = name;
    // `of.world.root` is all it needs of them (`sync-end-to-end-kid.ts`).
    this.home = join(of.world.root, "computers", name);
    this.dir = join(this.home, ".counterparts", "store");
    this.config = join(this.home, ".counterparts", "claude-code.json");
    this.work = this.folder("everyday");
    mkdirSync(join(this.home, ".counterparts"), { recursive: true });
    writeFileSync(this.config, JSON.stringify(this.settings));
  }

  get settings(): AdapterConfig {
    return { dataDir: this.dir, timeZone: ZONE, injectionBudgetBytes: 9_000, snapshots: { enabled: false, dir: join(this.home, "snapshots") } } as AdapterConfig;
  }

  get world(): World {
    return this.of.world;
  }

  /** A folder of theirs; with `remote` a git repository. */
  folder(name: string, remote?: string): string {
    const at = join(this.home, "work", name);
    mkdirSync(at, { recursive: true });
    if (remote !== undefined) {
      mkdirSync(join(at, ".git"), { recursive: true });
      writeFileSync(join(at, ".git", "config"), `[remote "origin"]\n\turl = ${remote}\n`);
    }
    return at;
  }

  readonly fetch: FetchLike = async (url, init) => {
    const body = typeof init.body === "string" ? init.body : "";
    const path = new URL(url).pathname;
    if (this.offline) throw new TypeError("no network");
    this.of.world.sent.push({ from: this.name, path, all: `${url}\n${JSON.stringify(init.headers ?? {})}\n${body}` });
    const go = (): Promise<Response> => fetch(url, init);
    return this.wire === null ? await go() : await this.wire(path, go, body);
  };

  // ── what the person types ─────────────────────────────────────────────────

  async cli(args: string[], answers: { press?: "allow" | "deny"; mine?: string | (() => Promise<string>); typed?: string; as?: Person } = {}): Promise<{ code: number; text: string }> {
    const out: string[] = [];
    let pressed: Promise<void> = Promise.resolve();
    const code = await this.here(() => run([...args, ...(args[0] === "sync" || args[0] === "scope" ? [] : ["--dir", this.dir])], {
      io: {
        out: (l) => out.push(l),
        err: (l) => out.push(l),
        prompt: async (q: string) => (q.startsWith("Is that your account?") ? (typeof answers.mine === "function" ? await answers.mine() : (answers.mine ?? "yes")) : (answers.typed ?? new URL(this.of.world.r.origin).host)),
      },
      env: { ...this.env, COUNTERPARTS_CONFIG: this.config },
      home: this.home,
      sync: { fetch: this.fetch, open: (url) => void (pressed = wrongBy.run(0, () => (answers.as ?? this.of).press(url, answers.press))) },
    }));
    await pressed;
    if (args[0] === "sync") await this.sound(out.join("\n"));
    return { code, text: out.join("\n") };
  }
  /** A round that a fault of our own stopped (on this computer, or in the door) fails the test there and then, however it ends: the next round may hide it. */
  private async sound(said: string): Promise<void> {
    const code = await this.look((s) => s.syncRead((t) => troubleOf(t)?.code)) ?? null;
    assert.ok(code === null || EXPECTED_STOPS.has(code), `CRASH ${this.name}: a round stopped with "${String(code)}"\n${said}`);
  }
  async syncOn(): Promise<string> {
    const out = await this.cli(["sync", "--on", "--server", this.of.world.r.origin]);
    assert.equal(out.code, 0, out.text);
    return out.text;
  }
  async syncOff(): Promise<string> {
    const out = await this.cli(["sync", "--off"]);
    assert.equal(out.code, 0, out.text);
    return out.text;
  }
  async setFolder(folder: string, mode: "on" | "off" | "observer"): Promise<void> {
    const out = await this.cli(["scope", folder, `--${mode}`]);
    assert.equal(out.code, 0, out.text);
  }

  // ── what their AI does ────────────────────────────────────────────────────

  /** A session in a folder, for one call or several. */
  async session<T>(fn: (call: Call) => Promise<T>, at = this.work, id = `sess_${this.name}_${String(time.now())}`): Promise<T> {
    return await this.here(async () => {
      const server = openServer({ dir: this.dir, session: id, scope: at, timeZone: ZONE, scopesFile: join(this.home, ".counterparts", "scopes.json") });
      try {
        return await fn(async (name, args) => this.of.world.heard(args, (await server.call(name, args)).structuredContent ?? {}));
      } finally {
        server.counterpart.close();
      }
    });
  }
  tool(name: string, args: Said, at = this.work): Promise<Said> {
    return this.session((call) => call(name, args), at);
  }

  // ── what runs by itself ───────────────────────────────────────────────────

  /** The background worker, as it runs after a turn. */
  async worker(at = this.work): Promise<void> {
    const out = await this.here(() => runOnce({ config: this.settings, embedder: null, build: null, configPath: this.config, scope: at, session: `sess_${this.name}_worker`, sync: { fetch: this.fetch } }));
    assert.equal(out.ran, true, String(out.code));
    await this.sound("the background worker");
  }

  /** The same, in a process of its own that dies (SIGKILL) at the nth request to `path`, before it is sent or after it was answered. */
  async workerKilled(path: string, when: "before" | "after", nth = 1): Promise<void> {
    await this.killed({ path, when, nth });
  }
  /** A nightly run in a process of its own that dies in the middle of its dream, once the two are one. */
  async nightKilled(ids: readonly string[], text: string): Promise<void> {
    await this.killed({ night: { ids, text } });
  }
  /** As `workerKilled`, and it may be done before its moment comes: then it ran whole. With `ms`, that long after it began, wherever it is. Whether it died. */
  async workerKilledIfIn(at: { readonly path: string; readonly when: "before" | "after"; readonly nth: number } | { readonly ms: number }): Promise<boolean> {
    return await this.killed({ ...at, may: true });
  }
  /** `counterparts sync --on` in a process of its own, Allow pressed and "yes" typed, that dies at its nth request of all (none counted: at the question), or, `at: "kept"`, within moments of the sign-in being kept. */
  async syncOnKilled(how: { readonly when: "before" | "after"; readonly nth: number } | { readonly at: "asked" | "kept" }): Promise<void> {
    await this.killed({ on: this.of.world.r.origin, ...how });
  }
  private async killed(how: Said): Promise<boolean> {
    const kid = fileURLToPath(new URL("./sync-end-to-end-kid.ts", import.meta.url));
    const p = spawn(process.execPath, [...(process.versions["bun"] === undefined ? ["--import", NODE_HOOKS] : []), kid], {
      env: { PATH: process.env["PATH"], HOME: this.home, COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1", COUNTERPARTS_UPDATE_CHECK: "off", BUN_RUNTIME_TRANSPILER_CACHE_PATH: join(this.of.world.root, "bun"), KID: JSON.stringify({ now: time.now(), root: this.of.world.root, name: this.name, skew: this.skew, offline: this.offline, ...how }) },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let err = "";
    // The browser is this process's. It may end at a computer that is no longer there.
    p.stdout.on("data", (d: Buffer) => {
      if (typeof how["ms"] === "number" && d.toString("utf8").startsWith("BEGUN")) setTimeout(() => p.kill("SIGKILL"), how["ms"]);
      const url = /^OPEN (.+)$/mu.exec(d.toString("utf8"))?.[1];
      if (url !== undefined) void this.of.press(url).catch(() => undefined);
    });
    if (how["at"] === "kept") {
      const look = (): void => {
        if (existsSync(signInPath(this.dir))) p.kill("SIGKILL");
        else if (p.exitCode === null) setImmediate(look);
      };
      look();
    }
    p.stderr.on("data", (d: Buffer) => (err += d.toString("utf8")));
    const [code, signal] = await new Promise<[number | null, string | null]>((done) => p.once("exit", (c, s) => done([c, s])));
    if (how["may"] === true && code === 0) return false;
    assert.equal(signal, "SIGKILL", `it was to die at ${JSON.stringify(how)}: ${err}`);
    return true;
  }

  /** The nightly run, its model a made-up seat. */
  async night(acts: Acts, over: { readonly wait?: (ms: number) => Promise<void> } = {}): Promise<{ readonly run: NightRun; readonly asked: readonly SeatAct[] }> {
    const asked: SeatAct[] = [];
    const wrong: unknown[] = [];
    const open = (): ReturnType<typeof openNightCounterpart> => openNightCounterpart(this.settings, undefined, this.config);
    const seat: Seat<NightAnswer> = {
      name: "made-up",
      answer: async (ask) => {
        asked.push(ask.act);
        const own = open();
        try {
          const server = new McpServer({ counterpart: own, session: ask.session, scope: ask.scope, registryDir: this.dir, env: { COUNTERPARTS_NIGHT_CHILD: ask.act, COUNTERPARTS_NIGHT_RUN: ask.run } });
          await acts[ask.act]?.(async (name, args) => this.of.world.heard(args, (await server.call(name, { session: ask.session, ...args })).structuredContent ?? {}));
        } catch (err) {
          // The run would take it for a model that failed.
          wrong.push(err);
          throw err;
        } finally {
          own.close();
        }
        return { refused: null, started: true, code: 0, timedOut: false, error: null, ms: 1 };
      },
    };
    const run = await this.here(() => runNight({
      open,
      config: this.settings,
      run: `nrn_${this.name}_${String(++this.nights)}`,
      session: `sess_${this.name}_night`,
      scope: this.work,
      kind: { kind: "night" },
      configPath: this.config,
      seat,
      round: nightRound(this.fetch),
      wait: over.wait ?? (async (ms) => time.pass(ms)),
    }));
    if (wrong.length > 0) throw wrong[0];
    return { run, asked };
  }

  // ── a whole disk, copied and put back ─────────────────────────────────────

  /** The memory's folder alone. */
  backUp(label: string): string {
    const to = join(this.of.world.root, "disks", `${this.name}-${label}`);
    cpSync(join(this.home, ".counterparts"), to, { recursive: true });
    return to;
  }
  /** This computer's home folder whole, as a clone of its disk or a move to a new one has it: what was in `to`'s is gone. */
  cloneTo(to: Machine): void {
    mkdirSync(join(this.of.world.root, "disks"), { recursive: true });
    renameSync(to.home, join(this.of.world.root, "disks", `${to.name}-before-${String(time.now())}`));
    cpSync(this.home, to.home, { recursive: true });
    writeFileSync(to.config, JSON.stringify(to.settings));
  }
  putBack(from: string): void {
    renameSync(join(this.home, ".counterparts"), join(this.of.world.root, "disks", `${this.name}-lost-${String(time.now())}`));
    cpSync(from, join(this.home, ".counterparts"), { recursive: true });
    // Another computer's has the same path there as here, and every invented one a path of its own: its settings name this store.
    writeFileSync(this.config, JSON.stringify(this.settings));
  }

  // ── looking ───────────────────────────────────────────────────────────────

  /** What an older version left in this store, written straight into it: for what no door makes any more. */
  async asOlder<T>(fn: (s: Store) => T): Promise<T> {
    return await this.here(async () => {
      const s = Store.open({ dir: this.dir, timeZone: ZONE });
      try {
        return fn(s);
      } finally {
        s.close();
      }
    });
  }
  async look<T>(fn: (s: Store) => T): Promise<T> {
    const s = Store.open({ dir: this.dir, observer: true });
    try {
      return fn(s);
    } finally {
      s.close();
    }
  }
}

// ── everyday acts, on a computer or online ──────────────────────────────────

export async function save(p: Place, text: string, more: Said = {}, at?: string): Promise<string> {
  const old = typeof more["updates"] === "string" ? { updates: await calledHere(p, more["updates"]) } : {};
  const out = await p.tool("remember", { text, ...more, ...old }, at);
  assert.equal(out["stored"], true, `${p.name}: ${JSON.stringify(out).slice(0, 600)}`);
  return String(out["id"]);
}
/** As an AI does it: read it, then say what is so now. */
export async function correct(p: Place, id: string, text: string, how: "changed" | "corrected" = "corrected", at?: string): Promise<string> {
  return await save(p, text, { updates: id, how }, at);
}
async function shown<T>(p: Place, first: Said, then: Said, at: string | undefined, read: (out: Said) => T): Promise<T> {
  if (p instanceof Machine) {
    return await p.session(async (call) => {
      await call("recall", first);
      return read(await call("remember", then));
    }, at);
  }
  await p.tool("recall", first);
  return read(await p.tool("remember", then));
}
/** Their AI asks, is shown a memory, and made its answer from it: a use, as it says itself when it ends. */
export async function drawOn(p: Place, id: string, question: string, at?: string): Promise<void> {
  const ask = { question };
  const end = { entries: [], drewOn: [id] };
  const out = await (p instanceof Machine ? p.session(async (call) => {
    await call("recall", ask);
    return await call("session_end", end);
  }, at) : p.tool("recall", ask).then(() => p.tool("session_end", end)));
  assert.deepEqual((out["drewOn"] as Said | undefined)?.["credited"], [id], JSON.stringify(out).slice(0, 600));
}
/** The titles of what is there, but this one's own. */
function titlesOfOthers(s: Store, id: string): string[] {
  const names = new Set([id, ...(s.syncRead((t) => [t.here(id), ...t.otherNames(t.here(id))]) ?? [])]);
  return s.list({ type: "memory" }).filter((x) => !names.has(x) && !s.isErased(x) && s.holdState(x) === null).flatMap((x) => s.row(x)?.title ?? []);
}
/** The id this place shows a person for it: the same words said on two computers are one memory with two. */
const calledHere = (p: Place, id: string): Promise<string> => p.look((s) => s.syncRead((t) => t.here(id)) ?? id);
/** A delete, and taking one back: `remember`'s `remove` on a computer, a tool of its own online. */
async function remove(p: Place, first: Said, what: Said, at: string | undefined): Promise<Said> {
  const id = await calledHere(p, String(what["id"]));
  if (id !== what["id"]) return await remove(p, first["ids"] === undefined ? first : { ids: [id] }, { ...what, id }, at);
  const said = await p.look((s) => (stands(s, id).text === null ? null : JSON.stringify([s.readProse(id).title, s.readProse(id).body, s.versions(id).map((v) => [v.title, v.body])])));
  if (said !== null && what["undo"] !== true) p.world.removed.set(id, said);
  await p.world.takenOver(p);
  if (p instanceof Machine) return await shown(p, first, { remove: what }, at, (o) => o["remove"] as Said);
  await p.tool("recall", first);
  return await p.tool("delete_memory", what);
}
export const forget = (p: Place, id: string, at?: string): Promise<Said> => remove(p, { ids: [id] }, { id }, at);
/** "No, it was right before": what `counterparts settle --undo` is for. */
export async function takeBack(m: Machine, a: string, b: string): Promise<void> {
  const pair = await m.look((s) => s.contradictionBetween(a, b)?.id);
  assert.ok(pair !== undefined, `${a} and ${b} were never settled`);
  const out = await m.cli(["settle", "--undo", pair]);
  assert.equal(out.code, 0, out.text);
}
/** The same of one already hidden: only the list of deleted ones shows it. */
export const forgetAgain = (p: Place, id: string): Promise<Said> => remove(p, { handle: "deleted" }, { id }, undefined);
export const undo = (p: Place, id: string, at?: string): Promise<Said> => remove(p, { handle: "deleted" }, { id, undo: true }, at);
export const feel = (p: Place, id: string, emotion: string, why: string, at?: string): Promise<Said> => shown(p, { ids: [id] }, { feelingsNow: [{ id, emotion, core: "happy", strength: 0.6, whose: "mine", carried_by: why }] }, at, (o) => o);

/** What recall answers to a plain question, as one text. */
export async function recalled(p: Place, question: string, at?: string): Promise<string> {
  return JSON.stringify(await p.tool("recall", { question }, at));
}

/** What stops a round without anything being broken (`http-log.ts`, `wire.ts`). Anything else is a fault. */
const EXPECTED_STOPS: ReadonlySet<string> = new Set(["offline", "signed-out", "token", "moved", "blocked", "other-account", "no-account", "full", "locked", "no-sync", "version", "busy", "rate-limited", "in-flight", "auth-down", "restoring", "account-id", "not-registered"]);

export type Standing = "never here" | "live" | "put away" | "deleted" | "erased";
export async function standing(p: Place, id: string): Promise<{ readonly is: Standing; readonly text: string | null }> {
  return await p.look((s) => stands(s, id));
}
function stands(s: Store, id: string): { readonly is: Standing; readonly text: string | null } {
  const here = s.syncRead((t) => t.here(id)) ?? id;
  const row = s.row(here);
  if (s.isErased(here)) return { is: "erased", text: null };
  if (row === undefined) return { is: "never here", text: null };
  if (s.holdState(here) !== null) return { is: "deleted", text: null };
  return { is: row.archived === 1 ? "put away" : "live", text: s.readProse(here).body };
}

/** Everything a person could read there, one thing under one name whatever id it has in each place. */
export async function pictured(p: Place): Promise<Record<string, unknown>> {
  return await p.look((s) => {
    const all = picture({ store: s } as unknown as Pictured) as Record<string, Record<string, unknown>>;
    const name = (id: string): string => s.syncRead((t) => [t.here(id), ...t.otherNames(t.here(id))].sort()[0]) ?? id;
    const held = (id: string): boolean => s.holdState(id) !== null;
    const out: Record<string, unknown> = {};
    for (const [id, m] of Object.entries(all)) {
      if (held(id) || s.isErased(id)) continue;
      // What a night made of a memory that is only here stays with it, also once that one is erased (CONTRACT, "what hangs on a memory that is only here").
      if (s.syncRead((t) => t.whyHere(t.here(id))) === "made-from-what-is-only-here") continue;
      // The print of the words it was first made from goes where a delete was heard of (`quoted.ts`): nobody is shown it.
      const meta = m["meta"] as { readonly origin?: object } | undefined;
      const origin = { ...meta?.origin, spanHash: undefined };
      out[name(id)] = { ...m, ...(meta?.origin === undefined ? {} : { meta: { ...meta, origin } }), ...(m["origin"] === undefined ? {} : { origin: { ...(m["origin"] as object), spanHash: undefined } }), id: name(id), by: typeof m["by"] === "string" ? name(m["by"]) : null, subjects: ((m["subjects"] as string[] | undefined) ?? []).map(name).sort() };
    }
    return out;
  });
}

/** The print of the words a memory was first made from, by its name: an erase finds the capture files of the computer it was said on by it (`cli/removal.ts#chaseHashes`). */
async function prints(p: Place): Promise<Map<string, { readonly session: string; readonly print: string | null }>> {
  return await p.look((s) => {
    const out = new Map<string, { readonly session: string; readonly print: string | null }>();
    for (const [id, m] of Object.entries(picture({ store: s } as unknown as Pictured) as Record<string, Said>)) {
      const o = (m["meta"] as { readonly origin?: { readonly session?: string; readonly spanHash?: string | null } } | undefined)?.origin;
      const name = s.syncRead((t) => [t.here(id), ...t.otherNames(t.here(id))].sort()[0]) ?? id;
      if (typeof o?.session === "string" && !s.isErased(id)) out.set(name, { session: o.session, print: o.spanHash ?? null });
    }
    return out;
  });
}

/** What is on this computer and, by decision, on no other, by name: taken back once the others had erased it (K-7), and what a night here made of such a one (CONTRACT, "what hangs on a memory that is only here"). */
export async function onlyHere(p: Place): Promise<string[]> {
  return await p.look((s) => s.list().filter((id) => s.syncRead((t) => t.whyHere(t.here(id))) !== null && ["erased-elsewhere-and-back-here", "made-from-what-is-only-here"].includes(s.syncRead((t) => t.whyHere(t.here(id))) ?? "")).map((id) => s.syncRead((t) => [t.here(id), ...t.otherNames(t.here(id))].sort()[0]) ?? id));
}

/** What is in recall, the same in every one of these places: words, tags, feelings, dates, people, marks. Leaves out what CONTRACT section 4 leaves to each store: what its own librarian archived and the tags its own nights took from people's cards, my page and `Me`, and the starters; what stays on a computer (`STAYS`); and handoffs, which the online memory has no folder for. */
export async function alike(...places: Place[]): Promise<void> {
  const alone = places[0]!.world.alone;
  for (const p of places) for (const id of await onlyHere(p)) alone.add(id);
  const linked = (m: Said): Said => {
    const meta = m["meta"] as Said | undefined;
    if (![meta?.["updates"], meta?.["revisedFrom"]].some((x) => typeof x === "string" && alone.has(x))) return m;
    return { ...m, meta: Object.fromEntries(Object.entries(meta!).filter(([k]) => !["updates", "updatesMethod", "revisedFrom"].includes(k))) };
  };
  const seen = [];
  for (const p of places) {
    const all = Object.entries(await pictured(p)) as [string, Said][];
    seen.push({ name: p.name, has: Object.fromEntries(all.filter(([, m]) => m["out"] === false && m["subjectKind"] !== "self" && m["source"] !== "told" && !JSON.stringify(m).toLowerCase().includes(STAYS) && !/"role":"(?:handoff|page)"/.test(JSON.stringify(m["meta"]))).map(([id, m]): [string, Said] => [id, { ...linked(m), tags: (m["tags"] as string[]).filter((t) => !t.endsWith(":card")) }]).sort(([a], [b]) => (a < b ? -1 : 1))) });
  }
  // The same words said on two computers are one memory with two ids, and each place may know one of them only, or have the
  // conversation it was said in THERE as where it comes from: each is true. Nothing else of such a one may differ.
  const called = new Map<string, string>();
  const top = (x: string): string => (called.has(x) ? top(called.get(x)!) : x);
  for (const p of places)
    for (const [id, names] of await p.look((s) => s.list().flatMap((id) => ((n) => (n.length === 0 ? [] : [[id, n] as const]))(s.syncRead((t) => t.otherNames(id)) ?? []))))
      for (const n of names) {
        const [a, b] = [top(id), top(n)].sort() as [string, string];
        if (a !== b) called.set(b, a);
      }
  const twins = new Set([...called.keys()].flatMap((x) => [x, top(x)]));
  for (const s of seen) {
    const one = JSON.parse(JSON.stringify(s.has).replace(/mem_[0-9a-f]{12}/g, top)) as Record<string, Said>;
    const cut = (o: unknown): unknown => (typeof o === "object" && o !== null ? { ...o, ref: undefined, session: undefined } : o);
    s.has = Object.fromEntries(Object.entries(one).map(([id, m]): [string, Said] => [id, twins.has(id) ? { ...m, origin: cut(m["origin"]), meta: { ...(m["meta"] as Said | undefined), origin: cut((m["meta"] as Said | undefined)?.["origin"]) } } : m]).sort(([a], [b]) => (a < b ? -1 : 1)));
  }
  const printed = await Promise.all(places.map(async (p) => ({ name: p.name, has: await prints(p) })));
  for (const { name, has } of printed)
    for (const [id, o] of has)
      if (o.print === null && o.session.startsWith(`sess_${name}_`)) assert.ok(printed.every((x) => (x.has.get(id)?.print ?? null) === null), `${name} lost the print of ${id}, which was said there`);
  const first = seen[0]!;
  for (const [i, s] of seen.slice(1).entries()) {
    const not = [...Object.keys(s.has).filter((id) => !(id in first.has)), ...Object.keys(first.has).filter((id) => !(id in s.has))];
    const so = await Promise.all([places[0]!, places[i + 1]!].map(async (p) => `${p.name}: ${JSON.stringify(await p.look((x) => not.map((id) => { const w = x.row(x.syncRead((t) => t.here(id)) ?? id); return [id, w === undefined ? "never here" : x.isErased(w.id) ? "erased" : w.archived === 1 ? `archived, ${w.archived_reason ?? ""}, by ${w.superseded_by ?? "nothing"}` : "live", x.syncRead((t) => t.otherNames(id))]; })))}`));
    assert.deepEqual(Object.keys(s.has), Object.keys(first.has), `${s.name} and ${first.name} have other memories: ${difference(first.has, s.has)}; ${so.join("; ")}`);
    assert.deepEqual(s.has, first.has, `${s.name} isn't as ${first.name}`);
  }
}
/** My page's words, as `self_page` shows them: on each store a page of its own, and the same words. */
export async function pageAlike(words: RegExp, ...places: Place[]): Promise<void> {
  const bodies = [];
  for (const p of places) bodies.push(await p.look((s) => s.list({ type: "schema", archived: false }).filter((id) => IS_PAGE.test(s.row(id)!.meta)).map((id) => s.readProse(id).body)));
  for (const b of bodies) assert.deepEqual(b, bodies[0]);
  assert.match(String(bodies[0]), words);
}
const IS_PAGE = /"role":"page"/;
const difference = (a: Said, b: Said): string => JSON.stringify([a, b].map((x, i) => Object.entries(x).filter(([id]) => !(id in (i === 0 ? b : a))).map(([id, m]) => `${id}: ${String((m as Said)["body"]).slice(0, 80)}`)));

/** A night that makes one memory of two, journals it, and reflects. */
export function dreamOf(ids: readonly string[], text: string, title: string, then?: () => void | Promise<void>): Acts {
  return {
    dream: async (call) => {
      const d = (await call("dream", { phase: "begin" }))["dream"];
      if (typeof d !== "string") return;
      const made = await call("dream", { phase: "propose", dream: d, changes: [{ action: "merge", ids, text }] });
      assert.equal((made["made"] as Said[] | undefined)?.length, 1, JSON.stringify(made).slice(0, 800));
      await then?.();
      await call("dream", { phase: "journal", dream: d, title, text: `I dreamed of ${title}.` });
    },
  };
}

/**
 * A dream and a reflection in a session of theirs, both telling memories word for word, as one that remembers does: in the
 * journal, the entry and the share, and with a gist made from them, in other words, if `gist` (a memory of its own that quotes stays, and a person is told of it as she deletes). `said`: words she says only while the reflection is being written, and it alone tells them: no list of the night has them. `heard`: words this computer has no memory of, as where she told them to it and they were saved on another. `cite`: they are named as what it rests on, where
 * the night was shown them. Whether there was one: a person has one a day, and the first asking waits for the account.
 */
export async function nightQuoting(m: Machine, ids: readonly string[], o: { readonly cite?: boolean; readonly gist?: boolean; readonly said?: readonly string[]; readonly heard?: readonly string[] } = {}): Promise<boolean> {
  const begin = (call: Call): Promise<Said> => call("dream", { phase: "begin" });
  const night = async (call: Call): Promise<boolean | null> => {
    const dream = (await begin(call))["dream"];
    if (typeof dream !== "string") return null;
    // Read now: the night's first round may have heard that one is erased, and what was read before that is nobody's to quote.
    const quoted = (o.said ?? o.heard)?.join(" ") ?? (await Promise.all(ids.map(async (id) => (await standing(m, id)).text))).filter((t) => t !== null).join(" ");
    const shown = await m.look((s) => JSON.parse(s.dreams({ limit: 1 })[0]?.shown ?? "[]") as string[]);
    const sources = ids.filter((id) => shown.includes(id));
    if (o.gist === true && sources.length > 0) await call("dream", { phase: "propose", dream, changes: [{ action: "gist", text: `They look after their things, as ${dream} has it.`, sources }] });
    await call("dream", { phase: "journal", dream, title: "A long house", text: o.said === undefined ? `I walked through a long house. ${quoted} Then it was light.` : "I walked through a long house." });
    const reflection = (await call("reflect", { phase: "begin", dream }))["reflection"];
    if (typeof reflection !== "string") return false;
    for (const text of o.said ?? []) await call("remember", { text });
    const cites = o.cite === true ? sources : [];
    const done = await call("reflect", { phase: "finish", reflection, entry: `What stays with me: ${quoted} I keep coming back to it, in ${dream}.`, cites, share: { text: `I dreamed of a long house. ${quoted}`, cites } });
    assert.equal(done["error"], undefined, JSON.stringify(done).slice(0, 600));
    return true;
  };
  const first = await m.session(night);
  if (first !== null) return first;
  await m.worker();
  return (await m.session(night)) === true;
}

/** Turns that bring everyone level: each hears the others, and each says with its next request how far it has read. */
export async function level(...ms: Machine[]): Promise<void> {
  for (let i = 0; i < 3; i += 1) {
    for (const m of ms) {
      time.pass(5_000);
      const out = await m.cli(["sync", "--now"]);
      assert.equal(out.code, 0, `${m.name}: ${out.text}`);
    }
  }
}

const whatWaits = (p: Place): Promise<string> => p.look((s) => JSON.stringify(s.syncRead((t) => t.db.all<{ action: string; state: string; reason: string }>("SELECT action, state, reason FROM sync_aside WHERE state <> 'done'").map((x) => {
  const a = JSON.parse(x.action) as { kind: string; needs: string[]; payload: unknown };
  return `${x.state} ${x.reason}: ${a.kind}${a.payload === null ? " (emptied)" : ""} needs ${a.needs.map((n) => `${n} ${n.startsWith("drm_") ? (s.dreams({ limit: 1e6 }).some((d) => d.id === n) ? "here" : "not here") : stands(s, n).is}`).join(", ")}`;
}))));
/** Nothing queued, set aside, waiting or refused on this computer; `but` names the reasons that are right. What waits for a folder that is off may be there (`heldForOffFolders`). */
export async function settled(p: Place, but: readonly string[] = []): Promise<void> {
  const s = await p.look((store) => syncState(store));
  const left = Object.fromEntries(Object.entries({ ...s.refused, ...s.waiting, ...s.aside }).filter(([k]) => !but.includes(k)));
  assert.deepEqual({ left, toSend: p.name === "online" || s.heldForOffFolders > 0 ? 0 : s.toSend, held: s.heldForFolders, trouble: s.trouble }, { left: {}, toSend: 0, held: 0, trouble: null }, `${p.name} ${Object.keys(left).length === 0 ? "" : await whatWaits(p)}`);
}

// ── what should be so ───────────────────────────────────────────────────────

interface Entry {
  readonly id: string;
  readonly text: string;
  /** A word no other memory has, but an earlier or a later wording of it. */
  readonly mark: string;
  /** What a question about it says. */
  readonly ask: string;
  is: "live" | "put away" | "deleted" | "erased";
  /** Deleted then. */
  at?: number;
  /** It stays on this computer. */
  only?: Machine;
  /** One a night made stands for it: it is shown under that one. */
  under?: true;
  /** Put away on this computer, by a correction that stays there. */
  awayOn?: Machine;
}

/** Begins every word that must never leave its computer, in a memory, a folder's name or a git address. */
export const STAYS = "quenby";

/**
 * EVERY MEMORY THERE EVER WAS, and what has to have become of it: kept by what
 * the person did, never by what a store says. `check` asks every place. A text
 * says its own mark between asterisks, which are taken out before it is saved. One that will be erased also says, between
 * underscores, the word to ask for it by: a question's own words are kept up to 14
 * days on a clock of their own (`clearIdleCarries`), and would be found by the
 * search for the mark.
 */
export class Book {
  readonly all: Entry[] = [];
  private readonly w: World;
  constructor(w: World) {
    this.w = w;
  }

  /** The newest wording with this mark. */
  id(mark: string): string {
    const e = this.all.filter((x) => x.mark === mark).at(-1);
    assert.ok(e !== undefined, mark);
    return e.id;
  }
  private of(id: string): Entry {
    const e = this.all.find((x) => x.id === id);
    assert.ok(e !== undefined, id);
    return e;
  }
  private add(id: string, marked: string, over: Partial<Entry> = {}): string {
    const mark = /\*(\w+)\*/.exec(marked)?.[1];
    assert.ok(mark !== undefined, `no mark in: ${marked}`);
    this.all.push({ id, text: plain(marked), mark, ask: /_(\w+?)_/.exec(marked)?.[1] ?? mark, is: "live", ...over });
    return id;
  }

  async save(p: Place, marked: string, more: Said = {}, at?: string): Promise<string> {
    time.pass(MINUTE);
    return this.add(await save(p, plain(marked), more, at), marked);
  }
  async correct(p: Place, id: string, marked: string): Promise<string> {
    time.pass(MINUTE);
    const next = await correct(p, id, plain(marked));
    this.of(id).is = "put away";
    return this.add(next, marked);
  }
  /** A correction of a shared memory whose folder is off since: new words, so they stay on this computer. */
  async correctHere(m: Machine, id: string, marked: string): Promise<string> {
    time.pass(MINUTE);
    const next = await correct(m, id, plain(marked));
    this.of(id).awayOn = m;
    return this.add(next, marked, { only: m });
  }
  async forget(p: Place, id: string): Promise<void> {
    time.pass(MINUTE);
    const said = await forget(p, id);
    assert.equal(said?.["ok"], true, JSON.stringify(said));
    Object.assign(this.of(id), { is: "deleted", at: time.now() });
  }
  /** Corrected by someone who hadn't heard that it was deleted: the old wording goes, the new one was said since and stays. */
  async correctUnaware(p: Place, id: string, marked: string): Promise<string> {
    time.pass(MINUTE);
    return this.add(await correct(p, id, plain(marked)), marked);
  }
  async undo(p: Place, id: string): Promise<void> {
    time.pass(MINUTE);
    const said = await undo(p, id);
    // On a computer it counts once the account has it, which is before anyone is asked again.
    assert.ok(said?.["ok"] === true || said?.["reason"] === "waits-for-account", JSON.stringify(said));
    this.of(id).is = "live";
  }
  /** What a night there made of others. */
  async found(p: Place, marked: string, from: readonly string[]): Promise<string> {
    const id = await p.look((s) => s.list({ type: "memory", archived: false }).find((m) => !s.isErased(m) && s.holdState(m) === null && s.readProse(m).body === plain(marked)));
    assert.ok(id !== undefined, marked);
    for (const x of from) this.of(x).under = true;
    return this.add(id, marked);
  }
  /** A correction taken back: the earlier wording is right again, and the later one stands beside it. */
  standsAgain(id: string): void {
    this.of(id).is = "live";
  }
  stays(ids: readonly string[], on: Machine): void {
    for (const id of ids) this.of(id).only = on;
  }

  /** `unheard`: marks, by their beginning, of what some of these places can't know yet. */
  async check(places: readonly Place[], but: { readonly unheard?: readonly string[] } = {}): Promise<void> {
    const wrong: string[] = [];
    for (const e of this.all) if (e.is === "deleted" && time.now() - e.at! > DAY) e.is = "erased";
    const known = this.all.filter((e) => but.unheard?.some((m) => e.mark.startsWith(m)) !== true);
    const mine = (e: Entry, p: Place): boolean => e.only === undefined || e.only === p;
    for (const p of places) {
      const has = await p.look((s) => known.map((e) => stands(s, e.id)));
      known.forEach((e, i) => {
        const got = has[i]!;
        const should = !mine(e, p) ? "never here" : e.awayOn === p && e.is === "live" ? "put away" : e.is;
        // What a night made one of may be put away by a store's own librarian, each on its own day (CONTRACT §10).
        if (e.under === true && e.is === "live" && got.is === "put away" && got.text === e.text) return;
        if (got.is !== should && !(should === "erased" && got.is === "never here")) wrong.push(`${p.name}: "${e.text}" is ${got.is}, not ${should}`);
        else if ((should === "live" || should === "put away") && got.text !== e.text) wrong.push(`${p.name}: "${e.text}" reads "${String(got.text)}"`);
      });
      // And as the person would ask, all in one conversation. An earlier wording may be named under the one that stands.
      const asks = async (call: Call): Promise<void> => {
        for (const ask of new Set(known.filter((e) => e.only !== p).map((e) => e.ask))) {
          const said = JSON.stringify(await call("recall", { question: `what about ${ask}?` }));
          for (const e of known.filter((x) => x.ask === ask && x.only !== p)) {
            const live = e.is === "live" && mine(e, p) && e.awayOn !== p;
            if (e.is === "put away" || e.awayOn === p || (e.under === true && live)) continue;
            if (said.includes(JSON.stringify(e.text).slice(1, -1)) !== live) wrong.push(`${p.name}: asked about ${ask}, the answer ${live ? "hasn't" : "has"} "${e.text}"`);
          }
        }
      };
      if (p instanceof Machine) await p.session(asks);
      else await asks((name, args) => p.tool(name, args));
    }

    // THE ERASED: in no store and nothing beside one, nor in the account. A copy of a whole disk and a snapshot aren't stores.
    const gone = [...new Set(this.all.filter((x) => x.is === "erased").map((x) => x.mark))].filter((m) => !this.all.some((x) => x.mark === m && x.is !== "erased"));
    // WHAT STAYS: in no request, no other computer's folder, and not in the account.
    const keeper = this.all.find((e) => e.only !== undefined)?.only;
    if (keeper !== undefined) {
      assert.ok(filesSaying(keeper.dir, STAYS).length > 0, "the search finds what is there");
      const went = this.w.requestsSaying(STAYS);
      if (went.length > 0) wrong.push(`what stays was sent: ${[...new Set(went)].join(", ")}`);
    }
    await this.w.quiet();
    const account = searched(join(this.w.root, "hosted"), [...gone, STAYS]);
    const tell = (name: string, found: Map<string, string[]>): void => found.forEach((files, word) => void wrong.push(`${name}: "${word}" is still in ${files.join(", ")}`));
    tell("the account", account);
    for (const m of this.w.machines) {
      if (places.includes(m)) tell(m.name, searched(m.dir, gone));
      if (m !== keeper) tell(m.name, searched(m.home, [STAYS]));
    }
    assert.deepEqual(wrong, []);
  }
}
const plain = (marked: string): string => marked.replaceAll(/[*_]/g, "");
