/**
 * WORDS STAY IN THE ACCOUNT'S LOG FOR A MONTH AT MOST (`StoreLog#emptyOld`), and
 * nobody misses anything by it: through the real server and the real door, with
 * real computers' rounds. Time passes by moving the log's own times back.
 * Invented words only. Hermetic.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import { sweepHeldRemovals } from "../../src/adapters/cli/removal.js";
import type { McpServer } from "../../src/adapters/mcp/index.js";
import { scriptArgs } from "../../src/adapters/runtime.js";
import { syncRound } from "../../src/adapters/sync/round.js";
import { holdForRemoval } from "../../src/core/removal-hold.js";
import type { Store } from "../../src/core/store/index.js";
import { DATABASE_FILE } from "../../src/core/store/paths.js";
import { hashText } from "../../src/core/store/prose.js";
import type { AccountLog } from "../../src/core/sync/log.js";
import type { AnyAction } from "../../src/core/sync/types.js";
import { computer as laptopStore } from "../../test/sync-d-fixture.js";
import type { Computer as Machine } from "../../test/sync-d-fixture.js";
import { syncEmptyCommand } from "../src/main.js";
import { SYNC_CLEAR_WORDS, SYNC_WAITING_WORDS } from "../src/pages.js";
import { openDb } from "../../src/core/store/db.js";
import { tenantDir } from "../src/tenants.js";
import { escapeHtml } from "../src/web.js";
import { formFields, tempRoot, tool } from "./helpers.js";
import { Browser, bearer, connect, csrfOf, firstCall, rig, signInByLink } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";
import { HOUR, action, call, computer, hold, release, save } from "./sync-b-kit.js";
import type { Computer } from "./sync-b-kit.js";

const DAY = 24 * HOUR;
const ANN = "ann@example.com";

/** One person's computer: a memory of its own, and its line to the account. */
interface Mine extends Computer {
  readonly m: Machine;
  round(): Promise<void>;
  says(id: string): string | null;
}

interface World {
  readonly r: Rig;
  readonly root: string;
  join(name: string): Promise<Mine>;
  /** The online memory, looked at outside its queue. */
  online<T>(fn: (s: Store) => T): Promise<T>;
  /** So much time goes by on the account, and its timer comes round. */
  later(ms: number): Promise<void>;
  /** The log as it is, without moving anyone's place in it. */
  entries(): Promise<AnyAction[]>;
  inLog(words: string): Promise<boolean>;
}

const overTheDoor = (origin: string, c: Computer): AccountLog => {
  const ask = async (route: Parameters<Computer["ask"]>[0], fields: Record<string, unknown>): Promise<never> => {
    const a = await c.ask(route, fields);
    assert.equal(a.status, 200, `${route}: ${a.text}`);
    return a.body as never;
  };
  return {
    identity: async () => (await call(origin, c.token, "identity")).body as never,
    append: (log, batch) => ask("append", { log, batch }),
    read: (log, after, limit, how) => ask("read", { log, after, ...(limit === undefined ? {} : { limit }), ...how }),
    blank: (log, memories, entries) => ask("blank", { log, memories, ...(entries === undefined ? {} : { entries }) }),
    reset: () => Promise.reject(new Error("not here")),
    claimNight: (log, n) => ask("claimNight", { log, date: n.date, cursor: n.cursor, forMs: n.forMs }),
    endNight: (log, n) => ask("endNight", { log, ...n }),
  };
};

