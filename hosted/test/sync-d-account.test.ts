/**
 * NO WORD GOES TO ANOTHER ACCOUNT THAN THE ONE THIS MEMORY IS TIED TO, however
 * the wrong sign-in got here: both ends ask, and each is held to it with the
 * other's check taken out. Real server, real store, real round; invented text.
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

import { fenceBeside } from "../../src/adapters/scopes.js";
import { openServer } from "../../src/adapters/mcp/index.js";
import { ACCOUNT, accountLog } from "../../src/adapters/sync/account.js";
import type { FetchLike } from "../../src/adapters/sync/http-log.js";
import { noteHere } from "../../src/adapters/sync/here.js";
import { syncRound, turnOn } from "../../src/adapters/sync/round.js";
import type { RoundReport } from "../../src/adapters/sync/round.js";
import { writeSignIn } from "../../src/adapters/sync/sign-in-file.js";
import { signInLost, syncNotes, syncState } from "../../src/adapters/sync/state.js";
import { useHome } from "./own-home.js";
import { Store } from "../../src/core/store/index.js";
import { SYNC_ACCOUNT_HEADER } from "../../src/core/sync/wire.js";
import { call, save, signInComputer } from "./sync-b-kit.js";
import type { SignedIn } from "./sync-b-kit.js";
import { rig } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

let root: string;
let back: () => void;
let r: Rig;
let ann: SignedIn;
let bob: SignedIn;
before(async () => {
  root = mkdtempSync(join(tmpdir(), "counterparts-sync-d-account-"));
  back = useHome(join(root, "home"));
  r = await rig(join(root, "hosted"), { sync: true });
  // The install's own file, beside every store here: the folder settings are looked for next to it.
  writeFileSync(join(root, "claude-code.json"), "{}");
  ann = await who("ann@example.com");
  bob = await who("bob@example.com");
});
after(async () => {
  await r.close();
  back();
  rmSync(root, { recursive: true, force: true });
});
async function who(email: string): Promise<SignedIn> {
  const s = await signInComputer(r, { email });
  if ("refused" in s) throw new Error(s.refused);
  return s;
}

const keep = (dir: string, s: SignedIn): void => {
  writeSignIn(dir, { origin: r.origin, client: s.clientId, access: s.access, refresh: s.refresh, until: Date.now() + 3_600_000 });
  within(dir, (store) => store.syncStep((t) => noteHere(t, dir)));
};
/** Everything in the account's log, as the server keeps it. */
async function inLog(s: SignedIn): Promise<string> {
  const { storeId } = (await r.app.oauth.authenticateSync(s.access))!;
  return await r.app.tenants.withTenant(storeId, {}, async (_t, server) => server.counterpart.store.syncRead((t) => JSON.stringify(t.db.all("SELECT * FROM sync_log"))) ?? "");
}

function within<T>(dir: string, f: (s: Store) => T): T {
  const store = Store.open({ dir });
  fenceBeside(store, dir);
  try {
    return f(store);
  } finally {
    store.close();
  }
}
/** A store that synced with Ann's account once, and has `n` new memories since. */
async function anns(name: string, n: number): Promise<{ readonly dir: string; round(fetch: FetchLike, batch?: number): Promise<RoundReport> }> {
  const dir = join(root, name);
  const round = async (fetch: FetchLike, batch?: number): Promise<RoundReport> => {
    const store = Store.open({ dir });
    fenceBeside(store, dir);
    try {
      return await syncRound(store, () => accountLog(store, fetch), batch === undefined ? {} : { batch });
    } finally {
      store.close();
    }
  };
  const { log } = (await call(r.origin, ann.access, "register", { computer: "cmp_setup", level: 1 })).body as { log: string };
  within(dir, (s) => {
    turnOn(s, log);
    s.syncStep((t) => t.set(ACCOUNT, JSON.stringify({ id: ann.accountId, email: "ann@example.com" })));
  });
  keep(dir, ann);
  assert.equal((await round(real)).stopped, null);
  for (let i = 0; i < n; i += 1) {
    const server = openServer({ dir, session: `sess_${name}`, scope: dir, timeZone: "UTC" });
    try {
      assert.equal((await server.call("remember", { text: `The ${name} kiln number ${String(i)} was bought at an auction.` })).structuredContent["stored"], true);
    } finally {
      server.counterpart.close();
    }
  }
  return { dir, round };
}
const real: FetchLike = (url, init) => fetch(url, init);

/** The computer's check taken out: it is told what it hopes to hear. */
const lied: FetchLike = async (url, init) => {
  const res = await fetch(url, init);
  const headers = new Headers(res.headers);
  if (headers.has(SYNC_ACCOUNT_HEADER)) headers.set(SYNC_ACCOUNT_HEADER, ann.accountId!);
  return new Response(await res.text(), { status: res.status, headers });
};
/** The server's check taken out: every batch names the account the token is for. */
const agreed: FetchLike = (url, init) =>
  fetch(url, { ...init, ...(url.endsWith("/sync/append") ? { body: JSON.stringify({ ...(JSON.parse(String(init.body)) as object), account: bob.accountId }) } : {}) });
const paths = (inner: FetchLike): { readonly asked: string[]; readonly fetch: FetchLike } => {
  const asked: string[] = [];
  return { asked, fetch: (url, init) => (asked.push(new URL(url).pathname), inner(url, init)) };
};

