/**
 * THE HARD LIFE: the same few pairs settled, replaced and taken back over and
 * over, on two or three computers and the phone at once; sync off and on;
 * deletes undone by somebody else; clocks wrong by minutes and by days.
 *
 * What should have become of a pair that two people settled both ways at wrong
 * clocks is for the rules of sync to say, and not asked here. Asked is that
 * EVERY PLACE SAYS THE SAME once all have heard all: each wording in recall, put
 * away or erased, how each pair stands, and all there is to see of a memory; that
 * nothing is left to send, and no words of an erased memory.
 *
 * `SYNC_E2E_PAIRS=60` runs sixty, `17-17` the seventeenth alone; `SYNC_E2E_MILD=1`
 * with right clocks, `SYNC_E2E_TAKE_BACKS=1` with each pair taken back once at most, anywhere;
 * `SYNC_E2E_KILLS=1` with background workers that die (SIGKILL) all through it, at a request or anywhere at all.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { DAY, HOUR, MINUTE, Machine, World, alike, correct, feel, forget, level, nightQuoting, onlyHere, save, settled, standing, time, undo } from "./sync-end-to-end-kit.js";
import type { Place, Said } from "./sync-end-to-end-kit.js";
import { dice, range } from "./sync-end-to-end-dice.js";

const [from, to] = range(process.env["SYNC_E2E_PAIRS"] ?? "0");
const THINGS = ["kettle", "ladder", "violin"];
const WHERE = ["in the attic", "behind the stove", "under the stairs", "at the boathouse", "with the neighbours", "in the blue trunk", "on the veranda"];

/**
 * FROM THIS SEED ON the life is a fuller one (the ones before stay as they were): memories have titles, which a newer
 * wording takes over; answers quote a third memory as their reason; dreams and reflections tell memories word for word,
 * and a reflection is told anew; a new computer joins in the middle; and whoever is on and has had two turns is searched
 * then and there, every file of it, for the words of what is erased there. Two computers save the same words, often before
 * they have met; and a night tells what only another computer has as a memory (she told them to both).
 */
/** Gone for so long that its sign-in, renewed some days before, may have run out. */
const AWAY = 24 * DAY;
const FULLER = 401;
const KILLS = process.env["SYNC_E2E_KILLS"] === "1";
const TAKE_BACKS = Number(process.env["SYNC_E2E_TAKE_BACKS"] ?? "1000");
/** `SYNC_E2E_STEPS=3,17,41`: these steps of the seed alone. */
const only = process.env["SYNC_E2E_STEPS"] === undefined ? undefined : new Set(process.env["SYNC_E2E_STEPS"].split(",").map(Number));

