/**
 * TWO COMPUTERS EACH NAME SOMEBODY FIRST, and A PROJECT WITH MORE THAN ONE FOLDER, as their person meets it. Whole homes and
 * a whole account (`sync-end-to-end-kit.ts`, builder K). The smallest case of each is in `sync-end-to-end-known.test.ts`
 * (D-F-A, D-F-G, D-F-I); here is what stands beside it. Builder B.
 */
import assert from "node:assert/strict";
import { renameSync } from "node:fs";
import { test } from "node:test";

import { Store } from "../../src/core/store/index.js";
import { DAY, World, ZONE, alike, level, save, time } from "./sync-end-to-end-kit.js";
import type { Machine, Person, Place } from "./sync-end-to-end-kit.js";

const story = (what: string, names: readonly string[], live: (w: World, ann: Person, ms: Machine[]) => Promise<void>): void =>
  void test(what, { timeout: 90_000 }, async () => {
    const w = await World.open("people");
    try {
      const ann = w.person("ann@example.com");
      const ms: Machine[] = [];
      for (const n of names) ms.push(await ann.computer(n));
      for (const m of ms) await m.syncOn();
      await level(...ms);
      await live(w, ann, ms);
    } finally {
      await w.close();
    }
  });

/** Her card's id there, and everything linked to it. */
const card = async (p: Place, name: string): Promise<{ id: string; body: string; about: string[] }> =>
  await p.look((s) => {
    const ids = s.list({ type: "schema", archived: false }).filter((id) => s.readProse(id).meta["name"] === name);
    assert.equal(ids.length, 1, `${p.name}: ${String(ids.length)} cards of ${name}`);
    const id = ids[0]!;
    return { id, body: s.readProse(id).body, about: s.list({ type: "memory", archived: false }).filter((m) => s.subjectsOf(m).some((x) => (typeof x === "string" ? x : (x as { subject_id: string }).subject_id) === id)).map((m) => s.readProse(m).body).sort() };
  });

// Three computers name her apart, each on one of its own days: on two of them it may be the same one. Whoever comes back first, she has one card with everything on it, born when she was first named.
for (const [order, days] of [[[0, 1, 2], [0, 2, 4]], [[2, 1, 0], [0, 2, 4]], [[1, 2, 0], [0, 2, 4]], [[0, 2, 1], [0, 2, 4]], [[1, 2, 0], [0, 2, 0]], [[2, 1, 0], [0, 2, 0]]] as const)
  story(`named first on three computers apart, with ${days.join(", ")} days lived before; they come back in the order ${order.join(", ")}`, ["laptop", "desk", "attic"], async (w, ann, ms) => {
    for (const m of ms) m.offline = true;
    for (const [n, m] of ms.entries()) {
      for (let d = 0; d < days[n]!; d += 1) {
        await save(m, `The ${m.name} gate was painted, coat ${String(d)}.`);
        // A day counts as lived there once the worker has run.
        await m.worker();
        await w.pass(DAY);
        await m.worker();
      }
      await save(m, `Marisol was at the ${m.name} gate.`, { people: ["Marisol"] });
      time.pass(60_000);
    }
    const born = await Promise.all(ms.map(async (m) => /lived day \d+/.exec((await card(m, "Marisol")).body)?.[0]));
    assert.ok(new Set(born).size > 1, born.join());
    for (const n of order) {
      ms[n]!.offline = false;
      await level(...ms.filter((m) => !m.offline));
    }
    await level(...ms);
    await alike(...ms, ann.online);
    for (const p of [...ms, ann.online]) assert.equal((await card(p, "Marisol")).about.length, 3, p.name);
    const first = await card(ms[0]!, "Marisol");
    assert.ok(first.body.includes(`${born[0]!}.`), `${born.join()}: ${first.body}`);
  });

// What somebody wrote on her card stands, though the other computer only heard her name later.
for (const off of [false, true])
  story(`her card written on one computer${off ? ", its sync off meanwhile" : ""}, and her name heard for the first time on another later: what was written stands on both`, ["laptop", "desk"], async (w, ann, ms) => {
    const [laptop, desk] = ms as [Machine, Machine];
    desk.offline = true;
    if (off) await laptop.syncOff();
    laptop.offline = true;
    await save(laptop, "Marisol teaches the early swimming class.", { people: ["Marisol"] });
    const hers = (await card(laptop, "Marisol")).id;
    const words = "Marisol teaches swimming, early, and never minds the cold.";
    const its = Store.open({ dir: laptop.dir, timeZone: ZONE });
    its.withAction(() => its.revise(hers, { body: words, reason: "card" }));
    its.close();
    await w.pass(DAY);
    await save(desk, "Marisol left her goggles in the van.", { people: ["Marisol"] });
    laptop.offline = desk.offline = false;
    if (off) await laptop.syncOn();
    await level(desk, laptop);
    await alike(laptop, desk, ann.online);
    for (const p of [laptop, desk, ann.online]) assert.equal((await card(p, "Marisol")).body, words, p.name);
  });

const URL_OF = "git@github.com:ann/boats.git";
const NEXT = /sand the gannet mast/;
const handoffs = async (m: Machine, at: string): Promise<string> => JSON.stringify(await m.tool("recall", { handle: "handoffs here" }, at));

story("the folder worked in last is gone: a handoff goes to the one of the project that is there", ["laptop", "desk"], async (w, _ann, ms) => {
  const [laptop, desk] = ms as [Machine, Machine];
  const main = desk.folder("boats", URL_OF);
  const tree = desk.folder("boats-tree", URL_OF);
  for (const at of [main, tree]) {
    await save(desk, `The ${at === main ? "petrel" : "fulmar"} hull was scraped.`, {}, at);
    await w.pass(DAY);
  }
  renameSync(tree, `${tree}-put-away`);
  await laptop.tool("session_end", { handoff: "Next: sand the gannet mast." }, laptop.folder("boats", URL_OF));
  await level(laptop, desk);
  assert.match(await handoffs(desk, main), NEXT);
});

story("a folder that gets its remote later: the handoff that stayed for want of it goes", ["laptop", "desk"], async (w, _ann, ms) => {
  const [laptop, desk] = ms as [Machine, Machine];
  const far = laptop.folder("boats");
  await laptop.tool("session_end", { handoff: "Next: sand the gannet mast." }, far);
  const at = desk.folder("boats", URL_OF);
  await save(desk, "The petrel hull was scraped.", {}, at);
  await level(laptop, desk);
  assert.doesNotMatch(await handoffs(desk, at), NEXT);
  laptop.folder("boats", URL_OF);
  await w.pass(DAY);
  await save(laptop, "The gannet mast came down in April.", {}, far);
  await level(laptop, desk);
  assert.match(await handoffs(desk, at), NEXT);
});
