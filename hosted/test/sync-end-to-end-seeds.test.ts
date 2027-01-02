/**
 * THE SAME LIFE IN ANY ORDER: two computers and a phone do everyday things in an
 * order a seed decides, now offline, now killed in the middle of a request, and
 * once everyone has heard everyone, every memory is what the person made of it.
 *
 * Two seeds here; `SYNC_E2E_SEEDS=40` runs forty, `SYNC_E2E_SEEDS=17-17` the
 * seventeenth alone. A failure names its seed and what was done.
 */
import { test } from "node:test";

import { Book, HOUR, MINUTE, Machine, World, alike, feel, level, settled, standing, time } from "./sync-end-to-end-kit.js";
import type { Place } from "./sync-end-to-end-kit.js";

const [from, to] = ((s: string): [number, number] => {
  const range = /^(\d+)-(\d+)$/.exec(s);
  return range === null ? [1, Number(s)] : [Number(range[1]), Number(range[2])];
})(process.env["SYNC_E2E_SEEDS"] ?? "2");

/** mulberry32: the same numbers for the same seed, on any machine. */
function dice(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const THINGS = ["kettle", "ladder", "violin", "compass", "lantern", "saddle", "anchor", "basket", "curtain", "hammer", "pillow", "teapot"];
const PLACES = ["in the attic", "behind the stove", "under the stairs", "at the boathouse", "with the neighbours", "in the blue trunk", "on the veranda"];

for (let seed = from; seed <= to; seed += 1) {
  test(`any order, seed ${String(seed)}`, { timeout: 120_000 }, async () => {
    const roll = dice(seed);
    const one = <T,>(xs: readonly T[]): T | undefined => xs[Math.floor(roll() * xs.length)];
    const done: string[] = [];
    const w = await World.open(`seed${String(seed)}`);
    try {
      const ann = w.person("ann@example.com");
      const laptop = await ann.computer("laptop");
      const desk = await ann.computer("desk");
      const both = [laptop, desk];
      const places: Place[] = [laptop, desk, ann.online];
      const book = new Book(w);
      let n = 0;
      const words = (): string => `The *wren${String(seed)}x${String((n += 1)).padStart(3, "0")}* ${one(THINGS)!} is _ref${String(n).padStart(3, "0")}q_ ${one(PLACES)!}.`;
      for (const p of places) await book.save(p, words());
      for (const m of both) await m.syncOn();
      await level(...both);

      const undoable = new Set<string>();
      const merged = new Set<string>();
      let kills = 2;
      for (let i = 0; i < 45; i += 1) {
        const p = one(places)!;
        const m = one(both)!;
        const what = roll();
        const seen = async (e: { readonly id: string }): Promise<string> => (await standing(p, e.id)).is;
        if (what < 0.25) {
          done.push(`${p.name} saves ${String(n + 1)}`);
          await book.save(p, words());
        } else if (what < 0.4) {
          const e = one(book.all.filter((x) => (x.is === "live" || x.is === "deleted") && !merged.has(x.id)));
          if (e === undefined || (await seen(e)) !== "live") continue;
          const next = `The *${e.mark}* ${one(THINGS)!} is now _${e.ask}_ ${one(PLACES)!}, since ${String(i)}.`;
          done.push(`${p.name} corrects ${e.mark}${e.is === "deleted" ? ", not knowing it was deleted" : ""}`);
          undoable.delete(e.id);
          await (e.is === "deleted" ? book.correctUnaware(p, e.id, next) : book.correct(p, e.id, next));
        } else if (what < 0.5) {
          const e = one(book.all.filter((x) => x.is === "live" && !merged.has(x.id)));
          if (e === undefined || (await seen(e)) !== "live") continue;
          done.push(`${p.name} feels something about ${e.mark}`);
          await feel(p, e.id, one(["glad", "sad", "calm"])!, `what step${String(i)} brought back`);
        } else if (what < 0.6) {
          const e = one(book.all.filter((x) => x.is === "live" && !merged.has(x.id)));
          if (e === undefined || (await seen(e)) !== "live") continue;
          const all = !laptop.offline && !desk.offline;
          if (all) await level(...both);
          // K-1 (sync-end-to-end-known.test.ts): not one corrected while somebody may not have heard.
          else if (book.all.filter((x) => x.mark === e.mark).length > 1) continue;
          done.push(`${p.name} deletes ${e.mark}`);
          await book.forget(p, e.id);
          if (all) undoable.add(e.id);
        } else if (what < 0.66) {
          const e = one(book.all.filter((x) => x.is === "deleted" && undoable.has(x.id) && time.now() - x.at! < 18 * HOUR));
          if (e === undefined || (await seen(e)) !== "deleted" || (p instanceof Machine && p.offline)) continue;
          done.push(`${p.name} takes the delete of ${e.mark} back`);
          await book.undo(p, e.id);
          if (p instanceof Machine) await p.worker();
          undoable.delete(e.id);
        } else if (what < 0.74) {
          m.offline = !m.offline;
          done.push(`${m.name} goes ${m.offline ? "offline" : "online"}`);
        } else if (what < 0.8 && kills > 0 && !m.offline) {
          kills -= 1;
          const when = roll() < 0.5 ? "before" : "after";
          const path = roll() < 0.6 ? "/sync/append" : "/sync/read";
          await book.save(m, words());
          done.push(`${m.name} saves ${String(n)} and is killed ${when} ${path}`);
          await m.workerKilled(path, when);
          await w.pass(4 * MINUTE);
        } else if (what < 0.84 && merged.size === 0) {
          const text = `The *merle${String(seed)}* things of both are _mref_ together in the hall.`;
          const ids: string[] = [];
          await w.pass(12 * HOUR);
          // Of what it is shown, two: one that is another's words or less than two, and it dreams of nothing.
          await m.night({
            dream: async (call) => {
              const d = (await call("dream", { phase: "begin" }))["dream"];
              if (typeof d !== "string") return;
              const shown = await m.look((s) => JSON.parse(s.dreams({ limit: 1 })[0]?.shown ?? "[]") as string[]);
              const pair = shown.filter((id) => book.all.some((x) => x.id === id && x.is === "live")).slice(0, 2);
              if (pair.length === 2) {
                const made = await call("dream", { phase: "propose", dream: d, changes: [{ action: "merge", ids: pair, text: text.replaceAll(/[*_]/g, "") }] });
                if ((made["made"] as unknown[] | undefined)?.length === 1) ids.push(...pair);
              }
              await call("dream", { phase: "journal", dream: d, title: "a hall", text: "I dreamed of a hall." });
            },
          });
          if (ids.length === 0) continue;
          done.push(`${m.name} dreams of ${ids.map((id) => book.all.find((x) => x.id === id)!.mark).join(" and ")}`);
          await book.found(m, text, ids);
          for (const x of [...ids, book.id(`merle${String(seed)}`)]) merged.add(x);
        } else {
          done.push(`${m.name}'s worker runs`);
          await m.worker();
        }
        await w.pass(Math.floor(roll() * 5 * HOUR));
      }

      done.push("everyone hears everyone");
      for (const m of both) m.offline = false;
      await level(...both);
      await w.pass(30 * HOUR);
      for (const m of [...both, ...both]) await m.worker();
      await level(...both);
      await book.check(places);
      await alike(...places);
      // `undone`: a delete taken back before it had left, so it never goes.
      for (const p of places) await settled(p, ["undone"]);
      await w.nothingOfErased();
    } catch (err) {
      if (err instanceof Error) err.message = `seed ${String(seed)}:\n  ${done.join("\n  ")}\n${err.message}`;
      throw err;
    } finally {
      await w.close();
    }
  });
}
