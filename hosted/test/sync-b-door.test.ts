/**
 * THE SYNC DOOR, FROM OUTSIDE: real apps, real sign-ins, HTTP. First whose log
 * a call reaches (one person trying for another's on every route), then what a
 * bad, huge, late or repeated call gets, then the sign-in, then the switch.
 * Every memory here is invented.
 */
import assert from "node:assert/strict";
import { readdirSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { join } from "node:path";
import { describe, test } from "node:test";

import { holdForRemoval } from "../../src/core/removal-hold.js";
import { wakeBehind } from "../../src/core/self/behind.js";
import { Store } from "../../src/core/store/index.js";
import { SYNC_TABLES } from "../../src/core/sync/tables.js";
import { MAX_BATCH, MAX_BATCH_REFS, MAX_BLANK, MAX_ENTRY_BYTES, MAX_REQUEST_BYTES, SYNC_PATHS, SYNC_VERSION_HEADER } from "../../src/core/sync/wire.js";
import type { SyncRoute } from "../../src/core/sync/wire.js";
import type { AppOptions } from "../src/app.js";
import { SYNC_NOT_YET_WORDS } from "../src/pages.js";
import { errorLine } from "../src/server.js";
import { SYNC_RESETS_PER_DAY } from "../src/sync-door.js";
import { escapeHtml } from "../src/web.js";
import { openReadOnly } from "../src/signups.js";
import { RESTORED_MARKER } from "../src/tenants.js";
import { freePort, rpc, spawnServe, tempRoot, tool } from "./helpers.js";
import { Browser, bearer, connect, csrfOf, firstCall, rig, signInByLink } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";
import { HOUR, LOOPBACK, action, asWritten, call, computer, hold, release, save, signInComputer, switchTo } from "./sync-b-kit.js";
import type { Answered, Computer, SignedIn } from "./sync-b-kit.js";

interface World {
  readonly r: Rig;
  /** Every line the server would have written, as the entry point writes them. */
  readonly lines: string[];
}

async function world(run: (w: World) => Promise<void>, extra: Partial<AppOptions> = {}): Promise<void> {
  const { root, remove } = tempRoot("sync-b-door");
  const lines: string[] = [];
  const r = await rig(root, {
    sync: true,
    onError: (where, store, err) => lines.push(errorLine(where, store, err)),
    onEvent: (...said) => lines.push(JSON.stringify(said)),
    onCall: (c) => lines.push(JSON.stringify(c)),
    ...extra,
  });
  try {
    await run({ r, lines });
  } finally {
    await r.close();
    remove();
  }
}

const personOf = (r: Rig, email: string): { readonly id: string; readonly storeId: string } => {
  const id = r.app.accounts.personByIdentity("email", email)!;
  return { id, storeId: r.app.accounts.person(id)!.storeId! };
};
/** Look at one person's store, outside its queue, so nothing runs after. */
const inStore = <T>(r: Rig, email: string, fn: (s: Store) => T): Promise<T> =>
  r.app.tenants.withTenant(personOf(r, email).storeId, {}, async (_t, server) => fn(server.counterpart.store));
/** Every row of every sync table. */
const syncRows = (s: Store): Record<string, unknown[]> => s.syncRead((t) => Object.fromEntries(SYNC_TABLES.map((name) => [name, t.db.all(`SELECT * FROM ${name}`)]))) ?? {};

const states = (a: Answered): string[] => (a.body as { receipts: { state: string; reason?: string }[] }).receipts.map((x) => (x.reason === undefined ? x.state : `${x.state}:${x.reason}`));
const refused = (a: Answered, status: number, code: string): void => assert.deepEqual([a.status, a.code], [status, code], a.text);

/** One good call to every route, for `id`, on `log`. */
const good = (id: string, log: string, account?: string): Record<SyncRoute, Record<string, unknown>> => {
  // Left out, `call` names the account the token is for.
  const whose = account === undefined ? {} : { account };
  return {
    register: { ...whose, computer: id, level: 1 },
    computers: { ...whose },
    identity: {},
    append: { ...whose, computer: id, log, batch: [] },
    read: { ...whose, computer: id, log, after: 0 },
    blank: { ...whose, computer: id, log, memories: [] },
    reset: { ...whose, computer: id, log },
    claimNight: { ...whose, computer: id, log, date: "2026-12-01", cursor: 99, forMs: HOUR },
    endNight: { ...whose, computer: id, log, date: "2026-12-01", token: "ab", how: "done" },
  };
};
const EVERY = Object.keys(SYNC_PATHS) as SyncRoute[];

const ANN = "ann@example.com";
const BEN = "ben@example.com";

describe("whose log", () => {
  test("nothing one person can name reaches another's log, on any route", () =>
    world(async ({ r }) => {
      const ann = await computer(r, "cmp_ann", { email: ANN });
      const [entry, herOther] = [save("mem_heron", "Ann keeps herons"), save("mem_reed", "Ann cuts the reeds")];
      await ann.append(entry, herOther);
      const night = await ann.ask("claimNight", { date: "2026-12-01", cursor: 2, forMs: HOUR });
      const token = (night.body as { token: string }).token;
      const ben = await computer(r, "cmp_ben", { email: BEN });
      const before = await inStore(r, ANN, syncRows);

      // Her log's id, with his own computer: another log, and the only id he is told is his own.
      for (const route of EVERY) {
        if (route === "register" || route === "computers" || route === "identity") continue;
        const got = await call(r.origin, ben.token, route, { ...good("cmp_ben", ann.log, ben.signedIn.accountId)[route], ...(route === "append" ? { batch: [save("mem_x", "x")] } : {}), ...(route === "endNight" ? { token } : {}) });
        assert.equal(got.status, 200);
        assert.deepEqual(got.body, { ok: false, reason: "other-log", log: ben.log }, route);
      }
      // Her computer's id: unknown in his account, whichever log he names.
      for (const log of [ann.log, ben.log]) {
        for (const route of EVERY) {
          if (route === "register" || route === "computers" || route === "identity") continue;
          refused(await call(r.origin, ben.token, route, good("cmp_ann", log, ben.signedIn.accountId)[route]), 409, "not-registered");
        }
      }
      // Registering under her computer's id makes a computer of his own, in his own account.
      assert.equal((await call(r.origin, ben.token, "register", { computer: "cmp_ann", level: 1 })).body.log, ben.log);
      assert.equal((await ben.ask("identity")).status, 400, "and identity takes no names at all");
      assert.deepEqual((await call(r.origin, ben.token, "identity")).body, { log: ben.log, head: 0 });
      // Her entry's id, her memory's id, her night: in his account they are all new, or nothing.
      assert.deepEqual(states(await ben.append({ ...save("mem_heron", "Ben's own"), id: entry.id })), ["accepted"]);
      assert.equal((await ben.ask("blank", { memories: ["mem_heron"] })).body.blanked, 1);
      assert.equal((await ben.ask("blank", { memories: [], entries: [herOther.id] })).body.blanked, 0);
      assert.deepEqual((await ben.ask("endNight", { date: "2026-12-01", token, how: "done" })).body, { ok: true, ended: false });
      assert.equal((await ben.ask("claimNight", { date: "2026-12-01", cursor: 1, forMs: HOUR })).body.won, true);
      const his = [await ben.ask("read", { after: 0 }), await call(r.origin, ben.token, "computers")];
      assert.ok(his.every((a) => a.status === 200 && !a.text.includes("herons") && !a.text.includes(ann.log)));

      // A field that would name a person or a store isn't a field.
      for (const field of ["person", "personId", "account", "email", "store", "storeId", "tenant"]) {
        refused(await call(r.origin, ben.token, "identity", { [field]: personOf(r, ANN).storeId }), 400, "bad-request");
      }
      refused(await call(r.origin, ben.token, `/sync/identity?store=${personOf(r, ANN).storeId}`), 400, "query");

      assert.deepEqual(await inStore(r, ANN, syncRows), before, "not a row of hers moved");
      assert.ok((await ann.ask("read", { after: 0 })).text.includes("Ann keeps herons"));
    }));

  test("only a computer's own sign-in opens the door: no token, a made-up one, an AI's, a hooks key, a signed-in browser", () =>
    world(
      async ({ r }) => {
        const ann = await computer(r, "cmp_ann", { email: ANN });
        const ai = await connect(r, { browser: ann.signedIn.browser });
        const key = r.app.accounts.hooksKeys.issue(personOf(r, ANN).id, "test");
        const hooksKey = Object.values(key).find((v) => typeof v === "string" && v.length > 30) as string;
        assert.ok(hooksKey !== undefined);
        for (const route of EVERY) {
          const fields = good("cmp_ann", ann.log, ann.signedIn.accountId)[route];
          for (const token of [null, "nope", ai.access, ai.refresh, ann.signedIn.refresh, hooksKey]) refused(await call(r.origin, token, route, fields), 401, "token");
          const page = await ann.signedIn.browser.go(SYNC_PATHS[route], { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ v: 1, ...fields }) });
          assert.equal(page.status, 401);
        }
        // And the other way: a computer's token is no AI's.
        assert.equal((await rpc(`${r.origin}/mcp`, "tools/list", {}, bearer(ann.token))).status, 401);
        assert.equal((await rpc(`${r.origin}/mcp`, "tools/list", {}, bearer(ai.access))).status, 200);
      },
      { hooksDoor: true },
    ));

  test("a token taken back while its request was on the way does nothing", () =>
    world(async ({ r }) => {
      const ann = await computer(r, "cmp_ann", { email: ANN });
      const body = JSON.stringify({ v: 1, computer: "cmp_ann", account: ann.signedIn.accountId, log: ann.log, batch: [save("mem_late", "too late")] });
      const answered = new Promise<{ status: number; code: unknown }>((done, fail) => {
        const req = request(`${r.origin}${SYNC_PATHS.append}`, { method: "POST", headers: { "content-type": "application/json", "content-length": Buffer.byteLength(body), ...bearer(ann.token) } }, (res) => {
          res.resume();
          done({ status: res.statusCode ?? 0, code: res.headers["counterparts-sync-error"] });
        });
        req.on("error", fail);
        req.write(body.slice(0, 40));
        setTimeout(() => {
          void (async () => {
            const [mine] = await r.app.oauth.connections.computers(personOf(r, ANN).id);
            await r.app.oauth.connections.disconnect(personOf(r, ANN).id, mine!.id);
            req.end(body.slice(40));
          })();
        }, 100);
      });
      assert.deepEqual(await answered, { status: 401, code: "token" });
      assert.equal((await inStore(r, ANN, syncRows))["sync_log"]!.length, 0);
    }));

  test("an account set to be deleted is closed to its computers, and deleting it takes the log with it", () =>
    world(async ({ r }) => {
      const ann = await computer(r, "cmp_ann", { email: ANN });
      const ben = await computer(r, "cmp_ben", { email: BEN });
      await ann.append(save("mem_a", "a"));
      await ben.append(save("mem_b", "b"));
      const { id } = personOf(r, ANN);
      await r.app.scheduleDelete(id);
      assert.equal((await ann.ask("read", { after: 0 })).status, 401);
      await r.app.deleteAccount(id);
      assert.equal((await ann.ask("read", { after: 0 })).status, 401);
      assert.equal((await ben.ask("read", { after: 0 })).body.entries.length, 1, "his is untouched");
      // The same address again is a new person, with no log and nothing of the old one.
      const back = await computer(r, "cmp_ann", { email: ANN });
      assert.notEqual(back.log, ann.log);
      assert.deepEqual((await back.ask("read", { after: 0 })).body.entries, []);
    }));
});

