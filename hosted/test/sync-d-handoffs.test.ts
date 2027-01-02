/**
 * HANDOFFS AND THE ONLINE MEMORY, which has no folders: it carries the live
 * ones for computers that join later, and only those (`handlers/handoffs.ts`).
 * Through the real server and door, written with the real tool on real stores.
 * Invented words only. Hermetic.
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";

import { run } from "../../src/adapters/cli/index.js";
import { syncRound } from "../../src/adapters/sync/round.js";
import { endCarried } from "../../src/core/sync/handlers/handoffs.js";
import type { Store } from "../../src/core/store/index.js";
import type { AccountLog } from "../../src/core/sync/log.js";
import type { SyncRoute } from "../../src/core/sync/wire.js";
import { computer as machine } from "../../test/sync-d-fixture.js";
import type { Computer as Machine } from "../../test/sync-d-fixture.js";
import { StoreLog } from "../src/sync-log.js";
import { tempRoot } from "./helpers.js";
import { rig } from "./oauth-rig.js";
import type { Browser } from "./oauth-rig.js";
import { call, computer } from "./sync-b-kit.js";

const ANN = "ann@example.com";
const DAY = 86_400_000;
const KILN = "github.com/someone/kiln";

interface World {
  online<T>(fn: (s: Store) => T | Promise<T>): Promise<T>;
  /** What the person's account page says waits, if it says so. */
  page(): Promise<string | null>;
  join(name: string): Promise<{ readonly m: Machine; round(): Promise<void>; says(): string[] }>;
}

async function world(run: (w: World) => Promise<void>): Promise<void> {
  const { root, remove } = tempRoot("sync-d-handoffs");
  const prior = process.env["COUNTERPARTS_DATA_DIR"];
  process.env["COUNTERPARTS_DATA_DIR"] = join(root, "never");
  const r = await rig(root, { sync: true });
  const machines: Machine[] = [];
  let browser: Browser | undefined;
  try {
    await run({
      online: (fn) =>
        r.app.tenants.withTenant(r.app.accounts.person(r.app.accounts.personByIdentity("email", ANN)!)!.storeId!, {}, (target, server) => target.serial(async () => fn(server.counterpart.store))),
      page: async () => {
        const res = await browser!.go("/account");
        const html = await res.text();
        assert.ok(res.status === 200 && html.includes("Anns-Laptop"), String(res.status));
        return /href="\/account\/waiting"/.exec(html)?.[0] ?? null;
      },
      join: async (name) => {
        const c = await computer(r, `cmp_${name}`, browser === undefined ? { email: ANN } : { browser });
        browser ??= c.signedIn.browser;
        const ask = async (route: SyncRoute, fields: Record<string, unknown>): Promise<never> => {
          const a = await c.ask(route, fields);
          assert.equal(a.status, 200, `${route}: ${a.text}`);
          return a.body as never;
        };
        const line: AccountLog = {
          identity: async () => (await call(r.origin, c.token, "identity")).body as never,
          append: (log, batch) => ask("append", { log, batch }),
          read: (log, after, limit, how) => ask("read", { log, after, ...(limit === undefined ? {} : { limit }), ...how }),
          blank: (log, memories, entries) => ask("blank", { log, memories, ...(entries === undefined ? {} : { entries }) }),
          reset: () => Promise.reject(new Error("not here")),
          claimNight: (log, n) => ask("claimNight", { log, date: n.date, cursor: n.cursor, forMs: n.forMs }),
          endNight: (log, n) => ask("endNight", { log, ...n }),
        };
        const m = await machine(join(root, "machines"), name, line, Date.now());
        machines.push(m);
        m.store.syncStep((t) => t.setAddress(`/at/${name}`, KILN, 1));
        return {
          m,
          round: async () => assert.equal((await syncRound(m.store, () => line)).stopped, null),
          says: () => m.server.counterpart.handoffs.readAll(`/at/${name}`).map((h) => h.body),
        };
      },
    });
  } finally {
    for (const m of machines) m.server.counterpart.close();
    await r.close();
    if (prior === undefined) delete process.env["COUNTERPARTS_DATA_DIR"];
    else process.env["COUNTERPARTS_DATA_DIR"] = prior;
    remove();
  }
}

