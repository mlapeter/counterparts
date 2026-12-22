/** SPIKE: time added per prompt (RULE.md 3), thin against local, same machine, same memories. `bun timing.ts <out.json>` */
import { cpSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { openEmbedder } from "../../src/adapters/claude-code/index.js";
import { withEmbedderDefault } from "../../src/adapters/config.js";
import { Counterpart } from "../../src/core/counterpart.js";
import { Rig, Session } from "./rig.js";
import type { Computer } from "./rig.js";

const THINGS = ["checkout page", "tax lookup", "image resizer", "search index", "login form", "mail queue", "refund flow", "stock counter", "price table", "newsletter", "shipping rules", "invoice printer", "photo gallery", "phone menu", "booking calendar", "loyalty cards", "returns desk", "warehouse map", "review widget", "gift vouchers"];
const PLACES = ["staging server", "old laptop", "warehouse", "front desk", "test account", "backup drive", "Lisbon office", "night job", "customer portal", "admin screen", "archive", "print shop", "garden store", "north branch", "mobile app"];
const WHO = ["Robin", "Pim", "Aurelio", "Noor", "Tess", "Ivo", "Marta", "Joss"];
const WHAT = ["decided to rewrite", "found a slow query in", "wants fewer steps in", "fixed a rounding mistake in", "asked for a weekly report on", "turned off the cache for", "wrote the first tests for", "was unhappy with the wording of", "measured the load on", "moved the settings of"];
const WHY = ["because customers kept asking about it on the phone", "after the numbers for March came in lower than hoped", "since the old way needed two people and a spreadsheet", "because the error only showed up on slow connections", "so that new staff can learn it in one morning", "after a long talk about what the shop is really for"];
const pick = <T>(xs: readonly T[], n: number): T => xs[n % xs.length]!;

/** `n` invented memories, about 300 characters each, embedded as they are written. */
function seed(dir: string, n: number, scope: string): { put: number; ms: number } {
  const embedder = openEmbedder(withEmbedderDefault({}))!;
  const cp = Counterpart.open({ dir, embed: embedder.embed, vectors: embedder });
  const t0 = performance.now();
  for (let i = 0; i < n; i++) {
    const [thing, place, who, what, why] = [pick(THINGS, i), pick(PLACES, Math.floor(i / 20) + i), pick(WHO, i * 5 + Math.floor(i / 8)), pick(WHAT, i * 3 + Math.floor(i / 60)), pick(WHY, i * 7 + Math.floor(i / 30))];
    cp.store.put({
      type: "memory",
      kind: i % 6 === 0 ? "person" : "fact",
      originScope: scope,
      title: `${who} ${what} the ${thing}`,
      body: `${who} ${what} the ${thing} on the ${place}, ${why}. It took ${String(2 + (i % 9))} days and touched ${String(3 + (i % 14))} files; the ticket is number ${String(1000 + i)}. Next time, start from the ${pick(THINGS, i + 7)} and ask ${pick(WHO, i + 3)} first, who knows how the ${pick(PLACES, i + 4)} is set up.`,
      salience: { relevance: 0.35 + (i % 7) / 12, emotional: (i % 5) / 10, predictive: 0.4 },
    } as Parameters<typeof cp.store.put>[0]);
  }
  cp.close();
  return { put: n, ms: Math.round(performance.now() - t0) };
}

const question = (i: number): string =>
  pick(
    [
      `What did we decide about the ${pick(THINGS, i)} on the ${pick(PLACES, i * 3)}?`,
      `The ${pick(THINGS, i)} is slow again, can you look at why? I think ${pick(WHO, i)} touched it.`,
      `Write a short note for ${pick(WHO, i + 2)} about the ${pick(THINGS, i)} and the ${pick(THINGS, i + 5)}.`,
      `Let's plan the work on the ${pick(THINGS, i)} for next week, starting from the ${pick(PLACES, i)}.`,
    ],
    i,
  );

const at = (xs: number[], q: number): number => Math.round([...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.ceil(xs.length * q) - 1)] ?? NaN);
const sum = (xs: number[]): Record<string, number> => ({ n: xs.length, p50: at(xs, 0.5), p95: at(xs, 0.95), max: at(xs, 1) });

const out: Record<string, unknown> = {};
for (const n of [60, 5_000]) {
  const rig = new Rig();
  try {
    await rig.up();
    const b = rig.computer("b");
    const shop = rig.repo(b, "work/shop-app", "git@github.com:invented-shop-co/shopfront.git");
    const first = new Session(b, shop, "make");
    await first.start();
    await first.end();
    await rig.down();
    const tenants = join(rig.dataRoot, "tenants");
    const store = join(tenants, readdirSync(tenants)[0]!, "store");
    console.log(`seeded ${String(n)}`, seed(store, n, "/projects/seed/shop"));
    const local = rig.local("timing");
    cpSync(store, local.store, { recursive: true });
    const shopL = rig.repo(local, "work/shop-app", "git@github.com:invented-shop-co/shopfront.git");
    await rig.up();

    const cell = async (name: string, arms: [string, Computer, string][], turns: number): Promise<void> => {
      const sessions = arms.map(([label, pc, folder]) => ({ label, s: new Session(pc, folder, label), ms: [] as number[], start: 0, empty: 0, stop: 0 }));
      for (const x of sessions) x.start = (await x.s.start()).ms;
      for (let i = 0; i < turns; i++) {
        // Turn and turn about, so whatever else the laptop is doing falls on both.
        for (const x of i % 2 === 0 ? sessions : [...sessions].reverse()) {
          const r = await x.s.prompt(question(i));
          if (r.out.includes("mem_")) x.ms.push(r.ms);
          else x.empty += 1;
        }
      }
      for (const x of sessions) {
        x.s.say("Thanks.", "Done.");
        x.stop = (await x.s.hook("Stop")).ms;
        await x.s.end();
        out[`${String(n)} | ${name} | ${x.label}`] = { ...sum(x.ms), withoutMemories: x.empty, sessionStart: Math.round(x.start), stop: Math.round(x.stop) };
        console.log(`${String(n)} | ${name} | ${x.label}`, JSON.stringify(out[`${String(n)} | ${name} | ${x.label}`]));
      }
    };
    const thin: [string, Computer, string] = ["thin", b, shop];
    // The first prompts after the server opens this memory, before anything is warm.
    const cold = new Session(b, shop, "cold");
    out[`${String(n)} | first call after a server restart`] = Math.round((await cold.prompt(question(3))).ms);
    console.log("cold", out[`${String(n)} | first call after a server restart`]);
    await cell("0 ms", [["local", local, shopL], thin], 40);
    rig.proxy.rttMs = 50;
    await cell("50 ms", [["local", local, shopL], thin], 40);
    rig.proxy.rttMs = 150;
    await cell("150 ms", [thin], 20);
    // Four windows typing at the same moment, on one account: one queue per memory.
    rig.proxy.rttMs = 50;
    const many = [0, 1, 2, 3].map((i) => new Session(b, shop, `many${String(i)}`));
    const ms: number[] = [];
    for (let i = 0; i < 10; i++) for (const r of await Promise.all(many.map((s, k) => s.prompt(question(i * 4 + k))))) if (r.out.includes("mem_")) ms.push(r.ms);
    for (const s of many) await s.end();
    out[`${String(n)} | 50 ms, four at once | thin`] = sum(ms);
    console.log("four at once", JSON.stringify(sum(ms)));
  } finally {
    await rig.down();
    rig.proxy.stop();
  }
}
writeFileSync(process.argv[2]!, JSON.stringify(out, null, 2));
process.exit(0);
