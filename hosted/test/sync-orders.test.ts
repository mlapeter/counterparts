/**
 * EVERY ORDER OF A FEW STEPS: after a delete no word of it is anywhere. `sync-orders-steps.ts` has the steps and what is
 * left out, `sync-orders-kit.ts` the stores and the looking. A few orders run always; for the rest:
 *
 *   SYNC_ORDERS=own:5,night:4     every order of up to so many steps after the first save, for these carriers
 *   SYNC_ORDERS_PART=1/2          a half of them (by what the second and third steps are)
 *   SYNC_ORDERS_ONLINE=1          with the steps done at the online memory (qO, rO, dO, uO)
 *   SYNC_ORDERS_TWO=1             with a second memory, N, that Q quotes too (nA, nB, and then xA, vA, eA and so on)
 *   SYNC_ORDERS_STEPS=qA,dA,A     with these steps alone, for longer ones
 *   SYNC_ORDERS_ENDS=B            only those that end so are looked at
 *   SYNC_ORDERS_FROM=qA.dA        only those that begin so
 *   SYNC_ORDERS_ONE=own:qA.dA.A   this one, told
 *   SYNC_ORDERS_OUT=<file>        each red one as a line of JSON, as it is found, and the counts
 *
 * What has run, on which commit and how far, one line for each: `sync-orders-ran.jsonl` (`how`: the settings above; each
 * line has its own length only, the shorter ones ran before it). To go on: the next carrier or length that isn't there.
 * `tB.dB.-B.day`, red in the first lines there, is a known limit and is allowed since (`Orders.erasedApart`).
 */
import assert from "node:assert/strict";
import { appendFileSync } from "node:fs";
import { after, before, test } from "node:test";

import { CARRIERS, NO_DOOR, Orders } from "./sync-orders-kit.js";
import type { Carrier, Finding, Template } from "./sync-orders-kit.js";
import { STEPS, deletes, endsIdle, mayFollow, possible, take } from "./sync-orders-steps.js";
import type { Step } from "./sync-orders-steps.js";

let start: Template;
before(async () => void (start = await Orders.template()));
after(() => start.remove());

interface Ran {
  /** Null: it can't be done so. */
  readonly found: readonly Finding[] | null;
  /** What can be done next. */
  readonly next: readonly Step[];
}
async function ran(carrier: Carrier, order: readonly Step[], look: boolean, tell = false): Promise<Ran> {
  const t0 = performance.now();
  const w = Orders.open(start, carrier);
  spent.open += performance.now() - t0;
  const say = (s: string): void => {
    if (tell) console.log(`${s}\n${[...w.places.values()].map((p) => `    ${p.name} M ${w.stands(p)}; ${w.words(p).join(", ")}${w.n.size === 0 ? "" : `\n      N ${w.stands(p, "N")}; ${w.words(p, "N").join(", ")}`}`).join("\n")}`);
  };
  try {
    w.two = two || order.some((s) => s === "nA" || s === "nB");
    await w.saveM("A");
    say("sA");
    for (const s of order) {
      if (!(await take(w, s))) return { found: null, next: [] };
      say(s);
    }
    const next = STEPS.filter((s) => (only === undefined || only.includes(s)) && mayFollow(order, s, online, carrier === "update" || carrier === "feeling", two) && possible(w, s));
    spent.steps += performance.now() - t0;
    const t1 = performance.now();
    const found = look ? await w.finish() : [];
    spent.finish += performance.now() - t1;
    return { found, next };
  } catch (err) {
    return { found: [{ what: "threw", where: err instanceof Error ? `${err.message.slice(0, 300)} ${(err.stack ?? "").split("\n").filter((l) => l.includes("/src/")).slice(0, 3).join(" ").replaceAll(process.cwd(), "")}` : String(err) }], next: [] };
  } finally {
    w.close();
  }
}

/** Where the time goes, ms. */
const spent = { open: 0, steps: 0, finish: 0 };
const out = (x: unknown): void => void (process.env["SYNC_ORDERS_OUT"] !== undefined && appendFileSync(process.env["SYNC_ORDERS_OUT"], `${JSON.stringify(x)}\n`));
const only = process.env["SYNC_ORDERS_STEPS"]?.split(",");
const two = process.env["SYNC_ORDERS_TWO"] === "1";
const ends = process.env["SYNC_ORDERS_ENDS"];
const online = process.env["SYNC_ORDERS_ONLINE"] === "1";

/** Red on 0a8141203, e12c58c43, 6457d91e6 or 713cad605, each the shortest of its cause. */
const ONCE_RED = ["own:qA.dA", "own:qA.rA.dA", "own:qA.dA.A.-A.day.A", "mark:qA.dA", "settle:qA.dA", "page:qA.dA", "away:qA.A.B.dA", "rich:qA.rA.dA", "settle:A.B.nB.qB.xB", "night:A.B.qB.nB.xB.B", "settle:A.B.nB.qB.dB.xB.B.-B.uO.day.B", "settle:A.B.nB.qB.dB.B.-B.uO.day.B.eB"];
if (process.env["SYNC_ORDERS"] === undefined && process.env["SYNC_ORDERS_ONE"] === undefined)
  for (const which of ONCE_RED)
    test(`${which}: nothing of it anywhere`, { timeout: 60_000 }, async () => {
      const [carrier, steps] = which.split(":") as [Carrier, string];
      assert.deepEqual((await ran(carrier, steps.split(".") as Step[], true)).found, []);
    });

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
  let can: Step[][] = [];
  const mine = (o: readonly Step[]): boolean => o.slice(0, 2).reduce((h, s) => h * 31 + STEPS.indexOf(s) + 1, 7) % parts === part - 1;
  for (let n = from.length + 1; n <= Number(most); n += 1) {
    let next: Step[][] | null = null;
    /** A minute's worth to a test. */
    for (let k = 0; k < Number(process.env["SYNC_ORDERS_MINUTES"] ?? "30"); k += 1) {
      test(`${carrier}, ${String(n)} steps, ${String(k)}`, { timeout: 110_000 }, async () => {
        if (k === 0) {
          if (n === from.length + 1) can = (await ran(carrier, from, false)).next.map((s) => [...from, s]);
          todo = can.filter((o) => o.length !== 2 || mine(o));
          next = [];
          counts = { carrier, steps: n, tried: todo.length, done: 0, looked: 0, red: 0 };
        }
        const t0 = performance.now();
        while (todo.length > 0 && performance.now() - t0 < 60_000) {
          const o = todo.shift()!;
          const look = deletes(o) && !endsIdle(o) && (ends === undefined || o.at(-1) === ends);
          if (n === Number(most) && !look) continue;
          const { found, next: then } = await ran(carrier, o, look);
          if (found === null) continue;
          counts.done += 1;
          if (look) counts.looked += 1;
          next!.push(...then.map((s) => [...o, s]));
          if (found.length > 0) {
            counts.red += 1;
            out({ carrier, doors: !NO_DOOR.has(carrier), order: o.join("."), found });
          }
        }
        if (todo.length === 0 && next !== null) {
          can = next;
          next = null;
          out({ ...counts, spent: Object.fromEntries(Object.entries(spent).map(([k, v]) => [k, Math.round(v / 1000)])) });
        }
      });
    }
  }
}
let todo: Step[][] = [];
let counts = { carrier: "", steps: 0, tried: 0, done: 0, looked: 0, red: 0 };