describe("a call that isn't right", () => {
  test("each fault has its own refusal, on every route, and none does anything", () =>
    world(async ({ r }) => {
      const ann = await computer(r, "cmp_ann", { email: ANN });
      await ann.append(save("mem_a", "a"));
      const before = (await inStore(r, ANN, syncRows))["sync_log"];
      for (const route of EVERY) {
        const fields = good("cmp_ann", ann.log, ann.signedIn.accountId)[route];
        const as = (over: Parameters<typeof call>[4]): Promise<Answered> => call(r.origin, ann.token, route, fields, over);
        refused(await as({ method: "GET" }), 405, "method");
        refused(await as({ method: "PUT" }), 405, "method");
        refused(await as({ headers: { origin: r.origin } }), 403, "origin");
        refused(await as({ headers: { "content-type": "text/plain" } }), 415, "content-type");
        for (const raw of ["", "{", "null", "[]", "7", '"x"']) refused(await as({ raw }), 400, "bad-request");
        refused(await as({ raw: JSON.stringify(fields) }), 400, "version");
        refused(await as({ raw: JSON.stringify({ v: 2, ...fields, later: 1 }) }), 400, "version");
        refused(await as({ raw: JSON.stringify({ v: 1, ...fields, extra: 1 }) }), 400, "bad-request");
        refused(await as({ raw: `{"v":1,"__proto__":{"a":1},${JSON.stringify(fields).slice(1)}`.replace(",}", "}") }), 400, "bad-request");
        for (const field of Object.keys(fields)) {
          if (field === "name") continue;
          refused(await call(r.origin, ann.token, route, { ...fields, [field]: undefined }), 400, "bad-request");
          for (const wrong of [null, { a: 1 }, "../x", -1]) refused(await call(r.origin, ann.token, route, { ...fields, [field]: wrong }), 400, "bad-request");
        }
      }
      assert.deepEqual((await inStore(r, ANN, syncRows))["sync_log"], before);
      const notOurs = await call(r.origin, ann.token, "/sync/other");
      assert.deepEqual([notOurs.status, notOurs.headers.get(SYNC_VERSION_HEADER)], [404, null]);
    }, { syncLimits: { perMinute: 100_000, perHour: 100_000 } }));

  test("too much at once is refused whole, with a name; one entry too big is refused alone", () =>
    world(async ({ r }) => {
      const ann = await computer(r, "cmp_ann", { email: ANN });
      refused(await ann.append(...Array.from({ length: MAX_BATCH + 1 }, (_, i) => save(`mem_${String(i)}`, "x"))), 413, "too-big");
      refused(await call(r.origin, ann.token, "append", {}, { raw: " ".repeat(MAX_REQUEST_BYTES + 1) }), 413, "too-big");
      const refs = Array.from({ length: 900 }, (_, i) => `mem_${String(i)}`);
      refused(await ann.append(...Array.from({ length: Math.ceil(MAX_BATCH_REFS / 900) + 1 }, () => ({ ...save("mem_a", "x"), words: refs }))), 413, "too-big");
      refused(await ann.ask("blank", { memories: [], entries: ["mem_a"] }), 400, "bad-request");
      refused(await ann.ask("blank", { memories: Array.from({ length: MAX_BLANK + 1 }, (_, i) => `mem_${String(i)}`) }), 400, "bad-request");
      assert.deepEqual(states(await ann.append(save("mem_big", "x".repeat(MAX_ENTRY_BYTES)), save("mem_ok", "ok"))), ["refused:too-big", "accepted"]);
      assert.equal((await ann.ask("read", { after: 0 })).body.entries.length, 1);
    }));

  test("sent again after the answer was lost, a batch adds nothing, and every other route is as harmless", () =>
    world(async ({ r }) => {
      const ann = await computer(r, "cmp_ann", { email: ANN });
      const batch = [save("mem_a", "a"), save("mem_b", "b")];
      const first = (await ann.append(...batch)).body.receipts as { seq: number; receivedAt: number }[];
      const again = await ann.append(...batch);
      assert.deepEqual(states(again), ["already", "already"]);
      assert.deepEqual((again.body.receipts as { seq: number; receivedAt: number }[]).map((x) => [x.seq, x.receivedAt]), first.map((x) => [x.seq, x.receivedAt]));
      assert.equal((await ann.ask("read", { after: 0 })).body.entries.length, 2);
      assert.equal((await call(r.origin, ann.token, "register", { computer: "cmp_ann", level: 1 })).body.started, false);
      const emptied = (await ann.ask("reset")).body as { ok: boolean; log: string };
      assert.equal(emptied.ok, true);
      assert.deepEqual((await ann.ask("reset")).body, { ok: false, reason: "other-log", log: emptied.log });
      // It sends all the account holds once more, so it can't be had over and over: by this person, that is.
      for (let i = 2; i < SYNC_RESETS_PER_DAY; i += 1) assert.equal((await ann.ask("reset")).status, 200);
      refused(await ann.ask("reset"), 429, "rate-limited");
      assert.equal((await ann.append(save("mem_c", "c"))).status, 200, "the rest goes on");
      const ben = await computer(r, "cmp_ben", { email: BEN });
      assert.equal((await ben.ask("reset")).status, 200);
    }));

  test("two computers sending at once get one order between them", () =>
    world(async ({ r }) => {
      const one = await computer(r, "cmp_one", { email: ANN });
      const two = await computer(r, "cmp_two", { browser: one.signedIn.browser });
      assert.equal(two.log, one.log);
      await Promise.all([one, two].flatMap((c) => [0, 1].map((n) => c.append(...Array.from({ length: 20 }, (_, i) => save(`mem_${c.id}-${String(n)}-${String(i)}`, "x", { computer: c.id }))))));
      const read = async (c: Computer): Promise<string[]> => ((await c.ask("read", { after: 0 })).body.entries as { seq: number; action: { id: string } }[]).map((e) => `${String(e.seq)} ${e.action.id}`);
      const order = await read(one);
      assert.equal(new Set(order.map((o) => o.split(" ")[0])).size, 80);
      assert.deepEqual(await read(two), order);
    }));

  test("calls past the rate, and too many at once, wait their turn; another person's don't", () =>
    world(
      async ({ r }) => {
        const ann = await computer(r, "cmp_ann", { email: ANN });
        for (let i = 0; i < 4; i += 1) assert.equal((await call(r.origin, ann.token, "identity")).status, 200);
        const over = await call(r.origin, ann.token, "identity");
        refused(over, 429, "rate-limited");
        assert.ok(Number(over.headers.get("retry-after")) > 0);
        await computer(r, "cmp_ben", { email: BEN });
      },
      { syncLimits: { perMinute: 5, perHour: 100 } },
    ));

  test("a full account takes no more saves, says so, and still takes a delete", () =>
    world(
      async ({ r }) => {
        const ann = await computer(r, "cmp_ann", { email: ANN });
        refused(await ann.append(save("mem_a", "a")), 507, "full");
        const at = Date.now();
        refused(await ann.append(hold("mem_a", at), save("mem_b", "b")), 507, "full");
        assert.deepEqual(states(await ann.append(hold("mem_a", at), action("erase", { id: "mem_a", heldAt: at }))), ["accepted", "accepted"]);
        // And calling something else a delete is no way round the limit.
        let last: Answered;
        let n = 0;
        do last = await ann.append(...[1, 2, 3].map(() => ({ ...hold("mem_a", at), pad: "x".repeat(900_000) })));
        while (last.status === 200 && (n += 1) < 12);
        refused(last, 507, "full");
      },
      { mcpLimits: { quotaBytes: 1 } },
    ));

  test("nor is taking words out: a full account still does it, made-up names leave nothing behind, and no more of it is taken than of deletes", () =>
    world(
      async ({ r }) => {
        const ann = await computer(r, "cmp_ann", { email: ANN });
        const rows = (): Promise<number> => inStore(r, ANN, (s) => Object.values(syncRows(s)).flat().length);
        const before = await rows();
        const made = (n: number, i: number): string => `${String(n)}-${String(i)}-`.padEnd(60, "x");
        let last: Answered;
        let n = 0;
        do last = await ann.ask("blank", { memories: Array.from({ length: MAX_BLANK }, (_, i) => `mem_${made(n, i)}`), entries: Array.from({ length: MAX_BLANK }, (_, i) => `act_${made(n, i).padEnd(160, "x")}`) });
        while (last.status === 200 && (n += 1) < 60);
        refused(last, 507, "full");
        assert.ok(n > 10);
        assert.equal(await rows(), before);
      },
      { mcpLimits: { quotaBytes: 1 } },
    ));

  test("no word of a memory is in any refusal, any error or any line the server writes", () =>
    world(async ({ r, lines }) => {
      const word = "zanzibar-lantern";
      const ann = await computer(r, "cmp_ann", { email: ANN });
      const said: Answered[] = [];
      said.push(await call(r.origin, ann.token, "append", {}, { raw: `{"v":1,"${word}` }));
      said.push(await ann.ask("append", { batch: [], [word]: word }));
      said.push(await ann.ask("endNight", { date: word, token: word, how: word }));
      said.push(await ann.append({ ...save("mem_a", word), words: [word] }, { id: "act_1", body: word }, word));
      // Accepted, and nothing here can apply it.
      said.push(await ann.append({ ...save("mem_b", word), kind: "some.later.kind" }, { ...save("mem_c", word), payload: { memory: word } }));
      await inStore(r, ANN, (s) => s.syncStep((t) => t.db.run(`CREATE TRIGGER broken BEFORE INSERT ON sync_log BEGIN SELECT RAISE(ABORT, '${word}'); END`)));
      const broken = await ann.append(save("mem_d", word));
      refused(broken, 500, "failed");
      said.push(broken);
      assert.ok(lines.some((l) => l.includes("route")), "the error was reported");
      for (const text of [...said.map((a) => a.text + JSON.stringify([...a.headers])), ...lines]) assert.ok(!text.includes(word), text);
    }));
});