const asideOf = (s: Store): string => JSON.stringify(s.syncRead((t) => t.db.all("SELECT state, reason, action FROM sync_aside")));

test("the online memory carries the live one only, a later computer gets that and no other, and its words go with a retire", () =>
  world(async ({ online, page, join: joins }) => {
    const a = await joins("laptop");
    const write = (body: string, session: string) => a.m.did(() => a.m.server.counterpart.handoffs.write({ scope: "/at/laptop", body, session }));
    write("The flue is half done.", "s1");
    await a.round();
    write("The flue is done; the glaze is next.", "s1");
    write("The ladder is at the workshop.", "s2");
    await a.round();
    a.m.did(() => a.m.server.counterpart.handoffs.clear("/at/laptop", { session: "s2" }));
    await a.round();

    // Written over, or retired: its words are gone. What is left isn't waiting for anything.
    const now = await online(asideOf);
    assert.ok(now.includes("the glaze is next"));
    for (const gone of ["half done", "ladder"]) assert.ok(!now.includes(gone), gone);
    assert.equal(await online((s) => s.syncRead((t) => t.waiting().length + t.aside().length)), 0);

    assert.equal(await page(), null);
    // The page would say so if it were waiting.
    const become = (state: string, was: string): Promise<unknown> => online((s) => s.syncStep((t) => t.db.run("UPDATE sync_aside SET state = ? WHERE state = ?", state, was)));
    await become("waiting", "carried");
    assert.notEqual(await page(), null);
    await become("carried", "waiting");

    // The log's own words run out; then another computer joins.
    await online((s) => new StoreLog(s).emptyOld(async () => undefined, { all: true }));
    const late = await joins("mini");
    for (let i = 0; i < 2; i += 1) for (const c of [a, late]) await c.round();
    assert.deepEqual(late.says(), ["The flue is done; the glaze is next."]);
    assert.deepEqual(late.m.store.syncRead((t) => [t.waiting(), t.aside()]), [[], []]);

    // Retired on the later one: everywhere.
    late.m.did(() => late.m.server.counterpart.handoffs.clear("/at/mini", { session: "s1" }));
    for (let i = 0; i < 2; i += 1) for (const c of [late, a]) await c.round();
    assert.deepEqual(a.says(), []);
    assert.ok(!(await online(asideOf)).includes("glaze"));
  }));

test("erased while it is carried: its words are gone online, and a later computer never gets it", () =>
  world(async ({ online, join: joins }) => {
    const a = await joins("laptop");
    const id = a.m.did(() => a.m.server.counterpart.handoffs.write({ scope: "/at/laptop", body: "The flue is half done.", session: "s1" })).id!;
    await a.round();
    assert.ok((await online(asideOf)).includes("flue"));
    const out: string[] = [];
    const code = await run(["remove", id, "--confirm", "--dir", a.m.store.dir], { io: { out: (l) => out.push(l), err: (l) => out.push(l), prompt: async () => id }, env: {}, home: a.m.store.dir });
    assert.equal(code, 0, out.join("\n"));
    for (let i = 0; i < 2; i += 1) await a.round();
    assert.ok(!(await online(asideOf)).includes("flue"));
    const late = await joins("mini");
    await late.round();
    assert.deepEqual(late.says(), []);
  }));

test("carried for 30 days and no longer, though nothing else happens", () =>
  world(async ({ online, join: joins }) => {
    const a = await joins("laptop");
    a.m.did(() => a.m.server.counterpart.handoffs.write({ scope: "/at/laptop", body: "The flue is half done.", session: "s1" }));
    await a.round();
    const older = (days: number): Promise<unknown> => online((s) => s.syncStep((t) => t.db.run("UPDATE sync_aside SET since = since - ?", days * DAY)));
    await older(29);
    const before = await online(endCarried);
    assert.equal(before.ended, 0);
    assert.ok(before.next !== null && before.next - Date.now() < DAY + 60_000);
    // Let go of at the end of that turn.
    await older(1);
    assert.deepEqual(await online(endCarried), { ended: 0, next: null });
    assert.ok(!(await online(asideOf)).includes("flue"));
  }));