test("another's sign-in in this store: the computer alone asks whose it is, and nothing else leaves it or is read", async () => {
  const c = await anns("one", 1);
  keep(c.dir, bob);
  const p = paths(agreed);
  assert.equal((await c.round(p.fetch)).stopped, "other-account");
  assert.deepEqual(p.asked, ["/sync/identity"]);
  assert.ok(!(await inLog(bob)).includes("kiln number"));
  // It is said, by itself once and to who asks, and it goes on with the right one.
  within(c.dir, (s) => {
    assert.match(signInLost(s)!.line, /signed in to another account than the one this memory syncs with/);
    assert.match(syncNotes(syncState(s), s, true, "npm").join("\n"), /another account .* Run `counterparts sync --on` to sign in again/);
  });
  keep(c.dir, ann);
  assert.equal((await c.round(real)).stopped, null);
  assert.ok((await inLog(ann)).includes("one kiln number 0"));
});

test("the server alone refuses what is meant for another account, before anything is written, and doesn't say whose it is", async () => {
  const c = await anns("two", 2);
  await call(r.origin, bob.access, "register", { computer: "cmp_setup", level: 1 });
  keep(c.dir, bob);
  const was = await inLog(bob);
  const p = paths(lied);
  assert.equal((await c.round(p.fetch)).stopped, "other-account");
  assert.ok(p.asked.includes("/sync/read"), "the computer did try");
  assert.equal(await inLog(bob), was);
  const { log } = (await call(r.origin, bob.access, "identity")).body as { log: string };
  const batch = [save("mem_strange0001", "A strange kiln.")];
  const wrong = await call(r.origin, bob.access, "append", { computer: "cmp_setup", account: ann.accountId, log, batch });
  assert.deepEqual([wrong.status, wrong.code], [403, "other-account"]);
  for (const s of [ann, bob]) for (const said of [s.account!, s.accountId!]) assert.ok(!wrong.text.includes(said), wrong.text);
  const unsaid = await call(r.origin, bob.access, "append", { account: undefined, computer: "cmp_setup", log, batch });
  assert.deepEqual([unsaid.status, unsaid.code], [400, "bad-request"]);
  assert.equal(await inLog(bob), was);
});

for (const [alone, inner] of [["the computer", agreed], ["the server", lied]] as const)
  test(`the sign-in changes between two batches of one round: ${alone} alone stops it there`, async () => {
    const name = alone.replace("the ", "");
    const c = await anns(name, 3);
    let sent = 0;
    const end = await c.round(async (url, init) => {
      const res = await (sent === 0 ? real : inner)(url, init);
      if (url.endsWith("/sync/append") && sent++ === 0) keep(c.dir, bob);
      return res;
    }, 1);
    assert.equal(end.stopped, "other-account");
    assert.equal(sent, alone === "the computer" ? 1 : 2);
    assert.ok(!(await inLog(bob)).includes(`${name} kiln`));
    keep(c.dir, ann);
    assert.equal((await c.round(real)).stopped, null);
    const there = await inLog(ann);
    for (let i = 0; i < 3; i += 1) assert.ok(there.includes(`${name} kiln number ${String(i)}`), String(i));
  });

test("the server alone refuses to read too: none of the other account comes into this store, by any call", async () => {
  const c = await anns("six", 0);
  const { log } = (await call(r.origin, bob.access, "register", { computer: "cmp_bobs", level: 1 })).body as { log: string };
  const his = save("mem_strange0002", "Bob's strange well.");
  assert.equal((await call(r.origin, bob.access, "append", { computer: "cmp_bobs", log, batch: [his] })).status, 200);
  // Nothing followed yet: otherwise the other log's id is the first thing it would stumble on.
  within(c.dir, (s) => s.syncStep((t) => t.db.run("DELETE FROM sync_state WHERE key IN ('log', 'cursor')")));
  keep(c.dir, bob);
  const p = paths(lied);
  assert.equal((await c.round(p.fetch)).stopped, "other-account");
  assert.ok(p.asked.includes("/sync/read"), "the computer did try");
  assert.equal(within(c.dir, (s) => s.row("mem_strange0002")), undefined);
  const night = { date: "2026-12-01" };
  for (const [route, fields] of Object.entries({
    register: { computer: "cmp_new", level: 1 }, computers: {}, read: { computer: "cmp_bobs", log, after: 0 }, blank: { computer: "cmp_bobs", log, memories: [] },
    reset: { computer: "cmp_bobs", log }, claimNight: { computer: "cmp_bobs", log, ...night, cursor: 0, forMs: 1 }, endNight: { computer: "cmp_bobs", log, ...night, token: "0a", how: "done" },
  })) {
    const wrong = await call(r.origin, bob.access, route, { ...fields, account: ann.accountId });
    assert.deepEqual([route, wrong.status, wrong.code], [route, 403, "other-account"]);
    const unsaid = await call(r.origin, bob.access, route, { ...fields, account: undefined });
    assert.deepEqual([route, unsaid.status, unsaid.code], [route, 400, "bad-request"]);
  }
});

test("a store that doesn't know its account, and a server that won't say whose it is: nothing is asked or sent", async () => {
  const c = await anns("three", 1);
  within(c.dir, (s) => s.syncStep((t) => t.set(ACCOUNT, null)));
  const p = paths(real);
  assert.equal((await c.round(p.fetch)).stopped, "no-account");
  assert.deepEqual(p.asked, []);
  within(c.dir, (s) => s.syncStep((t) => t.set(ACCOUNT, JSON.stringify({ id: ann.accountId, email: "ann@example.com" }))));
  const silent = paths(async (url, init) => {
    const res = await fetch(url, init);
    const headers = new Headers(res.headers);
    headers.delete(SYNC_ACCOUNT_HEADER);
    return new Response(await res.text(), { status: res.status, headers });
  });
  assert.equal((await c.round(silent.fetch)).stopped, "no-sync");
  assert.deepEqual(silent.asked, ["/sync/identity"]);
});