describe("signing a computer in", () => {
  test("the person sees what it asks, can say no, and it isn't counted as an AI", () =>
    world(async ({ r }) => {
      const no = await signInComputer(r, { email: ANN, decision: "deny" });
      assert.ok("refused" in no && no.refused === "access_denied");
      assert.match(no.html, /Sync this computer with your memory\?/);
      assert.match(no.html, /read everything in your online memory/);
      const yes = (await signInComputer(r, { email: ANN })) as SignedIn;
      assert.equal(yes.scope, "sync");
      const { id } = personOf(r, ANN);
      assert.deepEqual(await r.app.oauth.connections.list(id), []);
      assert.equal(r.app.oauth.connections.working(id), false);
      const [mine] = await r.app.oauth.connections.computers(id);
      assert.equal(mine!.active, true);
      const page = await (await yes.browser.go("/account")).text();
      assert.match(page, /<strong>Sync: /);
      assert.match(page, /No AI is connected|Which AI do you use\?/);
      // Disconnect on the account page ends it.
      assert.equal((await call(r.origin, yes.access, "register", { computer: "cmp_ann", level: 1 })).status, 200);
      await yes.browser.form("/account/disconnect", { csrf: csrfOf(page), id: mine!.id });
      refused(await call(r.origin, yes.access, "identity"), 401, "token");
      const here = async (): Promise<number[]> => inStore(r, ANN, (s) => (s.syncRead((t) => t.db.all<{ here: number }>("SELECT left_at IS NULL AS here FROM sync_computers")) ?? []).map((c) => c.here));
      assert.deepEqual(await here(), [0], "the log knows it left");
      // Signed in again, it is a stranger until it registers.
      const back = (await signInComputer(r, { browser: yes.browser })) as SignedIn;
      const { log } = (await call(r.origin, back.access, "identity")).body as { log: string };
      refused(await call(r.origin, back.access, "read", { computer: "cmp_ann", log, after: 0 }), 409, "not-registered");
      assert.equal((await call(r.origin, back.access, "register", { computer: "cmp_ann", level: 1 })).status, 200);
      assert.deepEqual(await here(), [1]);
    }));

  test("the answer with its first token says whose account it is, to that computer alone; until it joins, the account page doesn't call it syncing", () =>
    world(async ({ r }) => {
      const s = (await signInComputer(r, { email: ANN })) as SignedIn;
      assert.equal(s.account, ANN);
      assert.match(s.accountId!, /^acc_[0-9a-f]{32}$/);
      const again = (await signInComputer(r, { browser: s.browser })) as SignedIn;
      const ben = (await signInComputer(r, { email: BEN })) as SignedIn;
      assert.deepEqual([again.accountId, ben.account, ben.accountId === s.accountId], [s.accountId, BEN, false]);
      assert.ok(!r.app.accounts.personByIdentity("email", ANN)!.includes(s.accountId!.slice(4)));
      const fresh = (await (await fetch(`${r.origin}/oauth/token`, { method: "POST", body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: s.refresh, client_id: s.clientId, resource: `${r.origin}/sync` }) })).json()) as Record<string, unknown>;
      assert.ok(typeof fresh["access_token"] === "string" && !("account" in fresh) && !("account_id" in fresh));

      const page = async (): Promise<string> => (await s.browser.go("/account")).text();
      let html = await page();
      assert.equal(html.split(escapeHtml(SYNC_NOT_YET_WORDS)).length, 3, "both of hers");
      assert.ok(!html.includes("/account/computer-name"));
      assert.deepEqual(Object.values(await inStore(r, ANN, syncRows)).flat(), [], "and nothing began");
      assert.equal((await call(r.origin, String(fresh["access_token"]), "register", { computer: "cmp_ann", level: 1 })).status, 200);
      html = await page();
      assert.equal(html.split(escapeHtml(SYNC_NOT_YET_WORDS)).length, 2, "the other one");
      assert.ok(html.includes("/account/computer-name"));
    }));

  test("an AI's sign-in says nothing of whose account it is", () =>
    world(async ({ r }) => {
      const ai = await connect(r, { email: ANN });
      assert.ok(typeof ai.answer["access_token"] === "string" && !("account" in ai.answer) && !("account_id" in ai.answer));
    }));

  test("a page that named one person joins nobody else's account: signed in as another before the press, it is refused, as are their other forms", () =>
    world(async ({ r }) => {
      const browser = new Browser(r.origin);
      await signInByLink(r, browser, "ann@example.com", "", "/account");
      const csrf = csrfOf(await (await browser.go("/account")).text());
      const got = await signInComputer(r, { browser, meanwhile: (b) => switchTo(r, b, "ben@example.com") });
      assert.ok("refused" in got && got.html.includes("ann@example.com"));
      assert.match(got.refused, /^403 [\s\S]*opened for a different account than the one signed in now/);
      const ben = r.app.accounts.personByIdentity("email", "ben@example.com")!;
      assert.deepEqual(await r.app.oauth.connections.computers(ben), []);
      for (const [path, fields] of [["/account/computer-name", { id: "x", name: "y" }], ["/account/waiting", { shown: "x" }]] as const) assert.equal((await browser.form(path, { csrf, ...fields })).status, 403, path);
    }));

  test("only an app on this computer, asking for sync alone, for the sync address", () =>
    world(async ({ r }) => {
      const refusal = async (ask: Parameters<typeof signInComputer>[1]): Promise<string> => {
        const got = await signInComputer(r, { email: ANN, ...ask });
        assert.ok("refused" in got, `let in: ${JSON.stringify(ask)}`);
        return got.refused;
      };
      assert.equal(await refusal({ redirectUri: "https://claude.ai/api/mcp/auth_callback" }), "access_denied");
      await refusal({ scope: "sync memory" });
      await refusal({ scope: "memory" });
      await refusal({ scope: "sync", resource: `${r.origin}/mcp` });
      await refusal({ scope: "sync", resource: `${r.origin}/other` });
      // Nor one that is known by an address, even when it says it is on this computer: ours registers.
      const clientId = "https://apps.example/client.json";
      r.cimd.set(clientId, { client_id: clientId, client_name: "Anns-Laptop", redirect_uris: [LOOPBACK], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] });
      assert.equal(await refusal({ clientId }), "access_denied");
      // And nobody is told it is there to ask for.
      for (const doc of ["oauth-authorization-server", "oauth-protected-resource", "oauth-protected-resource/mcp", "openid-configuration"]) {
        assert.ok(!/"sync|\/sync"/.test(await (await fetch(`${r.origin}/.well-known/${doc}`)).text()), doc);
      }
    }));

  test("an AI's sign-in can't be turned into a computer's: not its code, not its refresh, whatever address it asks for", () =>
    world(async ({ r }) => {
      const ann = await computer(r, "cmp_ann", { email: ANN });
      const sync = `${r.origin}/sync`;
      const trade = async (fields: Record<string, string>): Promise<void> => {
        const res = await fetch(`${r.origin}/oauth/token`, { method: "POST", body: new URLSearchParams(fields) });
        const { access_token: token } = (await res.json()) as { access_token?: string };
        if (token !== undefined) for (const route of EVERY) refused(await call(r.origin, token, route, good("cmp_ann", ann.log)[route]), 401, "token");
        else assert.ok(res.status >= 400);
      };
      for (const scope of [{}, { scope: "sync" }, { scope: "memory" }] as Record<string, string>[]) {
        const ai = await connect(r, { browser: ann.signedIn.browser });
        await trade({ grant_type: "refresh_token", refresh_token: ai.refresh, client_id: ai.clientId, resource: sync, ...scope });
      }
      // The code itself: signed in for `/mcp`, traded for `/sync`. And an app on this computer that asked for memory only.
      for (const scope of ["memory", "sync"]) {
        const got = await signInComputer(r, { browser: ann.signedIn.browser, scope, resource: `${r.origin}/mcp`, tradeFor: sync });
        if (!("refused" in got)) for (const route of EVERY) refused(await call(r.origin, got.access, route, good("cmp_ann", ann.log)[route]), 401, "token");
      }
    }));

  describe("a renewal whose answer was lost", () => {
    interface Given { readonly status: number; readonly access: string; readonly refresh: string }
    const renew = async (origin: string, clientId: string, refresh: string, resource = `${origin}/sync`): Promise<Given> => {
      const res = await fetch(`${origin}/oauth/token`, { method: "POST", body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: refresh, client_id: clientId, resource }) });
      const b = (await res.json()) as { access_token?: string; refresh_token?: string };
      return { status: res.status, access: b.access_token ?? "", refresh: b.refresh_token ?? "" };
    };
    /** So long ago that nobody is taken to be renewing it just now. */
    const later = (r: Rig, s = 31): void => void r.app.oauth.store.db.run("UPDATE oidc SET consumed_at = consumed_at - ? WHERE model = 'RefreshToken' AND consumed_at IS NOT NULL", s);
    /** Everything of a person's sign-ins that still opens something. */
    const live = (r: Rig): string[] => r.app.oauth.store.db.all<{ model: string }>("SELECT model FROM oidc WHERE model IN ('AccessToken', 'RefreshToken') AND consumed_at IS NULL ORDER BY model").map((x) => x.model);
    const works = async (r: Rig, token: string): Promise<boolean> => (await call(r.origin, token, "register", { computer: "cmp_ann", level: 1 })).status === 200;

    test("the same refresh token once more gives the computer a sign-in that goes on, for the same account", () =>
      world(async ({ r }) => {
        const me = (await signInComputer(r, { email: ANN })) as SignedIn;
        const one = await renew(r.origin, me.clientId, me.refresh);
        later(r);
        const again = await renew(r.origin, me.clientId, me.refresh);
        assert.deepEqual([one.status, again.status], [200, 200]);
        assert.ok(await works(r, again.access));
        assert.equal(await works(r, one.access), false, "what was lost is worth nothing");
        // Renewed as always from there, and each of those may lose its answer too.
        const next = await renew(r.origin, me.clientId, again.refresh);
        later(r);
        const late = await renew(r.origin, me.clientId, again.refresh);
        assert.deepEqual([next.status, late.status], [200, 200]);
        assert.ok(await works(r, late.access));
      }));

    test("not a third time; not once the next one was used; not after a week: then the sign-in ends, as somebody else may have it", () =>
      world(async ({ r }) => {
        const ends = async (how: string, ask: (me: SignedIn) => Promise<Given>, of: (me: SignedIn) => string = (me) => me.refresh): Promise<void> => {
          const me = (await signInComputer(r, { email: ANN })) as SignedIn;
          const live = await ask(me);
          assert.ok(await works(r, live.access), how);
          later(r);
          assert.equal((await renew(r.origin, me.clientId, of(me))).status, 400, how);
          assert.equal(await works(r, live.access), false, how);
          assert.equal((await renew(r.origin, me.clientId, live.refresh)).status, 400, how);
        };
        await ends("a third time", async (me) => (await renew(r.origin, me.clientId, me.refresh), later(r), renew(r.origin, me.clientId, me.refresh)));
        await ends("the next one used", async (me) => renew(r.origin, me.clientId, (await renew(r.origin, me.clientId, me.refresh)).refresh));
        await ends("too late", async (me) => {
          const live = await renew(r.origin, me.clientId, me.refresh);
          r.app.oauth.store.db.run("UPDATE oidc SET consumed_at = consumed_at - 604801 WHERE model = 'RefreshToken'");
          return live;
        });
        // The one that was thought lost is used after all.
        let lost = "";
        await ends("two hold it", async (me) => ((lost = (await renew(r.origin, me.clientId, me.refresh)).refresh), later(r), renew(r.origin, me.clientId, me.refresh)), () => lost);
      }));

    const DAYS = 24 * 60 * 60;
    test("a laptop closed just then and opened six days later is still signed in, and what it never got is worth nothing", () =>
      world(async ({ r }) => {
        const me = (await signInComputer(r, { email: ANN })) as SignedIn;
        const lost = await renew(r.origin, me.clientId, me.refresh);
        later(r, 6 * DAYS);
        const again = await renew(r.origin, me.clientId, me.refresh);
        assert.equal(again.status, 200);
        assert.equal(await works(r, lost.access), false);
        assert.ok(await works(r, again.access));
        // Whoever has the lost one all the same ends it for both.
        later(r);
        assert.equal((await renew(r.origin, me.clientId, lost.refresh)).status, 400);
        assert.equal(await works(r, again.access), false);
      }));

    test("one call with the new one, and the old one is refused from then on, and ends the sign-in", () =>
      world(async ({ r }) => {
        const me = (await signInComputer(r, { email: ANN })) as SignedIn;
        const first = await renew(r.origin, me.clientId, me.refresh);
        assert.ok(await works(r, first.access));
        later(r);
        assert.equal((await renew(r.origin, me.clientId, me.refresh)).status, 400);
        assert.equal(await works(r, first.access), false);
        // The token from before the renewal says nothing of its answer: another program may still go by it.
        const two = (await signInComputer(r, { browser: me.browser })) as SignedIn;
        await renew(r.origin, two.clientId, two.refresh);
        assert.ok(await works(r, two.access));
        later(r);
        assert.equal((await renew(r.origin, two.clientId, two.refresh)).status, 200);
      }));

    for (const how of ["disconnected on the account page", "the account is closed"])
      test(`${how}: neither the old one nor the new one is worth anything, in that week too`, () =>
        world(async ({ r }) => {
          const me = (await signInComputer(r, { email: ANN })) as SignedIn;
          const first = await renew(r.origin, me.clientId, me.refresh);
          const person = r.app.accounts.personByIdentity("email", ANN)!;
          if (how.startsWith("dis")) for (const g of r.app.oauth.store.grantsOf(person)) await r.app.oauth.connections.disconnect(person, g.id);
          else {
            const csrf = csrfOf(await (await me.browser.go("/account")).text());
            assert.equal((await me.browser.form("/account/delete", { csrf, when: "now", confirm: ANN })).status, 200);
          }
          later(r);
          for (const t of [me.refresh, first.refresh]) assert.equal((await renew(r.origin, me.clientId, t)).status, 400);
          assert.equal(await works(r, first.access), false);
        }));

    test("signed in again after the old token's own time was over: whoever renewed with it in between is out, and no other computer", () =>
      world(async ({ r }) => {
        const me = (await signInComputer(r, { email: ANN })) as SignedIn;
        assert.ok(await works(r, me.access));
        const desk = (await signInComputer(r, { browser: me.browser })) as SignedIn;
        const asDesk = async (): Promise<number> => (await call(r.origin, desk.access, "register", { computer: "cmp_desk", level: 1 })).status;
        assert.equal(await asDesk(), 200);
        await renew(r.origin, me.clientId, me.refresh);
        later(r, 6 * DAYS);
        const thief = await renew(r.origin, me.clientId, me.refresh);
        assert.ok(await works(r, thief.access));
        // The server lets go of it after 30 days: then it knows nothing of who comes with it.
        r.app.oauth.store.db.run("DELETE FROM oidc WHERE model = 'RefreshToken' AND consumed_at IS NOT NULL");
        assert.equal((await renew(r.origin, me.clientId, me.refresh)).status, 400);
        assert.ok(await works(r, thief.access), "nobody is out yet");
        const again = (await signInComputer(r, { browser: me.browser })) as SignedIn;
        assert.ok(await works(r, again.access));
        assert.equal(await works(r, thief.access), false);
        assert.equal((await renew(r.origin, me.clientId, thief.refresh)).status, 400);
        assert.deepEqual([await works(r, again.access), await asDesk()], [true, 200]);
        assert.equal((await r.app.oauth.connections.computers(r.app.accounts.personByIdentity("email", ANN)!)).length, 2);
      }));

    const TIMES = 20;
    test("two programs renew it at the same moment, twenty times over: one is first, the other is told to try again, and one sign-in lives", () =>
      world(async ({ r }) => {
        const me = (await signInComputer(r, { email: ANN })) as SignedIn;
        let refresh = me.refresh;
        for (let i = 0; i < TIMES; i++) {
          r.app.oauth.store.db.run("DELETE FROM oidc WHERE model = 'AccessToken'");
          const two = await Promise.all([renew(r.origin, me.clientId, refresh), renew(r.origin, me.clientId, refresh)]);
          assert.deepEqual(two.map((x) => x.status).sort(), [200, 503]);
          const first = two.find((x) => x.status === 200)!;
          assert.deepEqual(live(r), ["AccessToken", "RefreshToken"]);
          assert.ok(await works(r, first.access));
          refresh = first.refresh;
        }
      }));

    test("twenty such pairs at once, and the same again when the first answer was lost", () =>
      world(async ({ r }) => {
        const me = (await signInComputer(r, { email: ANN })) as SignedIn;
        const all = async (): Promise<Given> => {
          r.app.oauth.store.db.run("DELETE FROM oidc WHERE model = 'AccessToken'");
          const got = await Promise.all(Array.from({ length: 2 * TIMES }, () => renew(r.origin, me.clientId, me.refresh)));
          const won = got.filter((x) => x.status === 200);
          assert.equal(won.length, 1);
          assert.ok(got.every((x) => x.status === 200 || x.status === 503));
          assert.deepEqual(live(r), ["AccessToken", "RefreshToken"]);
          return won[0]!;
        };
        const lost = await all();
        later(r);
        const kept = await all();
        assert.ok(await works(r, kept.access));
        assert.equal(await works(r, lost.access), false);
        assert.equal((await renew(r.origin, me.clientId, kept.refresh)).status, 200);
      }));

    test("disconnected on the account page while it is being renewed: no token of it is left, whichever came first", () =>
      world(async ({ r }) => {
        let browser: Browser | undefined;
        for (let i = 0; i < TIMES; i++) {
          const me = (await signInComputer(r, browser === undefined ? { email: ANN } : { browser })) as SignedIn;
          browser = me.browser;
          const person = r.app.accounts.personByIdentity("email", ANN)!;
          const grants = r.app.oauth.store.grantsOf(person);
          const asked = [renew(r.origin, me.clientId, me.refresh), renew(r.origin, me.clientId, me.refresh)];
          // At another point of the renewal each time.
          for (let k = 0; k < i; k++) await new Promise((next) => setImmediate(next));
          for (const g of grants) await r.app.oauth.connections.disconnect(person, g.id);
          const got = await Promise.all(asked);
          assert.deepEqual(live(r), []);
          for (const x of got) if (x.status === 200) assert.equal(await works(r, x.access), false);
          assert.equal((await renew(r.origin, me.clientId, me.refresh)).status, 400);
        }
      }));

    test("another app can't use it so, and an AI's sign-in has no second time at all", () =>
      world(async ({ r }) => {
        const me = (await signInComputer(r, { email: ANN })) as SignedIn;
        const other = (await signInComputer(r, { email: "ben@example.com" })) as SignedIn;
        const one = await renew(r.origin, me.clientId, me.refresh);
        assert.equal((await renew(r.origin, other.clientId, me.refresh)).status, 400);
        assert.ok(await works(r, one.access), "nor end it");
        const ai = await connect(r, { email: "cat@example.com" });
        assert.equal((await renew(r.origin, ai.clientId, ai.refresh, `${r.origin}/mcp`)).status, 200);
        assert.equal((await renew(r.origin, ai.clientId, ai.refresh, `${r.origin}/mcp`)).status, 400);
      }));
  });

  test("a refreshed sign-in goes on working, and stays a computer's", () =>
    world(async ({ r }) => {
      const me = (await signInComputer(r, { email: ANN })) as SignedIn;
      const again = async (over: Record<string, string>): Promise<{ status: number; body: { access_token: string; scope?: string } }> => {
        const res = await fetch(`${r.origin}/oauth/token`, { method: "POST", body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: me.refresh, client_id: me.clientId, ...over }) });
        return { status: res.status, body: (await res.json()) as { access_token: string } };
      };
      const wide = await again({ resource: `${r.origin}/mcp` });
      assert.ok(wide.status >= 400 || (await rpc(`${r.origin}/mcp`, "tools/list", {}, bearer(wide.body.access_token))).status === 401);
      const fresh = (await signInComputer(r, { browser: me.browser })) as SignedIn;
      const res = await fetch(`${r.origin}/oauth/token`, { method: "POST", body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: fresh.refresh, client_id: fresh.clientId, resource: `${r.origin}/sync` }) });
      assert.equal(res.status, 200);
      const { access_token: token } = (await res.json()) as { access_token: string };
      assert.equal((await call(r.origin, token, "register", { computer: "cmp_ann", level: 1 })).status, 200);
      assert.equal((await rpc(`${r.origin}/mcp`, "tools/list", {}, bearer(token))).status, 401);
    }));
});