async function world(run: (w: World) => Promise<void>): Promise<void> {
  const { root, remove } = tempRoot("sync-b-words");
  const prior = process.env["COUNTERPARTS_DATA_DIR"];
  process.env["COUNTERPARTS_DATA_DIR"] = join(root, "never");
  const r = await rig(root, { sync: true });
  const machines: Machine[] = [];
  let browser: Browser | undefined;
  let reader: Mine | undefined;
  const storeId = (): string => r.app.accounts.person(r.app.accounts.personByIdentity("email", ANN)!)!.storeId!;
  const online: World["online"] = (fn) => r.app.tenants.withTenant(storeId(), {}, async (_t, server) => fn(server.counterpart.store));
  const entries: World["entries"] = () => online((s) => s.syncRead((t) => t.db.all<{ action: string }>("SELECT action FROM sync_log ORDER BY seq"))!.map((e) => JSON.parse(e.action) as AnyAction));
  try {
    await run({
      r,
      root,
      online,
      entries,
      inLog: async (words) => JSON.stringify(await entries()).includes(words),
      join: async (name) => {
        const c = await computer(r, `cmp_${name}`, browser === undefined ? { email: ANN } : { browser });
        browser ??= c.signedIn.browser;
        const line = overTheDoor(r.origin, c);
        const m = await laptopStore(join(root, "machines"), name, line, Date.now());
        machines.push(m);
        const mine: Mine = {
          ...c,
          m,
          round: async () => {
            const did = await syncRound(m.store, () => line);
            assert.equal(did.stopped, null);
          },
          says: (id) => (m.store.row(id) === undefined || m.store.isErased(id) || m.store.holdState(id) !== null || m.store.row(id)!.body === "" ? null : m.store.readProse(id).body),
        };
        reader ??= mine;
        return mine;
      },
      later: async (ms) => {
        await online((s) =>
          s.syncStep((t) => {
            t.db.run("UPDATE sync_log SET received_at = received_at - ?", ms);
            const looked = (t.get("log.words.looked") ?? "0 0 1").split(" ");
            t.set("log.words.looked", [Number(looked[0]) - ms, ...looked.slice(1)].join(" "));
          }),
        );
        r.app.accounts.noteRemovalDue(storeId(), Date.now() - 1);
        await r.app.finishDueHolds();
        // The store's own file is written anew after it, by a timer of its own (`src/rewrite.ts`).
        await r.app.rewriteFiles();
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

/** Each says how far it has read with its NEXT request, so that takes a round more. */
const caughtUp = async (...cs: Mine[]): Promise<void> => {
  for (let i = 0; i < 3; i += 1) for (const c of cs) await c.round();
};
const everyFile = (dir: string): string[] => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name));
/** The one account's store, as its bytes are on disk. */
const storeBytes = (r: Rig): Buffer => {
  const files = [DATABASE_FILE, `${DATABASE_FILE}-wal`].map((f) => join(tenantDir(r.app.tenants.root, r.app.accounts.liveStoreIds()[0]!), "store", f));
  return Buffer.concat(files.filter((f) => existsSync(f)).map((f) => readFileSync(f)));
};
const told = async (c: Mine, text: string): Promise<string> => String((await c.m.remember({ text }))["id"]);
const reword = (c: Mine, id: string, body: string): void => c.m.did(() => void c.m.store.revise(id, { body, reason: "said better" }));

describe("words leave the log", () => {
  test("a computer that registered and never read anything is waited for a day, and has everything when it comes after all", () =>
    world(async (w) => {
      const a = await w.join("desk");
      // Cut off right after it registered: its sign-in stands, and it never comes back.
      const left = await w.join("shed");
      const kept = await told(a, "The gate by the pond sticks.");
      await caughtUp(a);
      await w.later(DAY + HOUR);
      assert.ok(await w.inLog("gate by the pond"), "it may be about to read");
      await w.online((s) => s.syncStep((t) => t.db.run("UPDATE sync_computers SET seen_at = seen_at - ? WHERE id = 'cmp_shed'", DAY)));
      await w.later(DAY);
      assert.equal(await w.inLog("gate by the pond"), false);
      assert.equal(a.says(kept), "The gate by the pond sticks.");
      for (let i = 0; i < 2; i += 1) await left.round();
      assert.equal(left.says(kept), "The gate by the pond sticks.");
    }));

  test("the words of an erased memory don't wait for it at all", () =>
    world(async (w) => {
      const a = await w.join("desk");
      await w.join("shed");
      const gone = await told(a, "The gate by the pond sticks.");
      await a.round();
      assert.ok(await w.inLog("gate by the pond"));
      await a.append(hold(gone, Date.now() - 2 * DAY), action("erase", { id: gone, heldAt: Date.now() - 2 * DAY }));
      assert.equal(await w.inLog("gate by the pond"), false);
    }));

  test("once everybody has read them, at the next daily look and not before; each entry keeps its place, and a delete stays whole", () =>
    world(async (w) => {
      const [a, b] = [await w.join("desk"), await w.join("attic")];
      const id = await told(a, "The ferry bell was cast in the old foundry.");
      await a.append(hold("mem_gone", Date.now()), action("archive", { id, reason: "the bell was sold to a museum" }));
      await a.round();
      await b.round();
      const before = await w.entries();
      await w.later(HOUR);
      assert.ok(await w.inLog("old foundry"), "a look a day");
      await caughtUp(a, b);
      await w.later(DAY);
      assert.equal(await w.inLog("old foundry"), false);
      assert.equal(await w.inLog("sold to a museum"), false, "nor a reason in somebody's words");
      const after = await w.entries();
      assert.deepEqual(after.map((e) => [e.id, e.kind, e.words]), before.map((e) => [e.id, e.kind, e.words]));
      assert.deepEqual(after.find((e) => e.kind === "hold"), before.find((e) => e.kind === "hold"));
      assert.equal((after.find((e) => e.kind === "archive")!.payload as { id: string }).id, id, "what it does, it still does");
      assert.equal(await w.online((s) => s.readProse(id).body), "The ferry bell was cast in the old foundry.");
    }));

  test("a computer that never comes back holds them for a month, and no longer", () =>
    world(async (w) => {
      const [a, lost] = [await w.join("desk"), await w.join("lost")];
      await told(a, "The ferry key is under the mat.");
      await a.round();
      await caughtUp(lost);
      await told(a, "The ferry bell was cast in the old foundry.");
      await a.round();
      await a.round();
      await w.later(20 * DAY);
      assert.ok(await w.inLog("old foundry"));
      await w.later(9 * DAY + HOUR);
      assert.equal(await w.inLog("old foundry"), false);
    }));

  test("when the last computer goes, at once: taken off on the account page, or signing itself out", () =>
    world(async (w) => {
      for (const how of ["page", "itself", "cut off"] as const) {
        const a = await w.join(how.replace(" ", "-"));
        const words = `The ferry bell rings twice (${how}).`;
        await told(a, words);
        await a.round();
        assert.ok(await w.inLog(words));
        if (how === "page") {
          const html = await (await a.signedIn.browser.go("/account")).text();
          const [row] = await w.r.app.oauth.connections.computers(w.r.app.accounts.personByIdentity("email", ANN)!);
          await a.signedIn.browser.form("/account/disconnect", { csrf: csrfOf(html), id: row!.id });
        } else if (how === "cut off") {
          // Its refresh token used three times, which ends the sign-in: somebody else may have it.
          const refresh = async (): Promise<number> => {
            const res = await fetch(`${w.r.origin}/oauth/token`, { method: "POST", body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: a.signedIn.refresh, client_id: a.signedIn.clientId, resource: `${w.r.origin}/sync` }) });
            // Half a minute passes: sooner is two at once, and the second is only told to try again.
            w.r.app.oauth.store.db.run("UPDATE oidc SET consumed_at = consumed_at - 31 WHERE model = 'RefreshToken' AND consumed_at IS NOT NULL");
            return res.status;
          };
          assert.deepEqual([await refresh(), await refresh(), await refresh()], [200, 200, 400]);
        } else {
          const res = await fetch(`${w.r.origin}/oauth/revoke`, { method: "POST", body: new URLSearchParams({ token: a.signedIn.refresh, token_type_hint: "refresh_token", client_id: a.signedIn.clientId }) });
          assert.equal(res.status, 200);
        }
        assert.equal(await w.inLog(words), false, how);
        // On again: from what the online memory holds.
        const again = await w.join(`${how.replace(" ", "-")}2`);
        await again.round();
        assert.ok(again.m.store.list({ archived: false }).some((id) => again.says(id) === words));
        const row = (await w.r.app.oauth.connections.computers(w.r.app.accounts.personByIdentity("email", ANN)!)).find((c) => c.active);
        const html = await (await again.signedIn.browser.go("/account")).text();
        await again.signedIn.browser.form("/account/disconnect", { csrf: csrfOf(html), id: row!.id });
      }
    }));
});

describe("with no computer connected", () => {
  test("what is done online goes into the log without its words, and the next computer gets all of it", () =>
    world(async (w) => {
      const a = await w.join("desk");
      const ai = await connect(w.r, { browser: a.signedIn.browser });
      const remember = async (text: string): Promise<void> => {
        const { session } = (await tool(`${w.r.origin}/mcp`, "wake", {}, bearer(ai.access))) as { session: string };
        await tool(`${w.r.origin}/mcp`, "remember", { session, text }, bearer(ai.access));
      };
      await remember("The buoy by the slip is green.");
      assert.ok(await w.inLog("buoy by the slip"), "somebody is there to read it");
      await a.round();
      const [row] = await w.r.app.oauth.connections.computers(w.r.app.accounts.personByIdentity("email", ANN)!);
      await a.signedIn.browser.form("/account/disconnect", { csrf: csrfOf(await (await a.signedIn.browser.go("/account")).text()), id: row!.id });
      const before = (await w.entries()).length;
      await remember("The anchor chain is new.");
      const entries = await w.entries();
      assert.ok(entries.length > before, "its place is kept");
      assert.equal(JSON.stringify(entries).includes("anchor chain"), false);
      const late = await w.join("cabin");
      await late.round();
      const has = late.m.store.list({ archived: false }).map((id) => late.says(id));
      for (const words of ["The buoy by the slip is green.", "The anchor chain is new."]) assert.equal(has.filter((x) => x === words).length, 1, words);
    }));
});

describe("and nobody misses anything", () => {
  test("a turn's end that fails is tried again soon without anyone coming, and what can't be applied doesn't keep old words here", () =>
    world(async (w) => {
      const a = await w.join("desk");
      await w.join("lost");
      await told(a, "The ferry bell was cast in the old foundry.");
      await a.round();
      const id = w.r.app.accounts.liveStoreIds()[0]!;
      const fault = (sql: string): Promise<void> => w.online((s) => void s.syncStep((t) => t.db.run(sql)));
      // Emptying them fails, at the timer's own turn.
      await fault("CREATE TRIGGER broken BEFORE UPDATE OF action ON sync_log BEGIN SELECT RAISE(ABORT, 'no'); END");
      await w.later(30 * DAY);
      const due = w.r.app.accounts.removalDueAt(id);
      assert.ok(due !== null && due > Date.now() && due <= Date.now() + 10 * 60_000, String(due));
      await fault("DROP TRIGGER broken");
      // Something new can't be applied here, at every turn. The old words go all the same.
      await fault("CREATE TRIGGER broken BEFORE INSERT ON sync_applied BEGIN SELECT RAISE(ABORT, 'no'); END");
      await a.append(save("mem_new", "The new bell is brass."));
      await w.later(DAY);
      assert.equal(await w.inLog("old foundry"), false);
      assert.ok(await w.inLog("bell is brass"), "nobody has read this one");
      assert.ok(w.r.app.accounts.removalDueAt(id) !== null);
    }));

  test("a start gives every store that has a log a turn, whatever was due before: a time with the switch off loses nothing", async () => {
    const { root, remove } = tempRoot("sync-b-start");
    try {
      const first = await rig(root, { sync: true });
      await computer(first, "cmp_ann", { email: ANN });
      await firstCall(first, await connect(first, { email: "ben@example.com" }));
      const [ann, ben] = [ANN, "ben@example.com"].map((e) => first.app.accounts.person(first.app.accounts.personByIdentity("email", e)!)!.storeId!) as [string, string];
      for (const id of [ann, ben]) first.app.accounts.setRemovalDue(id, null);
      await first.close();
      for (const sync of [false, true]) {
        const next = await rig(root, { sync });
        await next.app.start();
        assert.deepEqual([ann, ben].map((id) => next.app.accounts.removalDueAt(id) !== null), [sync, false]);
        await next.close();
      }
    } finally {
      remove();
    }
  });

  test("a computer taken off, or signed out, while the switch is off is waited for no more once it is on again", async () => {
    const { root, remove } = tempRoot("sync-b-off");
    try {
      const first = await rig(root, { sync: true });
      const a = await computer(first, "cmp_a", { email: ANN });
      const b = await computer(first, "cmp_b", { browser: a.signedIn.browser });
      const c = await computer(first, "cmp_c", { browser: a.signedIn.browser });
      await first.close();
      const off = await rig(root, { sync: false, publicOrigin: first.origin });
      const person = off.app.accounts.personByIdentity("email", ANN)!;
      try {
        const rows = await off.app.oauth.connections.computers(person);
        assert.equal(rows.length, 3);
        assert.equal((await fetch(`${off.origin}/oauth/revoke`, { method: "POST", body: new URLSearchParams({ token: b.signedIn.refresh, token_type_hint: "refresh_token", client_id: b.signedIn.clientId }) })).status, 200);
        const browser = new Browser(off.origin);
        await signInByLink(off, browser, ANN, "", "/account");
        const html = await (await browser.go("/account")).text();
        const ofA = a.signedIn.clientId;
        const grant = off.app.oauth.store.grantsOf(person).find((g) => g.clientId === ofA)!.id;
        assert.equal((await browser.form("/account/disconnect", { csrf: csrfOf(html), id: grant })).status, 303);
      } finally {
        await off.close();
      }
      const on = await rig(root, { sync: true, publicOrigin: first.origin });
      try {
        const left = (await on.app.tenants.withTenant(on.app.accounts.person(person)!.storeId!, {}, async (_t, s) => s.counterpart.store.syncRead((t) => t.db.all<{ id: string; left_at: number | null }>("SELECT id, left_at FROM sync_computers ORDER BY id"))))!;
        assert.deepEqual(left.map((x) => [x.id, x.left_at !== null]), [["cmp_a", true], ["cmp_b", true], ["cmp_c", false]]);
        assert.equal((await call(on.origin, c.token, "identity")).status, 200);
      } finally {
        await on.close();
      }
    } finally {
      remove();
    }
  });

  test("a computer back after the limit gets what it missed, and what it did meanwhile survives and reaches the others", () =>
    world(async (w) => {
      const [a, b] = [await w.join("desk"), await w.join("cabin")];
      // Behind the account's time, so that the later of two words can be an hour later and still not ahead of it: one that is counts as no later than it came.
      a.m.now -= 2 * HOUR;
      b.m.now -= 2 * HOUR;
      const [bell, boat, gone, due] = [await told(a, "The ferry bell was cast in spring."), await told(a, "The boat by the slip is painted green."), await told(a, "The mooring code is on the blue card."), String((await a.m.remember({ text: "Oil the winch on the slip before the season opens.", remind: "2031-05-05" }))["id"])];
      await a.round();
      await b.round();
      // b goes away, and does things there.
      const alone = await told(b, "The cabin stove draws badly in an east wind.");
      reword(b, boat, "The boat by the slip is painted green with a white rail.");
      // Meanwhile, at home.
      reword(a, bell, "The ferry bell was cast in autumn.");
      // Both changed the same one, a last.
      a.m.now = b.m.now + HOUR;
      reword(a, boat, "The boat by the slip was sold in June.");
      const meta = JSON.parse(a.m.store.row(due)!.meta) as Record<string, unknown>;
      a.m.did(() => a.m.store.revise(due, { eventDate: null, meta, reason: "reminder-spent" }), () => [{ kind: "remind.done", payload: { id: due, meta } }]);
      const fresh = await told(a, "A heron nests by the slip.");
      const at = Date.now() - 2 * DAY;
      await a.append(hold(gone, at), action("erase", { id: gone, heldAt: at }));
      await a.round();
      await w.r.app.finishDueHolds();
      await w.later(40 * DAY);
      assert.equal(await w.inLog("heron nests"), false);
      assert.equal(await w.inLog("cast in"), false);

      await b.round();
      await a.round();
      await b.round();
      for (const c of [a, b]) {
        assert.equal(c.says(bell), "The ferry bell was cast in autumn.");
        assert.equal(c.says(boat), "The boat by the slip was sold in June.");
        assert.ok(c.m.store.versions(boat).some((v) => v.body.includes("white rail")), "and the other's words are kept with it");
        assert.equal(c.says(fresh), "A heron nests by the slip.");
        assert.equal(c.says(alone), "The cabin stove draws badly in an east wind.");
        assert.equal(c.says(gone), null);
        assert.notEqual(c.says(due), null);
        assert.equal(c.m.store.row(due)!.event_date, null, "done there is done here");
      }
      assert.equal(a.m.store.list({ archived: false }).length, b.m.store.list({ archived: false }).length, "and nothing twice");
      assert.equal(await w.inLog("mooring code"), false);
    }));

  test("a new computer gets the whole memory as it is now, is barred from what was erased, and the others nothing twice", () =>
    world(async (w) => {
      const a = await w.join("desk");
      const [bell, gone] = [await told(a, "The ferry bell was cast in spring."), await told(a, "The mooring code is on the blue card.")];
      await a.round();
      const at = Date.now() - 2 * DAY;
      await a.append(hold(gone, at), action("erase", { id: gone, heldAt: at }));
      await w.r.app.finishDueHolds();
      await caughtUp(a);
      await w.later(DAY);
      assert.equal(await w.inLog("ferry bell"), false);
      const c = await w.join("new");
      await c.round();
      assert.equal(c.says(bell), "The ferry bell was cast in spring.");
      assert.equal(c.says(gone), null);
      assert.ok(c.m.store.isErased(gone));
      const n = (await w.entries()).length;
      const had = a.m.store.list({ archived: false }).length;
      await a.round();
      await c.round();
      assert.equal(a.m.store.list({ archived: false }).length, had);
      // Another new one soon after finds the same rows: they are not sent once more.
      await (await w.join("newer")).round();
      assert.equal((await w.entries()).length, n);
    }));

  for (const since of ["left as it was", "reworded since"])
    test(`a memory that once quoted an erased one still reaches a computer that joins late, without the quote: ${since}`, () =>
      world(async (w) => {
        // An account with no computer yet: what it holds goes in as rows, each under its row's own id.
        const first = await connect(w.r, { email: ANN });
        await firstCall(w.r, first);
        const [gone, quoting] = await w.online((s) => {
          const g = s.put({ type: "memory", kind: "fact", body: "The mooring code is on the blue card behind the winch." });
          const q = s.put({ type: "memory", kind: "fact", body: "Ann said: the mooring code is on the blue card behind the winch. She painted the boat." });
          s.revise(q, { body: "Ann painted the boat by the slip.", reason: "said better" });
          return [g, q];
        });
        const a = await w.join("desk");
        await caughtUp(a);
        assert.equal(a.says(quoting!), "Ann painted the boat by the slip.");
        assert.ok(await w.inLog("blue card"));
        const at = Date.now() - 2 * DAY;
        await a.append(hold(gone!, at), action("erase", { id: gone!, heldAt: at }));
        await w.r.app.finishDueHolds();
        await caughtUp(a);
        assert.equal(await w.inLog("blue card"), false);
        const now = since === "reworded since" ? "Ann painted the boat by the slip green." : "Ann painted the boat by the slip.";
        if (since === "reworded since") reword(a, quoting!, now);
        await caughtUp(a);
        await w.later(DAY);
        assert.equal(await w.inLog("painted"), false);

        const late = await w.join("cabin");
        await caughtUp(late, a);
        assert.equal(late.says(quoting!), now);
        assert.equal(late.says(gone!), null);
        assert.equal(await w.inLog("blue card"), false, "nor does the quote come back");
        for (const c of [a, late]) assert.equal(c.m.store.list({ archived: false }).filter((id) => c.says(id) === now).length, 1, "and nobody has it twice");
        // And once more, for the next one.
        await w.later(DAY);
        const later = await w.join("attic");
        await caughtUp(later);
        assert.equal(later.says(quoting!), now);
      }));

  test("an entry sent again after its words ran out is taken again, unless its memory was erased since, or its own words taken out", () =>
    world(async (w) => {
      const [a, b] = [await w.join("desk"), await w.join("cabin")];
      // Its answers never came, so it sends these once more.
      const sent = ["mem_bell", "mem_code", "mem_quote"].map((id) => save(id, `The ferry keeps ${id} in the locker.`));
      await a.append(...sent);
      await b.round();
      await w.later(40 * DAY);
      assert.equal(await w.inLog("in the locker"), false);
      const at = Date.now() - 2 * DAY;
      await b.append(hold("mem_code", at), action("erase", { id: "mem_code", heldAt: at }));
      await b.ask("blank", { memories: [], entries: [sent[2]!.id] });
      const again = (await a.append(...sent)).body as { receipts: { state: string; reason?: string }[] };
      assert.deepEqual(again.receipts.map((x) => x.reason ?? x.state), ["accepted", "erased", "already"]);
      assert.deepEqual(["mem_bell", "mem_code", "mem_quote"].map((id) => JSON.stringify(sent).includes(id)), [true, true, true]);
      assert.ok(await w.inLog("keeps mem_bell"));
      assert.equal(await w.inLog("keeps mem_code"), false);
      assert.equal(await w.inLog("keeps mem_quote"), false);
      assert.equal((await w.entries()).filter((e) => e.id === sent[0]!.id).length, 1, "moved to the end, not there twice");
      await w.later(0);
      assert.ok(!storeBytes(w.r).includes("keeps mem_code"), "nor in the file");
    }));

  test("a change that waits for a memory whose own entry ran out of words lands once the rows come, and none of it is lost", () =>
    world(async (w) => {
      const [a, b] = [await w.join("desk"), await w.join("cabin")];
      const id = await told(a, "The slip is for small boats.");
      await a.round();
      await w.later(40 * DAY);
      assert.equal(await w.inLog("small boats"), false);
      reword(a, id, "The slip is for small boats and the ferry's tender.");
      await a.round();
      assert.ok(await w.inLog("ferry's tender"), "the change is in the log with its words, after an empty save");
      await caughtUp(b, a);
      for (const c of [a, b]) {
        assert.equal(c.says(id), "The slip is for small boats and the ferry's tender.");
        assert.deepEqual(c.m.store.versions(id).map((v) => v.body), ["The slip is for small boats."]);
        assert.equal(c.m.store.syncRead((t) => t.waiting().length), 0);
      }
    }));

  test("an erase takes the fingerprint of the words too, out of a replacement that had read them; one sent after it stays on its computer, and the next go", () =>
    world(async (w) => {
      const [a, b] = [await w.join("desk"), await w.join("cabin")];
      const body = "The mooring code is on the blue card.";
      const [code, other, late] = [await told(a, body), await told(a, "The mooring has a keypad now, by the gate."), await told(a, "The keypad is by the second gate, not the first.")];
      await caughtUp(a, b);
      a.m.did(() => void a.m.store.supersedeInto(code, other, "changed"));
      await a.round();
      const print = hashText(body);
      assert.ok(await w.inLog(print), "it was there");
      // Offline, the cabin replaces it with something else, and says one more thing.
      b.m.did(() => void b.m.store.supersedeInto(code, late, "changed"));
      const next = await told(b, "The cabin stove draws badly in an east wind.");
      const at = Date.now() - 2 * DAY;
      await a.append(hold(code, at), action("erase", { id: code, heldAt: at }));
      await w.later(0);
      await w.later(0);
      assert.equal(await w.inLog(print), false);
      assert.ok(!storeBytes(w.r).includes(print), "nor in the file");
      await b.round();
      assert.equal(await w.inLog(print), false);
      assert.equal(await w.online((s) => s.readProse(next).body), "The cabin stove draws badly in an east wind.");
      // The cabin read the erase first, so its own went empty. One that is already on its way is refused, with the reason.
      assert.ok(!JSON.stringify(b.m.store.syncRead((t) => [t.db.all("SELECT action FROM sync_queue"), t.db.all("SELECT action FROM sync_aside")])).includes(print));
      const sent = (await b.append(action("supersede", { old: code, by: late, saw: print, reason: "changed" }), save("mem_after", "The gull is back."))).body as { receipts: { state: string; reason?: string }[] };
      assert.deepEqual(sent.receipts.map((x) => x.reason ?? x.state), ["erased", "accepted"]);
    }));

  test("a search from the beginning is not a computer that missed something, and doesn't count as having read", () =>
    world(async (w) => {
      const a = await w.join("desk");
      await told(a, "The ferry bell was cast in spring.");
      await caughtUp(a);
      await w.later(DAY);
      const place = (): Promise<unknown> => w.online((s) => s.syncRead((t) => t.db.get("SELECT cursor FROM sync_computers"))!.cursor);
      const [n, at] = [(await w.entries()).length, await place()];
      assert.equal((await a.ask("read", { after: 0, looking: true })).status, 200);
      assert.equal((await w.entries()).length, n);
      assert.equal(await w.inLog("ferry bell"), false);
      assert.equal(await place(), at);
      assert.equal((await a.ask("read", { after: 0, looking: "yes" })).status, 400);
    }));

  test("an undo the account took still brings the memory back on a computer that had erased it, before the limit and after it", () =>
    world(async (w) => {
      for (const away of [17 * DAY, 40 * DAY]) {
        const [a, b] = [await w.join(`desk${String(away)}`), await w.join(`cabin${String(away)}`)];
        const words = `The ferry bell was cast in spring (${String(away)}).`;
        const id = await told(a, words);
        await a.round();
        await b.round();
        // b hears of the delete and is away from then on: it keeps the memory hidden, and after two weeks erases it alone. a took it back in time.
        const at = Date.now();
        await a.append(hold(id, at));
        await b.round();
        await a.append(release(id, at));
        await a.round();
        b.m.now = at + 2 * DAY;
        sweepHeldRemovals(b.m.store, { now: b.m.now });
        assert.ok(b.m.store.isHeld(id), "still there, hidden");
        b.m.now = at + 16 * DAY;
        sweepHeldRemovals(b.m.store, { now: b.m.now });
        assert.ok(b.m.store.isErased(id), "gone there");
        await w.later(away);
        for (let i = 0; i < 3; i += 1) for (const c of [b, a]) await c.round();
        assert.equal(a.says(id), words);
        assert.equal(await w.online((s) => s.readProse(id).body), words);
      }
    }));

  test("what the online memory can't add yet is said on the account page with its date, kept, and sent again to a computer that comes late", () =>
    world(async (w) => {
      const a = await w.join("desk");
      // What it changes never came; and a kind of a newer version.
      const early = action("mark.tags", { id: "mem_later", added: [{ tag: "boats", via: "said" }], removed: [] }, { needs: ["mem_later"] });
      const newer = { ...save("mem_odd", "told by a newer version"), kind: "some.later.kind" };
      await a.append(early, newer);
      await a.round();
      const html = await (await a.signedIn.browser.go("/account")).text();
      assert.match(html, /2 changes from your computers are waiting to be added to this memory, the oldest since /);
      assert.ok(html.includes(escapeHtml(SYNC_WAITING_WORDS(2, "")).slice(0, 60)));
      // Still said, and still kept, with no computer left.
      const [row] = await w.r.app.oauth.connections.computers(w.r.app.accounts.personByIdentity("email", ANN)!);
      await a.signedIn.browser.form("/account/disconnect", { csrf: csrfOf(html), id: row!.id });
      assert.match(await (await a.signedIn.browser.go("/account")).text(), /2 changes from your computers are waiting/);
      assert.equal(await w.inLog("newer version"), false);
      const c = await w.join("new");
      await c.round();
      assert.ok(c.m.store.syncRead((t) => [...t.aside(), ...t.waiting()])!.some((x) => x.action_id === newer.id && x.action.includes("newer version")));
      // The one it waited for, at last: it lands everywhere.
      await c.append(save("mem_later", "The slip is for small boats."));
      await c.round();
      assert.equal(c.says("mem_later"), "The slip is for small boats.");
    }));
});

describe("who spoke last", () => {
  const KEY = "schemas.tags.notSame.boat|ship";
  const heard = (s: Store): unknown => [s.getMeta(KEY) ?? null, s.tagMerges().find((m) => m.alias === "skiff")?.tag ?? null];
  const say = (s: Store, value: string, tag: string): void => {
    s.withAction(() => s.updateMeta(KEY, () => value));
    s.withAction(() => s.recordTagMerge("skiff", tag, "owner"));
  };

  for (const [which, unread] of [["had read the other", false], ["hadn't read the other yet, after a turn that failed", true]] as const)
    test(`a setting and a merged tag said online after a computer's own stand everywhere: the online memory ${which}`, () =>
      world(async (w) => {
        const [a, b] = [await w.join("desk"), await w.join("cabin")];
        await a.m.remember({ text: "The skiff by the slip leaks a little.", tags: ["skiff", "boats", "ships"] });
        await caughtUp(a, b);
        const fault = "CREATE TRIGGER broken BEFORE INSERT ON sync_applied BEGIN SELECT RAISE(ABORT, 'no'); END";
        if (unread) await w.online((s) => void s.syncStep((t) => t.db.run(fault)));
        say(a.m.store, "said on the desk", "boats");
        await a.round();
        await w.online((s) => {
          assert.equal(s.getMeta(KEY) ?? null, unread ? null : "said on the desk");
          if (unread) s.syncStep((t) => t.db.run("DROP TRIGGER broken"));
          say(s, "said online", "ships");
        });
        await caughtUp(a, b);
        const last = (await w.entries()).filter((e) => e.kind === "setting" || e.kind === "tag.merge").map((e) => (e.payload as { value?: string; tag?: string }).value ?? (e.payload as { tag?: string }).tag);
        assert.deepEqual(last, ["said on the desk", "boats", "said online", "ships"]);
        for (const c of [a, b]) assert.deepEqual(heard(c.m.store), ["said online", "ships"]);
        assert.deepEqual(await w.online(heard), ["said online", "ships"]);
      }));

  test("a tag put on online stays on everywhere, though it was taken off on a computer before, unread here after a turn that failed", () =>
    world(async (w) => {
      const [a, b] = [await w.join("desk"), await w.join("cabin")];
      const id = await told(a, "The skiff by the slip leaks a little.");
      await caughtUp(a, b);
      const tag = (s: Store, on: boolean): void =>
        void s.withAction(
          () => (on ? s.tagMemory(id, ["zinnia"], "authored") : s.untagMemory(id, ["zinnia"])),
          () => [{ kind: "mark.tags", payload: { id, added: on ? [{ tag: "zinnia", via: "authored" }] : [], removed: on ? [] : ["zinnia"] } }],
        );
      await w.online((s) => s.syncStep((t) => t.db.run("CREATE TRIGGER broken BEFORE INSERT ON sync_applied BEGIN SELECT RAISE(ABORT, 'no'); END")));
      tag(a.m.store, true);
      tag(a.m.store, false);
      await a.round();
      await w.online((s) => {
        s.syncStep((t) => t.db.run("DROP TRIGGER broken"));
        tag(s, true);
      });
      await caughtUp(a, b);
      const has = (s: Store): string[] => s.tagsOf(id).map((x) => x.tag);
      assert.deepEqual([has(a.m.store), has(b.m.store), await w.online(has)], [["zinnia"], ["zinnia"], ["zinnia"]]);
    }));

  test("cut off between noting it and marking it sent, neither is there nor the entry, and the next turn does all of it once", () =>
    world(async (w) => {
      const a = await w.join("desk");
      await a.m.remember({ text: "The skiff by the slip leaks a little.", tags: ["skiff", "boats", "ships"] });
      await caughtUp(a);
      const before = (await w.entries()).length;
      await w.online((s) => {
        s.syncStep((t) => t.db.run("CREATE TRIGGER broken BEFORE UPDATE ON sync_queue WHEN NEW.state = 'sent' BEGIN SELECT RAISE(ABORT, 'no'); END"));
        say(s, "said online", "ships");
      });
      const traces = (s: Store): unknown => s.syncRead((t) => [t.db.all("SELECT key FROM sync_state WHERE key LIKE 'last.%' AND value NOT LIKE '%\"seq\":null%'").length, t.unsent().length]);
      await w.later(0);
      assert.deepEqual([await w.online(traces), (await w.entries()).length], [[0, 2], before]);
      await w.online((s) => s.syncStep((t) => t.db.run("DROP TRIGGER broken")));
      await caughtUp(a);
      assert.deepEqual([await w.online(traces), (await w.entries()).length], [[2, 0], before + 2]);
      assert.deepEqual([await w.online(heard), heard(a.m.store)], [["said online", "ships"], ["said online", "ships"]]);
    }));

  test("what a computer said earlier, and sent after the online memory's own, stands everywhere: the account's order decides", () =>
    world(async (w) => {
      const [a, b] = [await w.join("desk"), await w.join("cabin")];
      await a.m.remember({ text: "The skiff by the slip leaks a little.", tags: ["skiff", "boats", "ships"] });
      await caughtUp(a, b);
      say(a.m.store, "said on the desk", "boats");
      await w.online((s) => say(s, "said online", "ships"));
      await b.round();
      assert.deepEqual(heard(b.m.store), ["said online", "ships"]);
      await caughtUp(a, b);
      for (const c of [a, b]) assert.deepEqual(heard(c.m.store), ["said on the desk", "boats"]);
      assert.deepEqual(await w.online(heard), ["said on the desk", "boats"]);
    }));
});

describe("the person clears what waits", () => {
  test("asked twice and told what it does; only what was on the page goes, out of the log and the file too, and it is not taken again", () =>
    world(async (w) => {
      const a = await w.join("desk");
      const odd = (id: string, words: string): AnyAction => ({ ...save(id, words), kind: "some.later.kind" }) as unknown as AnyAction;
      const [one, two] = [odd("mem_one", "The first lantern is blue."), odd("mem_two", "The second lantern is red.")];
      const undo = action("supersede.undo", { old: "mem_never", by: "mem_nor", reason: "asked" }, { needs: ["mem_never"] });
      // A newer version's delete, for all this one can tell.
      const maybe = { ...action("erase", { id: "mem_never", heldAt: 5 }), kind: "some.later.delete" } as unknown as AnyAction;
      await a.append(one, two, undo, maybe);
      const browser = a.signedIn.browser;
      const account = await (await browser.go("/account")).text();
      assert.match(account, /4 changes from your computers are waiting/);
      assert.ok(account.includes(`<a href="/account/waiting">Clear 2 of them</a>`));
      const asked = await (await browser.go("/account/waiting")).text();
      assert.match(asked, /2 changes from your computers have been waiting to be added to this memory, the oldest since /);
      for (const words of [SYNC_CLEAR_WORDS.connected, SYNC_CLEAR_WORDS.how, SYNC_CLEAR_WORDS.kept, SYNC_CLEAR_WORDS.button(2)]) assert.ok(asked.includes(escapeHtml(words)), words);
      assert.ok(!asked.includes("lantern"));
      const fields = formFields(asked, "/account/waiting")!;
      // Arrives while the person reads.
      await a.append(odd("mem_three", "The third lantern is green."));
      const waits = (): Promise<string[]> => w.online((s) => s.syncRead((t) => t.db.all<{ action_id: string }>("SELECT action_id FROM sync_aside ORDER BY seq").map((x) => x.action_id))!);
      assert.equal((await waits()).length, 5);

      // Nobody else's: another person with this very page, and a form from elsewhere.
      const ben = await computer(w.r, "cmp_ben", { email: "ben@example.com" });
      const his = await (await ben.signedIn.browser.go("/account")).text();
      assert.match(await (await ben.signedIn.browser.form("/account/waiting", { ...fields, csrf: csrfOf(his) })).text(), /nothing was cleared/);
      assert.equal((await ben.signedIn.browser.form("/account/waiting", fields)).status, 403);
      assert.equal((await browser.form("/account/waiting", { ...fields, csrf: "no" })).status, 403);
      for (const shown of ["", "x", "log.5", `${fields["shown"]!.split(".")[0]!}.`, fields["shown"]!.replace(/^./, "z")]) assert.match(await (await browser.form("/account/waiting", { ...fields, shown })).text(), /nothing was cleared/, shown);
      assert.equal((await waits()).length, 5);

      assert.match(await (await browser.form("/account/waiting", fields)).text(), /2 changes were cleared/);
      const left = await waits();
      assert.equal(left.length, 3);
      assert.ok(left.includes(undo.id) && left.includes(maybe.id) && !left.includes(one.id) && !left.includes(two.id));
      assert.equal(await w.inLog("first lantern"), false);
      assert.ok(await w.inLog("third lantern"));
      const person = w.r.app.accounts.personByIdentity("email", ANN)!;
      const file = join(tenantDir(w.r.app.tenants.root, w.r.app.accounts.person(person)!.storeId!), "store", DATABASE_FILE);
      await w.later(0);
      for (const f of [file, `${file}-wal`].filter((x) => existsSync(x))) assert.ok(!readFileSync(f).includes("first lantern"));

      // Sent again, now or after the log let its words go, and for a new computer: it is gone for good.
      await a.append(one);
      await w.later(40 * DAY);
      await a.append(one);
      const c = await w.join("new");
      await c.round();
      assert.equal(await w.inLog("first lantern"), false);
      assert.equal((await waits()).includes(one.id), false);
      assert.match(await (await browser.form("/account/waiting", fields)).text(), /nothing was cleared/, "the same page twice");
      // Nor does a log that begins again forget it.
      const { log } = (await a.ask("reset")).body as { log: string };
      const [receipt] = ((await a.ask("append", { log, batch: [one] })).body as { receipts: { state: string }[] }).receipts;
      assert.equal(receipt!.state, "accepted", "so the computer stops sending it");
      assert.equal(await w.inLog("first lantern"), false);
      assert.equal((await waits()).includes(one.id), false);
    }));

  test("with no computer left it says nothing of one, and there is no page with nothing to clear", () =>
    world(async (w) => {
      const a = await w.join("desk");
      const browser = a.signedIn.browser;
      assert.equal((await browser.go("/account/waiting")).headers.get("location"), "/account");
      await a.append(action("mark.tags", { id: "mem_later", added: [{ tag: "boats", via: "said" }], removed: [] }, { needs: ["mem_later"] }));
      const [row] = await w.r.app.oauth.connections.computers(w.r.app.accounts.personByIdentity("email", ANN)!);
      await browser.form("/account/disconnect", { csrf: csrfOf(await (await browser.go("/account")).text()), id: row!.id });
      const asked = await (await browser.go("/account/waiting")).text();
      assert.ok(!asked.includes(escapeHtml(SYNC_CLEAR_WORDS.connected)) && !asked.includes(escapeHtml(SYNC_CLEAR_WORDS.kept)));
      assert.match(await (await browser.form("/account/waiting", formFields(asked, "/account/waiting")!)).text(), /One change was cleared/);
      assert.ok(!(await (await browser.go("/account")).text()).includes("waiting to be added"));
    }));
});

describe("switched off after use", () => {
  test("with backups reading along, what is cleared on the page leaves the file beside the store too, with nobody using the account", async () => {
    const { root, remove } = tempRoot("sync-b-timer");
    let ahead = 0;
    const clock = (): number => Date.now() + ahead;
    const r = await rig(root, { sync: true, now: clock, storeClock: clock });
    try {
      const c = await computer(r, "cmp_desk", { email: ANN });
      // Kept beside the log until its person clears it: its words are in no memory.
      await c.append({ ...save("mem_odd", `The first lantern. ${"Blue and lit. ".repeat(3_000)}`), kind: "some.later.kind" } as unknown as AnyAction);
      const file = join(tenantDir(r.app.tenants.root, r.app.accounts.liveStoreIds()[0]!), "store", DATABASE_FILE);
      const wal = (): Buffer => readFileSync(`${file}-wal`);
      const reader = openDb(file);
      reader.exec("CREATE TABLE not_ours (x)");
      const readOn = (): void => {
        reader.exec("BEGIN");
        reader.get("SELECT COUNT(*) FROM sqlite_master");
      };
      readOn();
      const browser = c.signedIn.browser;
      assert.match(await (await browser.form("/account/waiting", formFields(await (await browser.go("/account/waiting")).text(), "/account/waiting")!)).text(), /One change was cleared/);
      assert.ok(wal().includes("first lantern"));
      let folded: Buffer = Buffer.alloc(0);
      let ticks = 0;
      // Apple's SQLite cuts the file by itself, so the words may be gone one look before the server has noted it.
      const owed = (): boolean => r.app.accounts.sideFile(r.app.accounts.liveStoreIds()[0]!) !== null;
      for (; ticks < 8 && (owed() || wal().includes("first lantern")); ticks += 1) {
        // Litestream folds a minute after something was written, and then writes a row of its own. A turn that
        // committed every time would keep the file beginning again for good.
        if (!wal().equals(folded)) {
          reader.exec("COMMIT");
          reader.get("PRAGMA wal_checkpoint(PASSIVE)");
          reader.exec("INSERT INTO not_ours VALUES (1)");
          readOn();
          folded = wal();
        }
        ahead += HOUR / 120;
        await r.app.clearSideFiles();
      }
      assert.ok(!Buffer.concat([readFileSync(file), wal()]).includes("first lantern"));
      assert.ok(ticks <= 4, `${String(ticks)} looks`);
      assert.equal(r.app.accounts.sideFile(r.app.accounts.liveStoreIds()[0]!), null);
      reader.exec("COMMIT");
      reader.close();
    } finally {
      await r.close();
      remove();
    }
  });

  test("an erase of a memory that never came here is called complete once both files are new, the word index's too; the operator's command says so until then", async () => {
    const { root, remove } = tempRoot("sync-b-both");
    let ahead = 0;
    const r = await rig(root, { sync: true, now: () => Date.now() + ahead, storeClock: () => Date.now() + ahead });
    try {
      const c = await computer(r, "cmp_desk", { email: ANN });
      await c.append(save("mem_bell", "The ferry bell was cast in spring."));
      const id = r.app.accounts.liveStoreIds()[0]!;
      const stages = (): Promise<string[]> => r.app.tenants.withTenant(id, { ours: true }, (t, server) => t.serial(async () => server.counterpart.store.removalRecord("mem_never").map((x) => x.stage)));
      const at = Date.now() - 2 * DAY;
      await c.append(hold("mem_never", at), action("erase", { id: "mem_never", heldAt: at }));
      await r.app.finishDueHolds();
      assert.notEqual(r.app.accounts.rewrite(id), null, "the pass has it");
      assert.deepEqual([(await stages()).includes("dark"), (await stages()).includes("complete")], [true, false]);
      const out = await syncEmptyCommand(join(root, "data"), { now: () => Date.now() + ahead, aLook: () => Promise.resolve() });
      assert.equal(out.ok, false);
      assert.match(out.text, /^something was erased there just before/m);

      assert.equal(await r.app.rewriteFiles(), 1, "the store's own");
      // Its person's computer asks again: that ends nothing.
      await c.ask("read", { after: 0 });
      assert.equal((await stages()).includes("complete"), false, "the index isn't new yet");
      for (let i = 0; i < 6 && r.app.accounts.rewrite(id) !== null; i += 1) {
        ahead += 61_000;
        await r.app.rewriteFiles();
      }
      assert.equal(r.app.accounts.rewrite(id), null);
      assert.equal((await stages()).at(-1), "complete");
      assert.equal((await syncEmptyCommand(join(root, "data"), { now: () => Date.now() + ahead, aLook: () => Promise.resolve() })).ok, true);
    } finally {
      await r.close();
      remove();
    }
  });

  test("the operator's command waits for the write-ahead file too, when backups read along", async () => {
    const { root, remove } = tempRoot("sync-b-beside");
    const r = await rig(root, { sync: true });
    try {
      const c = await computer(r, "cmp_desk", { email: ANN });
      await c.append(save("mem_bell", `The ferry bell. ${"Cast in spring. ".repeat(3_000)}`));
      await c.ask("read", { after: 0 });
      const file = join(tenantDir(r.app.tenants.root, r.app.accounts.liveStoreIds()[0]!), "store", DATABASE_FILE);
      await r.close();
      const reader = openDb(file);
      reader.exec("BEGIN");
      reader.get("SELECT COUNT(*) FROM sqlite_master");
      let [at, looks] = [Date.now(), 0];
      const aLook = (): Promise<void> => {
        at += HOUR / 120;
        looks += 1;
        if (looks === 2) {
          reader.exec("COMMIT");
          reader.get("PRAGMA wal_checkpoint(PASSIVE)");
          reader.exec("CREATE TABLE not_ours (x)");
          reader.exec("BEGIN");
          reader.get("SELECT COUNT(*) FROM not_ours");
        }
        return Promise.resolve();
      };
      const out = await syncEmptyCommand(join(root, "data"), { now: () => at, aLook });
      assert.deepEqual([out.text, out.ok, looks], ["emptied the words of 1 sync log; the memories are as they were", true, 3]);
      reader.exec("COMMIT");
      reader.close();
    } finally {
      await r.close().catch(() => undefined);
      remove();
    }
  });

  test("the operator's one command, in its own process beside the running server, empties every log; an erase still does while it's off; and on again, nothing is lost", async () => {
    const { root, remove } = tempRoot("sync-b-off");
    const data = join(root, "data");
    const fact = (r: Rig, fn: (s: Store, server: McpServer) => void | Promise<void>): Promise<void> =>
      r.app.tenants.withTenant(r.app.accounts.person(r.app.accounts.personByIdentity("email", ANN)!)!.storeId!, {}, (target, server) => target.serial(async () => fn(server.counterpart.store, server)));
    const log = (s: Store): string => JSON.stringify(s.syncRead((t) => t.db.all("SELECT action FROM sync_log")));
    const empty = (): { status: number | null; stdout: string; stderr: string } =>
      spawnSync(process.execPath, [...scriptArgs(fileURLToPath(new URL("../src/main.ts", import.meta.url))), "sync-empty"], { env: { PATH: process.env["PATH"] ?? "", HOME: root, COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1", HOSTED_DATA_ROOT: data, PUBLIC_ORIGIN: "http://127.0.0.1", MAIL: "log", BACKUPS: "off" }, encoding: "utf8", timeout: 60_000 });
    let r = await rig(root, { sync: true });
    try {
      const c = await computer(r, "cmp_desk", { email: ANN });
      await c.append(save("mem_bell", "The ferry bell was cast in spring."), save("mem_code", `The mooring code is on the blue card. ${"Long enough to fill pages of its own. ".repeat(1200)} The mooring code again.`));
      await c.ask("read", { after: 0 });
      await r.close();

      // The bad day.
      let ahead = 0;
      r = await rig(root, { now: () => Date.now() + ahead, storeClock: () => Date.now() + ahead });
      assert.equal((await call(r.origin, c.token, "identity")).status, 404);
      await fact(r, (s) => {
        assert.ok(log(s).includes("mooring code"));
        assert.equal(holdForRemoval(s, "mem_code").ok, true);
      });
      ahead = DAY + HOUR;
      r.app.accounts.noteRemovalDue(r.app.accounts.liveStoreIds()[0]!, Date.now() - 1);
      await r.app.finishDueHolds();
      await fact(r, (s) => {
        assert.ok(s.isErased("mem_code"));
        assert.ok(!log(s).includes("mooring code"), "an erase, with sync off");
        assert.ok(log(s).includes("ferry bell"));
      });
      const before = everyFile(root);
      const out = empty();
      assert.equal(out.status, 0, out.stdout + out.stderr);
      assert.equal(out.stdout, "emptied the words of 1 sync log; the memories are as they were\n");
      assert.ok(!storeBytes(r).includes("mooring code"), "nor left behind in the file, where a long text leaves whole pages");
      await fact(r, (s) => {
        assert.ok(!log(s).includes("ferry bell"));
        assert.equal(s.readProse("mem_bell").body, "The ferry bell was cast in spring.");
      });
      assert.equal(empty().status, 0, "twice is fine");
      assert.deepEqual(everyFile(root).filter((f) => !before.includes(f) && !/-(wal|shm|journal)$|\/@t@\//.test(f)), [], "and it leaves no file of its own");
      await r.close();

      r = await rig(root, { sync: true });
      const late = await computer(r, "cmp_late", { email: ANN });
      const got = (await late.ask("read", { after: 0 })).text;
      assert.ok(got.includes("ferry bell"));
      assert.ok(!got.includes("mooring code"));
    } finally {
      await r.close();
      remove();
    }
  });

  test("what the online memory hasn't read yet is not thrown away: the command keeps it, says so and fails", async () => {
    const { root, remove } = tempRoot("sync-b-off");
    const r = await rig(root, { sync: true });
    try {
      const c = await computer(r, "cmp_desk", { email: ANN });
      const store = <T>(fn: (s: Store) => T): Promise<T> => r.app.tenants.withTenant(r.app.accounts.liveStoreIds()[0]!, {}, async (_t, server) => fn(server.counterpart.store));
      await store((s) => s.syncStep((t) => t.db.run("CREATE TRIGGER broken BEFORE INSERT ON sync_applied BEGIN SELECT RAISE(ABORT, 'no'); END")));
      await c.append(save("mem_bell", "The ferry bell was cast in spring."));
      const out = await syncEmptyCommand(join(root, "data"));
      assert.equal(out.ok, false);
      assert.match(out.text, /^kept whole, entries their online memory was sent and hasn't read yet/m);
      assert.ok(!out.text.includes("ferry"));
      assert.ok(storeBytes(r).includes("ferry bell"));
      await store((s) => s.syncStep((t) => t.db.run("DROP TRIGGER broken")));
      await c.ask("read", { after: 0 });
      assert.equal(await store((s) => s.readProse("mem_bell").body), "The ferry bell was cast in spring.");
      assert.equal((await syncEmptyCommand(join(root, "data"))).ok, true);
    } finally {
      await r.close();
      remove();
    }
  });
});
