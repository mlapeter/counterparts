/**
 * EVERY STORE A TEST OPENS, WITH SYNC ON (2027-01-01): a preload for running the
 * existing suite as somebody who syncs lives it. `bun test --preload
 * ./test/force-sync.ts <files>`. Nothing in `src/` knows of it, so no install
 * can turn it on by accident.
 *
 * It wraps `Store.open` in this process only. A child process a test starts
 * opens its stores as they are, so what runs only in one is not covered.
 *
 * `SYNC_FORCED_LOG`: a file that gets a line for each change a door could not
 * describe and each one made outside a door, with where it came from. `through`:
 * the adapter's function it came in by, where a test called a tool, a hook or a
 * command; null where the test called something inside itself, which no person
 * can (`tools/ci/forced-sync.ts` fails on one of the first kind it doesn't know).
 */
import { appendFileSync } from "node:fs";

import { Dreams } from "../src/core/dream/index.js";
import { Store } from "../src/core/store/index.js";
import type { StoreOptions } from "../src/core/store/index.js";

const log = process.env["SYNC_FORCED_LOG"];
const real = Store.open.bind(Store);

// With what it was given: no argument and `undefined` are not the same to it.
Store.open = (...given: [opts?: StoreOptions]): Store => {
  const store = (real as (...given: [opts?: StoreOptions]) => Store)(...given);
  if (store.observer) return store;
  try {
    // As a folder that sends; an opener with settings of its own says so after this.
    store.fenceWith(() => false);
    store.syncStep((t) => {
      if (!t.on()) t.turnOn();
    });
    const asked = store.syncRead((t) => t.get("night.want"));
    if (asked !== undefined && asked !== null) give(store, asked, null);
  } catch {
    // A store this build may only read, or one a test holds locked: as it is.
  }
  if (log !== undefined) {
    const told = store as unknown as { emit(name: string, ref?: string, data?: unknown): void };
    const emit = told.emit.bind(store);
    told.emit = (name, ref, data) => {
      if (name === "store.sync.untold" || name === "store.sync.outside-a-door") {
        const limit = Error.stackTraceLimit;
        Error.stackTraceLimit = 60;
        const all = (new Error().stack ?? "").split("\n").filter((l) => /\/(src|test)\//.test(l) && !/force-sync/.test(l)).map((l) => l.trim().replace(/^at (?:async )?/, "").replace(/\(.*\/((?:src|test)\/)/, "($1"));
        Error.stackTraceLimit = limit;
        const test = all.findIndex((l) => /\(test\/|\/test\//.test(l));
        const last = (test === -1 ? all : all.slice(0, test)).at(-1);
        const through = last !== undefined && last.includes("src/adapters/") ? last : null;
        appendFileSync(log, `${JSON.stringify({ name, data, from: all.filter((l) => !/core\/store\//.test(l)).slice(0, 4), through })}\n`);
      }
      emit(name, ref, data);
    };
  }
  return store;
};

/**
 * THE ACCOUNT'S YES TO A NIGHT. With sync on a dream begins only once the
 * account has given this computer the night, and a test has no account. So a
 * night asked for is given at the store's next opening (the nightly run opens
 * it again to look), or as the dream begins, kept as `core/sync/night-door.ts` does.
 */
function give(store: Store, date: string, dream: string | null): void {
  const since = store.now();
  store.syncStep((t) => {
    t.set("night.want", null);
    t.set("night.mine", JSON.stringify({ date, token: "test", until: since + 3_600_000, since, dream, stage: "running" }));
  });
}

const begin = Dreams.prototype.begin;
Dreams.prototype.begin = function (input) {
  const { store, ctx } = this as unknown as { store: Store; ctx: { today(): string } };
  const last = this.lastDream();
  if (!store.observer && store.syncRead((t) => t.on()) === true) give(store, input.at ?? ctx.today(), last?.state === "begun" ? last.id : null);
  return begin.call(this, input);
};