describe("the switch", () => {
  test("off: every path is a 404, no computer can sign in, an AI's day writes no sync row, and the public documents are the same", async () => {
    const docs = async (r: Rig): Promise<string[]> =>
      Promise.all(["oauth-authorization-server", "oauth-protected-resource", "oauth-protected-resource/mcp"].map(async (d) => (await (await fetch(`${r.origin}/.well-known/${d}`)).text()).replaceAll(r.origin, "ORIGIN")));
    let off: string[] = [];
    await world(
      async ({ r }) => {
        off = await docs(r);
        const ai = await connect(r, { email: ANN });
        await firstCall(r, ai);
        for (const route of EVERY) {
          const got = await call(r.origin, ai.access, route, good("cmp_ann", "log_x")[route]);
          assert.deepEqual([got.status, got.headers.get(SYNC_VERSION_HEADER)], [404, null]);
        }
        assert.ok("refused" in (await signInComputer(r, { browser: ai.browser })));
        // The account page's own two addresses for it are like any that isn't there.
        const csrf = csrfOf(await (await ai.browser.go("/account")).text());
        const none = await ai.browser.form("/account/no-such-page", { csrf });
        const pages = [await ai.browser.go("/account/waiting"), await ai.browser.form("/account/waiting", { csrf, shown: "x" }), await ai.browser.form("/account/computer-name", { csrf, id: "x", name: "y" })];
        const body = await none.text();
        for (const got of pages) assert.deepEqual([got.status, await got.text()], [404, body]);
        const rows = await inStore(r, ANN, syncRows);
        assert.equal(Object.keys(rows).length, SYNC_TABLES.length);
        assert.deepEqual(Object.values(rows).flat(), []);
      },
      { sync: false },
    );
    await world(async ({ r }) => assert.deepEqual(await docs(r), off));
  });

  test("the real server: HOSTED_SYNC=1 and nothing else opens it", async () => {
    for (const [value, status] of [[undefined, 404], ["true", 404], ["1", 401]] as const) {
      const { root, remove } = tempRoot("sync-b-serve");
      const port = await freePort();
      const origin = `http://127.0.0.1:${String(port)}`;
      const served = await spawnServe({ HOME: root, PATH: process.env["PATH"] ?? "/usr/bin:/bin", COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1", MAIL: "log", HOSTED_DATA_ROOT: join(root, "volume"), PUBLIC_ORIGIN: origin, PORT: String(port), BACKUPS: "off", ...(value === undefined ? {} : { HOSTED_SYNC: value }) }, 60_000);
      try {
        assert.ok(served.up, served.stderr());
        assert.equal((await call(origin, "nope", "identity")).status, status, String(value));
      } finally {
        await served.stop();
        remove();
      }
    }
  });

  test("on, an account no computer has joined still gains no row, and asking about it makes none", () =>
    world(async ({ r }) => {
      const ai = await connect(r, { email: ANN });
      await firstCall(r, ai);
      const me = (await signInComputer(r, { browser: ai.browser })) as SignedIn;
      for (const route of EVERY) if (route !== "register") refused(await call(r.origin, me.access, route, good("cmp_ann", "log_x", me.accountId)[route]), 409, "not-registered");
      assert.deepEqual(Object.values(await inStore(r, ANN, syncRows)).flat(), []);
    }));
});

describe("what a computer is called", () => {
  test("seen before it is allowed, kept in the person's own memory alone, and theirs to change", () =>
    world(async ({ r }) => {
      const signIns = (): string => {
        const db = openReadOnly(join(r.app.tenants.root, "..", "control", "oauth.sqlite"), false);
        try {
          return JSON.stringify(db.prepare("SELECT payload FROM oidc").all());
        } finally {
          db.close();
        }
      };
      const ann = await computer(r, "cmp_ann", { email: ANN, name: "Anns-\u2028\ufeff<b>Mac\u2029</b>\u202e\u061c" });
      assert.ok(ann.signedIn.html.includes("it will be called <strong>Anns-&lt;b&gt;Mac&lt;/b&gt;</strong>"));
      const account = async (c: Computer): Promise<string> => (await c.signedIn.browser.go("/account")).text();
      const nameOf = async (): Promise<unknown> => ((await call(r.origin, ann.token, "computers")).body as { computers: { name: string }[] }).computers[0]!.name;
      assert.ok((await account(ann)).includes("Sync: Anns-&lt;b&gt;Mac&lt;/b&gt;</strong>"));
      assert.equal(await nameOf(), "Anns-<b>Mac</b>");
      const [row] = await r.app.oauth.connections.computers(personOf(r, ANN).id);
      assert.equal(row!.client, "a computer", "the sign-in's own record has let it go");

      const ben = await computer(r, "cmp_ben", { email: BEN, name: "Bens-Mac" });
      const rename = async (c: Computer, name: string): Promise<Response> => c.signedIn.browser.form("/account/computer-name", { csrf: csrfOf(await account(c)), id: row!.id, name });
      assert.equal((await rename(ben, "Mine now")).status, 400, "nobody else's");
      assert.equal((await rename(ann, " \u200b ")).status, 400);
      assert.equal(await nameOf(), "Anns-<b>Mac</b>");
      assert.equal((await rename(ann, "The desk")).status, 303);
      assert.ok((await account(ann)).includes("Sync: The desk</strong>"));
      assert.equal(await nameOf(), "The desk");
      // It says it is here again; a name sent with that is not a thing it can say.
      assert.equal((await call(r.origin, ann.token, "register", { computer: "cmp_ann", level: 1 })).status, 200);
      refused(await call(r.origin, ann.token, "register", { computer: "cmp_ann", name: "Anns-Mac", level: 1 }), 400, "bad-request");
      assert.equal(await nameOf(), "The desk");
      assert.ok(!signIns().includes("Anns-"), "nor in any other of its rows");
      assert.ok(signIns().includes("client_id"));

      await ann.signedIn.browser.form("/account/disconnect", { csrf: csrfOf(await account(ann)), id: row!.id });
      assert.equal(await inStore(r, ANN, (s) => s.syncRead((t) => t.db.get<{ name: string | null }>("SELECT name FROM sync_computers"))!.name), null);
    }));
});

describe("the online memory is a copy too", () => {
  const ask = (r: Rig, ai: { readonly access: string }) => (name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> => tool(`${r.origin}/mcp`, name, args, bearer(ai.access));
  const entriesOf = async (c: Computer): Promise<{ seq: number; receivedAt: number; action: { computer: string; kind: string; words: string[]; payload: unknown } }[]> => (await c.ask("read", { after: 0 })).body.entries;

  test("what a computer sends is in the online memory before it has its receipt, once", () =>
    world(async ({ r }) => {
      const ann = await computer(r, "cmp_ann", { email: ANN });
      const ai = await connect(r, { browser: ann.signedIn.browser });
      assert.deepEqual(states(await ann.append(save("mem_orchard0", "The orchard gate sticks in the rain.", { computer: "cmp_ann" }))), ["accepted"]);
      const found = await ask(r, ai)("recall", { question: "orchard gate" });
      assert.ok(JSON.stringify(found).includes("sticks in the rain"), JSON.stringify(found).slice(0, 400));
      assert.notEqual(await inStore(r, ANN, wakeBehind), null, "the next wake is written again");
      assert.equal((await entriesOf(ann)).length, 1, "it came from the log, so it isn't sent there again");
    }));

  test("what an AI saves online, through `remember`, is there for the computers", () =>
    world(async ({ r }) => {
      const ann = await computer(r, "cmp_ann", { email: ANN });
      const ai = await connect(r, { browser: ann.signedIn.browser });
      const { session } = (await ask(r, ai)("wake", {})) as { session: string };
      await ask(r, ai)("remember", { session, text: "The kiln reaches heat at nine in the evening." });
      assert.ok((await entriesOf(ann)).some((e) => e.action.kind === "save" && JSON.stringify(e.action.payload).includes("The kiln reaches heat")));
    }));

  test("what is done online is in the log at the end of the same turn, under the online memory's own id, dated when it was done", () =>
    world(async ({ r }) => {
      const ann = await computer(r, "cmp_ann", { email: ANN });
      const { storeId } = personOf(r, ANN);
      const before = Date.now();
      const id = await r.app.tenants.withTenant(storeId, {}, (target, server) =>
        target.serial(async () => {
          const { store } = server.counterpart;
          return store.withAction(
            () => store.put({ type: "memory", kind: "fact", body: "The kiln reaches heat at nine." }),
            (made) => [{ kind: "save", payload: { memory: asWritten(made, "The kiln reaches heat at nine.") } }],
          );
        }),
      );
      const [entry, ...more] = await entriesOf(ann);
      assert.deepEqual(more, []);
      assert.deepEqual([entry!.action.kind, entry!.action.words], ["save", [id]]);
      assert.equal(entry!.action.computer, ((await call(r.origin, ann.token, "computers")).body as { account: string }).account);
      assert.ok(entry!.receivedAt >= before && entry!.receivedAt <= Date.now());
      assert.equal((await inStore(r, ANN, syncRows))["sync_queue"]!.filter((q) => (q as { sent_at: unknown }).sent_at === null).length, 0);
    }));

  test("what the online memory already held is in the log from the first computer on, and in the new log after a reset", () =>
    world(async ({ r }) => {
      const ai = await connect(r, { email: ANN });
      await firstCall(r, ai);
      const words = "Likes a walk by the river before breakfast.";
      const ann = await computer(r, "cmp_ann", { browser: ai.browser });
      const told = async (log: string): Promise<{ n: number; head: number }> => {
        const { body } = await call(r.origin, ann.token, "read", { computer: "cmp_ann", log, after: 0 });
        return { n: (body.entries as unknown[]).filter((e) => JSON.stringify(e).includes(words)).length, head: body.head as number };
      };
      const first = await told(ann.log);
      assert.equal(first.n, 1);
      const { log } = (await ann.ask("reset")).body as { log: string };
      const second = await told(log);
      assert.equal(second.n, 1);
      assert.ok(second.head > first.head);
    }));

  test("deleted in a chat online, it is hidden on the computers; the undo is taken back everywhere; erased, its words leave the log", () =>
    world(async ({ r }) => {
      const ann = await computer(r, "cmp_ann", { email: ANN });
      const ai = await connect(r, { browser: ann.signedIn.browser });
      const say = ask(r, ai);
      await ann.append(save("mem_lamp00", "The lamp oil is in the shed."));
      const { session } = (await say("wake", {})) as { session: string };
      const kinds = async (): Promise<string[]> => (await entriesOf(ann)).map((e) => e.action.kind);
      await say("recall", { session, question: "lamp oil" });
      const gone = await say("delete_memory", { session, id: "mem_lamp00" });
      assert.equal(gone["ok"], true, JSON.stringify(gone));
      assert.deepEqual(await kinds(), ["save", "hold"]);
      const back = await say("delete_memory", { session, id: "mem_lamp00", undo: true });
      assert.equal(back["ok"], true, JSON.stringify(back));
      assert.ok((await kinds()).includes("release"));
      assert.equal(await inStore(r, ANN, (s) => s.holdState("mem_lamp00")), null, "the account took it at the end of that turn");
      // Erased on a computer that is never heard from again.
      const at = Date.now();
      await ann.append(hold("mem_lamp00", at), action("erase", { id: "mem_lamp00", heldAt: at }));
      const all = await ann.ask("read", { after: 0 });
      assert.ok(!all.text.includes("lamp oil"));
      assert.equal(JSON.stringify(await say("recall", { question: "lamp oil" })).includes("in the shed"), false);
      assert.ok((r.app.accounts.removalDueAt(personOf(r, ANN).storeId) ?? Infinity) <= Date.now());
      assert.equal(await r.app.finishDueHolds(), 1);
      assert.equal(await inStore(r, ANN, (s) => s.isErased("mem_lamp00")), true);
    }));

  test("an erase the undo beat takes nothing, not even from what only quotes the memory; one it didn't beat takes both", () =>
    world(async ({ r }) => {
      const ann = await computer(r, "cmp_ann", { email: ANN });
      const WORDS = "the spare lamp oil is in the shed behind the ladder";
      await ann.append(save("mem_lamp00", `Ann says ${WORDS}.`), save("mem_note00", `Told again on Sunday: ${WORDS}.`));
      // The note moved on; what it used to say is in the log under its own name.
      await inStore(r, ANN, (s) => s.revise("mem_note00", { body: "Told again on Sunday: look where the ladder is." }));
      const said = async (): Promise<string[]> => (await entriesOf(ann)).filter((e) => JSON.stringify(e).includes(WORDS)).map((e) => String(e.action.kind));
      const before = await said();
      assert.ok(before.length >= 2, before.join());
      const undone = Date.now() - 2 * HOUR;
      await ann.append(hold("mem_lamp00", undone), release("mem_lamp00", undone), action("erase", { id: "mem_lamp00", heldAt: undone }));
      await r.app.finishDueHolds();
      assert.deepEqual(await said(), before);
      assert.equal(await inStore(r, ANN, (s) => s.readProse("mem_lamp00").body), `Ann says ${WORDS}.`);

      const at = Date.now() - HOUR;
      await ann.append(hold("mem_lamp00", at), action("erase", { id: "mem_lamp00", heldAt: at }));
      await r.app.finishDueHolds();
      assert.deepEqual(await said(), []);
      assert.equal(await inStore(r, ANN, (s) => s.readProse("mem_note00").body), "Told again on Sunday: look where the ladder is.");
    }));

  test("a delete waiting online is on the erase timer, whichever way it came", () =>
    world(async ({ r }) => {
      const ann = await computer(r, "cmp_ann", { email: ANN });
      await ann.append(save("mem_a", "The lamp oil is in the shed."));
      const { storeId } = personOf(r, ANN);
      // The other thing the timer is set for, out of the way: the day's look at how long words have been here.
      await inStore(r, ANN, (s) => s.syncStep((t) => t.set("log.words.looked", `${String(Date.now() + 72 * HOUR)} 0 1`)));
      // As a handler leaves it: no chat passed, so nothing told the timer.
      const held = await inStore(r, ANN, (s) => holdForRemoval(s, "mem_a"));
      assert.equal(held.ok, true);
      await call(r.origin, ann.token, "identity");
      const due = r.app.accounts.removalDueAt(storeId) ?? 0;
      assert.ok(due > Date.now() + 23 * HOUR && due < Date.now() + 25 * HOUR);
    }));

  test("one entry the online memory can't apply is set aside there, and the next ones are applied", () =>
    world(async ({ r }) => {
      const ann = await computer(r, "cmp_ann", { email: ANN });
      assert.deepEqual(states(await ann.append({ ...save("mem_odd", "x"), kind: "some.later.kind" }, save("mem_after", "The ferry is late on Fridays."))), ["accepted", "accepted"]);
      assert.equal(await inStore(r, ANN, (s) => s.readProse("mem_after").body), "The ferry is late on Fridays.");
      const aside = (await inStore(r, ANN, syncRows))["sync_aside"] as { reason: string }[];
      assert.deepEqual(aside.map((x) => x.reason), ["unknown-kind"]);
    }));

  test("when the online memory can't take its turn, the computer's receipt stands and the next turn applies it", () =>
    world(async ({ r, lines }) => {
      const ann = await computer(r, "cmp_ann", { email: ANN });
      await inStore(r, ANN, (s) => s.syncStep((t) => t.db.run("CREATE TRIGGER broken BEFORE INSERT ON sync_applied BEGIN SELECT RAISE(ABORT, 'no'); END")));
      assert.deepEqual(states(await ann.append(save("mem_a", "The lamp oil is in the shed."))), ["accepted"]);
      assert.ok(lines.some((l) => l.includes("tenant")), "and it was reported");
      await inStore(r, ANN, (s) => s.syncStep((t) => t.db.run("DROP TRIGGER broken")));
      assert.equal((await ann.ask("read", { after: 0 })).status, 200);
      assert.equal(await inStore(r, ANN, (s) => s.readProse("mem_a").body), "The lamp oil is in the shed.");
    }));

  test("put back from a backup, an account with a log has a new one, and one without is left alone", async () => {
    const { root, remove } = tempRoot("sync-b-restore");
    try {
      const first = await rig(root, { sync: true });
      const ann = await computer(first, "cmp_ann", { email: ANN });
      await ann.append(save("mem_a", "a"));
      await firstCall(first, await connect(first, { email: BEN }));
      const stores = [ANN, BEN].map((e) => personOf(first, e).storeId);
      await first.close();
      for (const id of stores) {
        const [dir] = readdirSync(root, { recursive: true, encoding: "utf8" }).filter((p) => p.endsWith(id)).map((p) => join(root, p));
        writeFileSync(join(dir!, RESTORED_MARKER), "");
      }
      const second = await rig(root, { sync: true });
      try {
        assert.deepEqual(Object.values(await inStore(second, BEN, syncRows)).flat(), []);
        const back = await computer(second, "cmp_ann", { email: ANN });
        assert.notEqual(back.log, ann.log);
        assert.deepEqual(((await back.ask("read", { after: 0 })).body.entries as { action: { words: string[] } }[]).map((e) => e.action.words), [["mem_a"]], "filled again from what came back");
        assert.equal((await call(second.origin, back.token, "read", { computer: "cmp_ann", log: ann.log, after: 1 })).body.reason, "other-log");
      } finally {
        await second.close();
      }
    } finally {
      remove();
    }
  });
});