if (to < from) test.skip("the hard life (SYNC_E2E_PAIRS)", () => undefined);
for (let seed = from; seed <= to; seed += 1) {
  test(`the hard life, seed ${String(seed)}`, { timeout: 120_000 }, async () => {
    let roll = dice(seed * 7919);
    const one = <T,>(xs: readonly T[]): T | undefined => xs[Math.floor(roll() * xs.length)];
    const done: string[] = [];
    const w = await World.open(`pairs${String(seed)}`);
    try {
      const ann = w.person("ann@example.com");
      const machines = [await ann.computer("laptop"), await ann.computer("desk")];
      if (roll() < 0.5) machines.push(await ann.computer("den"));
      const places: Place[] = [...machines, ann.online];
      if (process.env["SYNC_E2E_MILD"] === undefined)
        for (const m of machines) {
          const how = roll();
          m.skew = how < 0.35 ? 0 : how < 0.8 ? Math.round((roll() - 0.5) * 50 * MINUTE) : Math.round((roll() - 0.5) * 6 * DAY);
          if (m.skew !== 0) done.push(`${m.name}'s clock is wrong by ${String(Math.round(m.skew / MINUTE))} minutes`);
        }
      /** Every wording of each thing. */
      const wordings = new Map<string, string[]>(THINGS.map((t) => [t, []]));
      const short = new Map<string, string>();
      let n = 0;
      const add = (thing: string, id: string): string => {
        if (!wordings.get(thing)!.includes(id)) wordings.get(thing)!.push(id);
        if (!short.has(id)) short.set(id, `${thing}${String(wordings.get(thing)!.length)}`);
        return short.get(id)!;
      };
      const fuller = seed >= FULLER;
      const words = (thing: string): string => {
        const [where, no] = [one(WHERE)!, `n${String((n += 1)).padStart(3, "0")}`];
        // In the fuller life no two share six words in a row: that many are a quote to an erase, and it would redact a
        // night that told of the other one.
        return seed < FULLER ? `The ${thing} from Odile is ${where}, as note ${no} of hers has it.` : `Odile ${no} put the ${thing} ${no} ${where}, ${no} as she has it.`;
      };
      const titled = (thing: string, at: number): { title?: string; tags?: string[] } => (!fuller || dice(seed * 2_750_159 + at)() < 0.4 ? {} : { title: `The ${thing} note of entry t${String(at + 10).padStart(3, "0")}`, tags: [`tag${String(at + 10)}`] });
      for (const [i, t] of THINGS.entries()) add(t, await save(places[i % places.length]!, words(t), titled(t, i)));
      for (const m of machines) await m.syncOn();
      await level(...machines);
      const off = new Set<Machine>();
      let joined: Machine | null = null as Machine | null;
      const taken = new Map<string, number>();
      const spent = (pair: string): boolean => {
        const so = taken.get(pair) ?? 0;
        taken.set(pair, so + 1);
        return so >= TAKE_BACKS;
      };

      /** Those of a thing that this place has, standing so. */
      const here = async (p: Place, thing: string, ...is: string[]): Promise<string[]> => {
        const out: string[] = [];
        for (const id of wordings.get(thing)!) if (is.includes((await standing(p, id)).is)) out.push(id);
        return out;
      };
      const since = new Map<Machine, number>();
      const away = new Set<Machine>();
      for (let i = 0; i < 110; i += 1) {
        // Each step rolls its own, so that a failure can be tried again with fewer.
        if (only !== undefined && !only.has(i)) continue;
        roll = dice(seed * 7919 + (i + 1) * 104_729);
        const p = one(places)!;
        const m = one(machines)!;
        const thing = one(THINGS)!;
        const what = roll();
        if (what < 0.2) {
          const old = one(await here(p, thing, "live"));
          if (old === undefined) continue;
          const how = one(["changed", "corrected", "open"])!;
          const made = add(thing, await save(p, words(thing), { ...titled(thing, 10 + i), updates: old, how }));
          done.push(`${String(i)}. ${p.name}: ${made} replaces ${short.get(old)!} (${how})`);
        } else if (what < 0.42) {
          const two = await here(p, thing, "live", "put away");
          const holds = one(two);
          const over = one(two.filter((x) => x !== holds));
          if (holds === undefined || over === undefined) continue;
          const how = one(["changed", "corrected", "corrected", "open"])!;
          // In the fuller life every other reason quotes a third memory, which may be deleted later.
          const q = dice(seed * 3571 + (i + 1) * 32_452_843);
          const third = fuller && q() < 0.5 ? [...short.keys()].filter((x) => x !== holds && x !== over)[Math.floor(q() * (short.size - 2))] : undefined;
          const quote = third === undefined ? null : (await standing(p, third)).text;
          const why = quote === null ? `as step ${String(i)} has it` : `since ${quote}`;
          const typed = p instanceof Machine && roll() < 0.8;
          let said: string;
          // Somebody settled it before: taken back first, as the answer then says to.
          const before = typed ? await p.look((s) => s.contradictionBetween(holds, over)) : undefined;
          if (before?.state === "settled") {
            if (spent(before.id)) continue;
            await (p as Machine).cli(["settle", "--undo", before.id]);
            done.push(`${String(i)}. ${p.name}: takes back ${short.get(before.a)!}/${short.get(before.b)!}, to settle it anew`);
          }
          if (typed) {
            const out = await (p as Machine).cli(["settle", "--holds", holds, "--against", over, "--how", how, "--why", why]);
            said = out.code === 0 ? "" : `, refused: ${out.text.slice(0, 120)}`;
          } else {
            await p.tool("recall", { ids: [holds, over] });
            const out = await p.tool("remember", { settle: { holds, over, how, why } });
            const s = (out["settle"] ?? out["settled"] ?? out) as Said;
            said = s["ok"] === true || s["settled"] === true ? "" : ` -> ${JSON.stringify(s).slice(0, 120)}`;
          }
          done.push(`${String(i)}. ${p.name}${typed ? " (typed)" : ""}: ${short.get(holds)!} holds over ${short.get(over)!} (${how})${quote === null ? "" : `, quoting ${short.get(third!)!}`}${said}`);
        } else if (what < 0.56) {
          const ids = wordings.get(thing)!;
          const pair = await m.look((s) => s.contradictions({ state: "settled" }).filter((c) => ids.includes(c.a) && ids.includes(c.b)).map((c) => ({ id: c.id, a: c.a, b: c.b })));
          const c = one(pair);
          if (c === undefined || spent(c.id)) continue;
          const out = await m.cli(["settle", "--undo", c.id]);
          done.push(`${String(i)}. ${m.name}: takes back ${short.get(c.a)!}/${short.get(c.b)!}${out.code === 0 ? "" : `, refused: ${out.text.slice(0, 120)}`}`);
        } else if (what < 0.64) {
          const id = one(await here(p, thing, "live"));
          if (id === undefined || wordings.get(thing)!.length < 2) continue;
          await forget(p, id);
          done.push(`${String(i)}. ${p.name}: deletes ${short.get(id)!}`);
        } else if (what < 0.72) {
          const id = one(await here(p, thing, "deleted"));
          if (id === undefined) continue;
          const out = await undo(p, id);
          done.push(`${String(i)}. ${p.name}: takes the delete of ${short.get(id)!} back${out?.["ok"] === true ? "" : ` -> ${String(out?.["reason"])}`}`);
        } else if (what < 0.77) {
          const id = one(await here(p, thing, "live"));
          if (id === undefined) continue;
          await feel(p, id, one(["glad", "sad", "calm"])!, `what step${String(i)} brought back`);
          done.push(`${String(i)}. ${p.name}: feels something about ${short.get(id)!}`);
        } else if (what < 0.83) {
          m.offline = !m.offline;
          if (m.offline) since.set(m, time.now());
          else if (time.now() - since.get(m)! > AWAY) away.add(m);
          done.push(`${String(i)}. ${m.name} goes ${m.offline ? "offline" : "online"}`);
        } else if (what < 0.89) {
          if (m.offline) continue;
          if (off.delete(m)) await m.syncOn();
          else {
            await m.syncOff();
            off.add(m);
          }
          done.push(`${String(i)}. ${m.name}: sync ${off.has(m) ? "off" : "on"}`);
        } else {
          await m.worker();
          done.push(`${String(i)}. ${m.name}'s worker runs`);
        }
        // Dice of their own: the life is the same with and without.
        const fate = dice(seed * 6151 + (i + 1) * 15_485_863);
        if (KILLS && fate() < 0.25) {
          const x = machines[Math.floor(fate() * machines.length)]!;
          const at = fate() < 0.6 ? { ms: Math.floor(fate() * 160) } : { path: fate() < 0.6 ? "/sync/append" : "/sync/read", when: fate() < 0.5 ? ("before" as const) : ("after" as const), nth: fate() < 0.7 ? 1 : 2 };
          const died = await x.workerKilledIfIn(at);
          done.push(`${String(i)}. ${x.name}'s worker ${died ? "is killed" : "was done before its death"}: ${JSON.stringify(at)}`);
          if (fate() < 0.5) await w.pass(4 * MINUTE);
        }
        if (fuller) {
          const luck = dice(seed * 7_368_787 + (i + 1) * 86_028_121);
          const what = luck();
          const x = machines[Math.floor(luck() * machines.length)]!;
          const on = !x.offline && !off.has(x);
          if (what < 0.16 && on) {
            const known: string[] = [];
            for (const id of short.keys()) if (["live", "put away"].includes((await standing(x, id)).is)) known.push(id);
            const ids = [...new Set([0, 1].map(() => known[Math.floor(luck() * known.length)]!))].slice(0, luck() < 0.5 ? 1 : 2);
            const o = { cite: luck() < 0.5, gist: luck() < 0.3 };
            if (ids.length > 0 && ids[0] !== undefined && (await nightQuoting(x, ids, o))) done.push(`${String(i)}. ${x.name}: a night tells ${ids.map((id) => short.get(id)!).join(" and ")} word for word ${JSON.stringify(o)}`);
          } else if (what < 0.19) {
            // Under two ids: each has saved it before it could hear of the other's.
            const y = machines[(machines.indexOf(x) + 1 + Math.floor(luck() * (machines.length - 1))) % machines.length]!;
            const t = THINGS[Math.floor(luck() * THINGS.length)]!;
            const text = words(t);
            const was = [x.offline, y.offline];
            x.offline = true;
            y.offline = true;
            const ids = [await save(x, text), await save(y, text)];
            [x.offline, y.offline] = was as [boolean, boolean];
            done.push(`${String(i)}. ${x.name} and ${y.name} save the same words, as ${ids.map((id) => add(t, id)).join(" and ")}`);
          } else if (what < 0.22 && on) {
            const all: string[] = [];
            for (const y of machines) if (y !== x) for (const id of short.keys()) if ((await standing(x, id)).is === "never here" && (await standing(y, id)).text !== null) all.push(id);
            const id = all[Math.floor(luck() * all.length)];
            const mine = (await Promise.all([...short.keys()].map(async (k) => ((await standing(x, k)).is === "live" ? [k] : [])))).flat()[0];
            const said = id === undefined ? undefined : (await Promise.all(machines.map((y) => standing(y, id)))).find((z) => z.text !== null)?.text;
            if (mine !== undefined && typeof said === "string" && (await nightQuoting(x, [mine], { cite: true, heard: [said] }))) done.push(`${String(i)}. ${x.name}: a night tells ${short.get(id!)!}, which is no memory there`);
          } else if (what < 0.28) {
            const entry = await x.look((s) => s.list({ type: "memory", archived: false }).find((id) => s.holdState(id) === null && s.row(id)?.superseded_by === null && /What stays with me/.test(s.row(id)?.body ?? "")));
            if (entry !== undefined) {
              await correct(x, entry, `I see that night otherwise now, as of step ${String(i)}.`, "changed");
              done.push(`${String(i)}. ${x.name}: tells its reflection ${entry} anew`);
            }
          } else if (i >= 45 && joined === null && what > 0.9) {
            joined = await ann.computer("mini");
            add(THINGS[0]!, await save(joined, words(THINGS[0]!), titled(THINGS[0]!, 500)));
            await joined.syncOn();
            machines.push(joined);
            places.splice(places.length - 1, 0, joined);
            done.push(`${String(i)}. a new computer joins`);
          }
          if (i % 12 === 11) {
            const now = machines.filter((m) => !m.offline && !off.has(m));
            for (let k = 0; k < 2; k += 1) {
              for (const m of now) await m.worker();
              await w.pass(MINUTE);
            }
            await w.nothingOfErased(now);
          }
        }
        const days = roll() < (fuller ? 0.1 : 0.06) ? 2 * DAY : 0;
        if (days > 0) done.push(`${String(i)}. two days pass`);
        await w.pass(days + Math.floor(roll() * roll() * 4 * HOUR));
      }

      done.push("everyone hears everyone");
      for (const m of machines) {
        if (m.offline && time.now() - (since.get(m) ?? time.now()) > AWAY) away.add(m);
        m.offline = false;
        // A sign-in ends by itself 30 days after its last renewal (`REFRESH_TTL_S`), and the command says so.
        // K-12, until it is fixed: one killed as its sign-in was renewed, and not back within minutes, has to sign in again.
        if (KILLS) await m.worker();
        if (away.has(m) && !off.has(m)) await m.cli(["sync", "--now"]);
        const lost = (KILLS || away.has(m)) && !off.has(m) && /isn't signed in/.test((await m.cli(["sync"])).text);
        if (lost) done.push(`${m.name} signs in again (${away.has(m) ? "weeks away" : "K-12"})`);
        if (off.has(m) || lost) await m.syncOn();
      }
      await level(...machines);
      // Past every delete's day, by the slowest clock too.
      for (let d = 0; d < 5; d += 1) {
        await w.pass(30 * HOUR);
        for (const m of machines) await m.worker();
      }
      await level(...machines);
      // Taken back with sync off once the others had erased it: it is on that computer alone, as she was told there
      // (K-7). Here she deletes it, and then all is the same again.
      let alone = 0;
      for (const m of machines) for (const id of await onlyHere(m)) w.alone.add(id);
      for (const m of machines)
        for (const [id, name] of short) {
          if ((await m.look((s) => s.syncRead((t) => t.whyHere(t.here(id))))) !== "erased-elsewhere-and-back-here") continue;
          // Somebody took the delete back late on two computers: each has it for itself.
          const alsoThere = await Promise.all(places.map(async (p) => await p.look((s) => s.syncRead((t) => t.whyHere(t.here(id))) === "erased-elsewhere-and-back-here")));
          for (const [i, p] of places.entries()) if (!alsoThere[i]) assert.match((await standing(p, id)).is, /erased|never here/, `${name} is on ${m.name} alone, and on ${p.name}`);
          const is = (await standing(m, id)).is;
          done.push(`at the end ${name} is on ${m.name} alone (${is})`);
          if (is !== "deleted" && is !== "erased") await forget(m, id);
          alone += 1;
        }
      if (alone > 0)
        for (let d = 0; d < 2; d += 1) {
          await w.pass(30 * HOUR);
          for (const m of machines) await m.worker();
        }

      const stand = async (p: Place): Promise<Record<string, string>> => {
        const out: Record<string, string> = {};
        for (const [id, name] of short) {
          const { is } = await standing(p, id);
          out[name] = is;
        }
        return out;
      };
      // The same words said on two computers are one memory with two ids, and each place calls it by the one it likes.
      const first1 = new Map([...short.keys()].map((id) => [id, id]));
      const root = (id: string): string => (first1.get(id) === id || !first1.has(id) ? id : root(first1.get(id)!));
      for (const p of places)
        for (const names of await p.look((s) => [...short.keys()].map((id) => [id, ...(s.syncRead((t) => [t.here(id), ...t.otherNames(t.here(id))]) ?? [])].filter((x) => short.has(x)))))
          for (const x of names) {
            const [a, b] = [root(names[0]!), root(x)].sort((q, r) => [...short.keys()].indexOf(q) - [...short.keys()].indexOf(r)) as [string, string];
            first1.set(b, a);
          }
      const called = (id: string): string => short.get(root(id)) ?? id;
      const pairs = async (p: Place): Promise<readonly string[]> =>
        (await p.look((s) => s.contradictions({ limit: 100_000 }).map((c) => ({ two: [c.a, c.b].map((x) => s.syncRead((t) => t.here(x)) ?? x), how: c.state === "settled" ? `${c.how ?? ""} ${c.holds === null ? "" : `${short.has(c.holds) ? called(c.holds) : "?"} holds`}` : c.state }))))
          // One taken back is as none.
          .filter((c) => c.how !== "withdrawn" && c.two.every((x) => short.has(x)) && called(c.two[0]!) !== called(c.two[1]!))
          .map((c) => `${c.two.map(called).sort().join("/")} ${c.how}`)
          .sort();
      const [first, ...rest] = places as [Place, ...Place[]];
      const wrong: string[] = [];
      const say = async (what: string, f: () => Promise<void>): Promise<void> => {
        try {
          await f();
        } catch (err) {
          wrong.push(`${what}: ${err instanceof Error ? err.message.replace(/\n\n/g, "\n").slice(0, 900) : String(err)}`);
        }
      };
      const gone = (x: string): string => (x === "never here" ? "erased" : x);
      const a = await stand(first);
      for (const p of rest) {
        const b = await stand(p);
        // Gone before it got there is as erased there; in recall here and never there is a memory that got lost.
        for (const k of Object.keys(a)) if (gone(a[k]!) !== gone(b[k]!)) wrong.push(`${[a[k], b[k]].includes("never here") ? "LOST" : "STANDS"} ${k}: ${first.name} ${a[k]!}, ${p.name} ${b[k]!}`);
      }
      // With one of the two erased there is no pair to show anybody.
      const whole = (x: string): boolean => x.split(" ")[0]!.split("/").every((n) => gone(a[n]!) !== "erased");
      const pa = (await pairs(first)).filter(whole);
      for (const p of rest) {
        const pb = (await pairs(p)).filter(whole);
        for (const x of pa) if (!pb.includes(x)) wrong.push(`PAIR only ${first.name}, not ${p.name}: ${x}`);
        for (const x of pb) if (!pa.includes(x)) wrong.push(`PAIR only ${p.name}, not ${first.name}: ${x}`);
      }
      if (!wrong.some((x) => /^(?:STANDS|LOST)/.test(x))) await say("ALIKE", async () => await alike(...places));
      // Refused since its memory is erased, or was when this came: nothing to do, and nobody is told (`adapters/sync/state.ts`).
      for (const p of places) await say("LEFT", async () => await settled(p, ["undone", "erased", "too-late"]));
      await say("ERASED", async () => await w.nothingOfErased());
      if (process.env["SYNC_E2E_TOLD"] !== undefined) console.log(`seed ${String(seed)}:\n  ${done.join("\n  ")}`);
      assert.deepEqual(wrong, [], wrong.join("\n"));
    } catch (err) {
      if (err instanceof Error) err.message = `seed ${String(seed)}:\n  ${done.join("\n  ")}\n${err.message}`;
      throw err;
    } finally {
      await w.close();
    }
  });
}
