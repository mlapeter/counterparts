/**
 * HOW FAR APART THE SAME MEMORY'S STRENGTH GROWS on a person's computers. A
 * measurement, not a pass or fail: each computer does its own arithmetic over
 * the days it was used itself (`core/sync/CONTRACT.md`), so one used every day
 * forgets sooner than one used on Saturdays. It prints, for each month, how many
 * memories stand in reach on one and out of reach, or let go, on another, and
 * how differently a question ranks them. `SYNC_E2E_STRENGTH=300` lives so many days.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { belowReach, strength } from "../../src/core/physics/index.js";
import { DAY, HOUR, World, drawOn, feel, level, save } from "./sync-end-to-end-kit.js";
import type { Place } from "./sync-end-to-end-kit.js";

const days = Number(process.env["SYNC_E2E_STRENGTH"] ?? "0");
const EVERY = (process.env["SYNC_E2E_STRENGTH_EVERY"] ?? "1,7,3").split(",").map(Number);
const THINGS = ["lantern", "saddle", "teapot", "compass", "mandolin", "quilt", "barometer", "anvil", "sundial", "trellis"];
const ROOMS = ["attic", "cellar", "porch", "workshop"];

(days > 0 ? test : test.skip)(`strengths after ${String(days)} days`, { timeout: 900_000 }, async () => {
  const w = await World.open("strength");
  try {
    const ann = w.person("ann@example.com");
    const [laptop, desk] = [await ann.computer("laptop"), await ann.computer("desk")];
    const places: Place[] = [laptop, desk, ann.online];
    await laptop.syncOn();
    await desk.syncOn();
    const all = new Map<string, string>();
    for (const [i, thing] of THINGS.entries())
      for (const [j, room] of ROOMS.entries()) {
        const id = await save([laptop, desk, laptop, ann.online][j]!, `The ${thing} in the ${room} belonged to Odile's ${["aunt", "uncle", "neighbour", "teacher"][(i + j) % 4]!}.`);
        all.set(id, `${thing}/${room}`);
      }
    const asked = (id: string): string => `Where is the ${all.get(id)!.replace("/", " in the ")}?`;
    const ids = [...all.keys()];
    await level(laptop, desk);
    for (const id of ids.slice(0, 4)) await feel(laptop, id, "glad", "the day we found it");
    const seen = async (p: Place): Promise<{ day: number; of: Map<string, { s: number; faded: boolean; gone: string | null; uses: number }> }> =>
      await p.look((s) => {
        const day = s.livedDay();
        return { day, of: new Map(ids.map((id) => {
          const here = s.syncRead((t) => t.here(id)) ?? id;
          const m = s.physicsOf(here);
          const row = s.row(here)!;
          return [id, { s: strength(m, day), faded: belowReach(m, day), gone: row.archived === 1 ? String(row.archived_reason) : null, uses: m.uses }];
        })) };
      });
    const ranked = async (p: Place, q: string): Promise<string[]> => [...new Set([...JSON.stringify(await p.tool("recall", { question: q })).matchAll(/mem_[0-9a-f]+/g)].map((m) => m[0]))].filter((id) => all.has(id)).map((id) => all.get(id)!);
    for (let d = 1; d <= days; d += 1) {
      await w.pass(DAY);
      const on = (n: number): boolean => d % EVERY[n]! === 0;
      // Each thing is used somewhere else: three at the laptop every ten days, three at the desk every second Saturday, three on the phone; the rest by nobody.
      const t = ids.slice(4);
      if (on(0)) {
        if (d % 10 === 0) for (const id of t.slice(0, 3)) await drawOn(laptop, id, asked(id));
        await laptop.worker();
      }
      if (on(1)) {
        if (d % 14 === 0) for (const id of t.slice(3, 6)) await drawOn(desk, id, asked(id));
        await desk.worker();
      }
      if (on(2)) {
        if (d % 12 === 0) for (const id of t.slice(6, 9)) await drawOn(ann.online, id, asked(id));
        else await ann.online.tool("recall", { question: "what is in the porch?" });
      }
      await w.pass(HOUR);
      if (d % 30 !== 0) continue;
      await level(laptop, desk);
      const at = await Promise.all(places.map(seen));
      const [a, b, c] = at as [typeof at[0], typeof at[0], typeof at[0]];
      const groups = { felt: ids.slice(0, 4), "used at the laptop": t.slice(0, 3), "used at the desk": t.slice(3, 6), "used on the phone": t.slice(6, 9), "used nowhere": t.slice(9) };
      console.log(`day ${String(d)}; lived days ${places.map((p, i) => `${p.name} ${String(at[i]!.day)}`).join(", ")}`);
      for (const [name, g] of Object.entries(groups)) {
        const say = (x: typeof a): string => {
          const of = g.map((id) => x.of.get(id)!);
          return `${(of.reduce((n, y) => n + y.s, 0) / g.length).toFixed(3)} uses ${(of.reduce((n, y) => n + y.uses, 0) / g.length).toFixed(1)}, faded ${String(of.filter((y) => y.faded).length)}, let go ${String(of.filter((y) => y.gone !== null).length)}`;
        };
        console.log(`  ${name} (${String(g.length)}): laptop ${say(a)} | desk ${say(b)} | online ${say(c)}`);
      }
      const gone = ids.filter((id) => new Set(at.map((x) => x.of.get(id)!.gone !== null)).size > 1);
      const other = ids.filter((id) => new Set(at.map((x) => x.of.get(id)!.faded)).size > 1);
      console.log(`  let go on some and not on others: ${String(gone.length)} ${gone.slice(0, 3).map((id) => `${all.get(id)!} (${at.map((x) => String(x.of.get(id)!.gone)).join("/")})`).join(", ")}; faded on some only: ${String(other.length)}`);
      for (const q of [`What is in the ${ROOMS[2]!}?`, `Where is the ${THINGS[3]!}?`]) {
        const r = [];
        for (const p of places) r.push((await ranked(p, q)).slice(0, 6));
        console.log(`  "${q}"\n${r.map((x, i) => `    ${places[i]!.name}: ${x.join(", ")}`).join("\n")}`);
      }
    }
    assert.ok(all.size === 40);
  } finally {
    await w.close();
  }
});
