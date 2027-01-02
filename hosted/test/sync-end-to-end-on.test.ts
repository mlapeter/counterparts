/**
 * `counterparts sync --on` cut short (SIGKILL: a closed laptop, no more power), in the browser, at the question and at
 * each request up to the first round, on a computer that never synced and on one that had been turned off: afterwards it
 * syncs or it doesn't, `sync` says which, nothing is sent from one that says "off", and a second try works.
 * `SYNC_E2E_ON=1` tries every request, a few stand for them on CI.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { syncState } from "../../src/adapters/sync/state.js";
import { HOUR, MINUTE, World, alike, level, save, settled, standing } from "./sync-end-to-end-kit.js";
import type { Place } from "./sync-end-to-end-kit.js";

const HERE = "The spare oars are behind the smokehouse.";
const THERE = "The bread knife went to Odile.";

const is = async (places: readonly Place[], id: string, what: string, text: string | null = null): Promise<void> => {
  for (const p of places) assert.deepEqual(await standing(p, id), { is: what, text }, p.name);
};

// 1 makes the client, 2 is the token, 3 asks whose account it is, 4 makes the computer known; from 5 on it is a round.
const ALL = [1, 2, 3, 4, 5, 6, 7].flatMap((nth) => [{ when: "before", nth }, { when: "after", nth }] as const);
const FEW = ALL.filter((x) => (x.nth === 3 && x.when === "before") || x.nth === 4);
const hows = [{ at: "asked" }, { at: "kept" }, ...(process.env["SYNC_E2E_ON"] === "1" ? ALL : FEW)] as const;

for (const was of ["never on", "off"] as const)
  for (const how of hows)
    test(`sync was ${was}, and --on is killed ${"at" in how ? (how.at === "asked" ? "at the question" : "as the sign-in is kept") : `${how.when} request ${String(how.nth)}`}`, async () => {
      const w = await World.open("on");
      try {
        const ann = w.person("ann@example.com");
        const [laptop, desk] = [await ann.computer("laptop"), await ann.computer("desk")];
        const everywhere = [laptop, desk, ann.online];
        const there = await save(desk, THERE);
        await desk.syncOn();
        if (was === "off") {
          await laptop.syncOn();
          await laptop.syncOff();
          await w.pass(HOUR);
        }
        const here = await save(laptop, HERE);
        const sent = w.sent.length;
        await laptop.syncOnKilled(how);

        const on = await laptop.look((s) => syncState(s).on);
        // The step that turns it on comes after the fourth answer.
        if (!("at" in how)) assert.equal(on, how.nth > 4);
        if ("at" in how && how.at === "asked") assert.equal(on, false);
        assert.match((await laptop.cli(["sync"])).text, on ? /^Sync is on with 127\.0\.0\.1/u : /^Sync is off\./u);
        await w.pass(5 * MINUTE);
        await laptop.worker();
        await desk.worker();
        await is([desk], here, on ? "live" : "never here", on ? HERE : null);
        if (!on) assert.deepEqual(w.sent.slice(sent).filter((x) => x.from === "laptop" && x.path.startsWith("/sync/")), []);

        await laptop.syncOn();
        await level(laptop, desk);
        await is(everywhere, here, "live", HERE);
        await is(everywhere, there, "live", THERE);
        await alike(...everywhere);
        // What the first try left waits half an hour for an answer, and then goes: the second one's sign-in stays.
        await w.pass(2 * HOUR);
        const later = await save(laptop, "The gate key hangs on the blue nail.");
        await level(laptop, desk);
        await is(everywhere, later, "live", "The gate key hangs on the blue nail.");
        for (const p of everywhere) await settled(p);
        const listed = await ann.computers();
        // Each of the two once. One that died before its yes could not end its own sign-in: the page says it isn't syncing.
        assert.equal(listed.filter((l) => l.includes("— connected ") && !l.includes("Not syncing")).length, 2, listed.join("\n"));
        if ("nth" in how && how.nth > 2) assert.equal(listed.length, 2, listed.join("\n"));
      } finally {
        await w.close();
      }
    });
