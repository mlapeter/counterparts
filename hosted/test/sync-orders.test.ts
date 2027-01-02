/**
 * EVERY ORDER OF A FEW STEPS: after a delete no word of it is anywhere. `sync-orders-steps.ts` has the steps and what is
 * left out, `sync-orders-kit.ts` the stores and the looking. A few orders run always; for the rest:
 *
 *   SYNC_ORDERS=own:5,night:4     every order of up to so many steps after the first save, for these carriers
 *   SYNC_ORDERS_PART=1/2          a half of them (by what the second and third steps are)
 *   SYNC_ORDERS_ONLINE=1          with the steps done at the online memory (qO, rO, dO, uO)
 *   SYNC_ORDERS_FROM=qA.dA        only those that begin so
 *   SYNC_ORDERS_ONE=own:qA.dA.A   this one, told
 *   SYNC_ORDERS_OUT=<file>        each red one as a line of JSON, as it is found, and the counts
 */
import assert from "node:assert/strict";
import { appendFileSync } from "node:fs";
import { after, before, test } from "node:test";

import { CARRIERS, Orders } from "./sync-orders-kit.js";
import type { Carrier, Finding, Template } from "./sync-orders-kit.js";
import { STEPS, deletes, endsIdle, mayFollow, take } from "./sync-orders-steps.js";
import type { Step } from "./sync-orders-steps.js";

let start: Template;
before(async () => void (start = await Orders.template()));
after(() => start.remove());

interface Ran {
  /** Null: it can't be done so. */
  readonly found: readonly Finding[] | null;
}
async function ran(carrier: Carrier, order: readonly Step[], look: boolean, tell = false): Promise<Ran> {
  const w = Orders.open(start, carrier);
  const say = (s: string): void => {
    if (tell) console.log(`${s}\n${[...w.places.values()].map((p) => `    ${p.name} M ${w.stands(p)}; ${w.words(p).join(", ")}`).join("\n")}`);
  };
  try {
    await w.saveM("A");
    say("sA");
    for (const s of order) {
      if (!(await take(w, s))) return { found: null };
      say(s);
    }
    return { found: look ? await w.finish() : [] };
  } catch (err) {
    return { found: [{ what: "threw", where: err instanceof Error ? `${err.message.slice(0, 300)} ${(err.stack ?? "").split("\n").filter((l) => l.includes("/src/")).slice(0, 3).join(" ").replaceAll(process.cwd(), "")}` : String(err) }] };
  } finally {
    w.close();
  }
}

const out = (x: unknown): void => void (process.env["SYNC_ORDERS_OUT"] !== undefined && appendFileSync(process.env["SYNC_ORDERS_OUT"], `${JSON.stringify(x)}\n`));
const online = process.env["SYNC_ORDERS_ONLINE"] === "1";

const one = process.env["SYNC_ORDERS_ONE"];
if (one !== undefined) {
  for (const which of one.split(",")) test(which, { timeout: 120_000 }, async () => {
    const [carrier, steps] = which.split(":") as [Carrier, string];
    const { found } = await ran(carrier, steps.split(".") as Step[], true, process.env["SYNC_ORDERS_QUIET"] !== "1");
    console.log(which, found === null ? "can't be done" : JSON.stringify(found, null, 1));
  });
}

for (const ask of (process.env["SYNC_ORDERS"] ?? "").split(",").filter((x) => x !== "")) {
  const [carrier, most] = ask.split(":") as [Carrier, string];
  assert.ok(CARRIERS.includes(carrier), carrier);
  const [part, parts] = (process.env["SYNC_ORDERS_PART"] ?? "1/1").split("/").map(Number) as [number, number];
  const from = (process.env["SYNC_ORDERS_FROM"] ?? "").split(".").filter((x) => x !== "") as Step[];
  // Shortest first: the orders of each length go by those of the one before that can be done.
  let can: Step[][] = [from];
  const mine = (o: readonly Step[]): boolean => o.slice(0, 2).reduce((h, s) => h * 31 + STEPS.indexOf(s) + 1, 7) % parts === part - 1;
  for (let n = from.length + 1; n <= Number(most); n += 1) {
    let next: Step[][] | null = null;
    /** A minute's worth to a test. */
    for (let k = 0; k < Number(process.env["SYNC_ORDERS_MINUTES"] ?? "30"); k += 1) {
      test(`${carrier}, ${String(n)} steps, ${String(k)}`, { timeout: 110_000 }, async () => {
        if (k === 0) {
          todo = can.flatMap((o) => STEPS.filter((s) => mayFollow(o, s, online, carrier === "update" || carrier === "feeling")).map((s) => [...o, s])).filter((o) => o.length !== 2 || mine(o));
          next = [];
          counts = { carrier, steps: n, tried: todo.length, done: 0, looked: 0, red: 0 };
        }
        const t0 = performance.now();
        while (todo.length > 0 && performance.now() - t0 < 60_000) {
          const o = todo.shift()!;
          const look = deletes(o) && !endsIdle(o);
          if (n === Number(most) && !look) continue;
          const { found } = await ran(carrier, o, look);
          if (found === null) continue;
          counts.done += 1;
          if (look) counts.looked += 1;
          next!.push(o);
          if (found.length > 0) {
            counts.red += 1;
            out({ carrier, order: o.join("."), found });
          }
        }
        if (todo.length === 0 && next !== null) {
          can = next;
          next = null;
          out(counts);
        }
      });
    }
  }
}
let todo: Step[][] = [];
let counts = { carrier: "", steps: 0, tried: 0, done: 0, looked: 0, red: 0 };
