/**
 * AN ORDER TRIED AGAIN THROUGH EVERY DOOR (`sync-orders.test.ts` found it): the command, the memory server, the background
 * worker, HTTP and the real online server, in `sync-end-to-end-kit.ts`'s world. Told step by step; it asserts nothing.
 *
 *   SYNC_ORDERS_DOORS=settle:qA.dA.A.day   each step as in `sync-orders-steps.ts`; carriers settle, page, mark, update, feeling, late, night
 */
import { test } from "node:test";

import { DAY, HOUR, MINUTE, World, filesSaying, forget, level, nightQuoting, save, standing, undo } from "./sync-end-to-end-kit.js";
import type { Machine, Place, Said } from "./sync-end-to-end-kit.js";

const WORD = "zorblat";
const SAYS = "The zorblat kettle stands behind seven copper pans on the third shelf of the boathouse.";

for (const ask of (process.env["SYNC_ORDERS_DOORS"] ?? "").split(",").filter((x) => x !== ""))
  test(ask, { timeout: 110_000 }, async () => {
    const [carrier, steps] = ask.split(":") as [string, string];
    const w = await World.open("orders");
    try {
      const ann = w.person("ann@example.com");
      const all: Record<string, Place> = { A: await ann.computer("laptop"), B: await ann.computer("desk"), O: ann.online };
      const pc = (n: string): Machine => all[n] as Machine;
      const pair = [await save(all["A"]!, "The rowing club meets on Tuesday evenings in spring."), await save(all["A"]!, "The rowing club meets on Friday mornings in spring.")];
      const marked = await save(all["A"]!, "Ines carries the spare oars down to the slipway herself.");
      for (const n of ["A", "B"]) await pc(n).syncOn();
      await level(pc("A"), pc("B"));
      const ids: string[] = [];
      const saveM = async (n: string): Promise<void> => void ids.push(await save(all[n]!, SAYS, { settles: "when it is mended", title: carrier === "update" ? "The zorblat kettle and its pans" : "Where a kettle stands", ...(carrier === "feeling" ? { feelings: [{ whose: "self", core: "happy", emotion: "proud", strength: 0.7, carriedBy: "how the zorblat lid caught the light that evening" }] } : {}) }));
      const which = async (p: Place, is: string): Promise<string> => {
        for (const id of ids) if ((await standing(p, id)).is === is) return id;
        throw new Error(`no M ${is} on ${p.name}`);
      };
      const shown = async (p: Place, see: string[], what: Said): Promise<void> => {
        if (p !== all["O"]) return await (p as Machine).session(async (call) => (await call("recall", { ids: see }), void (await call("remember", what))));
        await p.tool("recall", { ids: see });
        await p.tool("remember", what);
      };
      const tell = async (s: string): Promise<void> => {
        const at: string[] = [];
        for (const [n, p] of Object.entries(all)) {
          const rows = await p.look((x) => x.syncRead((t) => t.db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'").flatMap(({ name }) => t.db.all<Said>(`SELECT * FROM "${name}"`).flatMap((r) => Object.entries(r).filter(([, v]) => typeof v === "string" && v.includes(WORD)).map(([k]) => `${name}.${k}`)))) ?? []);
          const said = await p.look((x) => ids.map((id) => x.removalRecord(id).at(-1)?.stage ?? "-"));
          at.push(`    ${n} [${said.join()}] ${[...new Set(rows)].join(", ")}`);
        }
        console.log(`${s}\n${at.join("\n")}`);
      };
      await saveM("A");
      let quoted = "";
      for (const s of steps.split(".")) {
        const n = s.at(-1)!;
        if (s === "day") await w.pass(25 * HOUR);
        else if (s === "C") await (all["C"] = await ann.computer("attic")) && (await pc("C").syncOn());
        else if (s === "A" || s === "B" || s === "c") await pc(s === "c" ? "C" : s).worker();
        else if (s[0] === "t") await saveM(n);
        else if (s[0] === "d") await forget(all[n]!, await which(all[n]!, "live"));
        else if (s[0] === "u") await undo(all[n]!, await which(all[n]!, "deleted"));
        else if (s[0] === "-") await pc(n).syncOff();
        else if (s[0] === "+") await pc(n).syncOn();
        else if (s[0] === "h" || (s[0] === "q" && carrier === "late")) {
          const id = await which(all[n]!, "live");
          await shown(all[n]!, [id], { feelingsNow: [{ id, emotion: "glad", core: "happy", strength: 0.6, whose: "mine", carried_by: `the zorblat lid rattled on ${n} that day` }] });
        } else if (s[0] === "q") {
          const id = await which(all[n]!, "live");
          if (carrier === "night") console.log("a night:", await nightQuoting(pc(n), [id]));
          else if (carrier === "settle") await shown(all[n]!, pair, { settle: { holds: pair[0], over: pair[1], how: "corrected", why: `she told me so: ${SAYS}` } });
          else if (carrier === "mark") await shown(all[n]!, [marked], { remark: { id: marked, about: "us", why: `since ${SAYS}` } });
          else if (carrier === "page") await all[n]!.tool("self_page", { body: "## Core\n\nI keep the boat notes.", reason: `because ${SAYS}` });
          else quoted = await save(all[n]!, "It was sold to a neighbour last week, lid and all.", { updates: id, how: "changed" });
        } else if (s[0] === "r") {
          if (carrier === "mark") await shown(all[n]!, [marked], { remark: { id: marked, about: "owner", why: "seen again" } });
          else if (carrier === "page") await all[n]!.tool("self_page", { body: "## Core\n\nI keep the boat notes, tidied.", reason: "said better" });
          else if (carrier === "settle") await pc(n).cli(["settle", "--undo", (await all[n]!.look((x) => x.contradictionBetween(pair[0]!, pair[1]!)?.id))!]);
          else quoted = await save(all[n]!, `${n} sees it otherwise now, and leaves the boats alone for a month.`, { updates: quoted, how: "changed" });
        } else throw new Error(s);
        await tell(s);
      }
      const pcs = Object.entries(all).filter(([n]) => n !== "O").map(([, p]) => p as Machine);
      for (const m of pcs) if (!(await m.look((x) => x.syncRead((t) => t.on())))) await m.syncOn();
      for (const ms of [0, 25 * HOUR, 25 * HOUR, 32 * DAY, 11 * MINUTE]) {
        await w.pass(ms);
        for (const m of pcs) await m.worker();
        await level(...pcs);
      }
      await tell("the end");
      console.log("files:", filesSaying(w.root, WORD).filter((f) => !f.includes("/snapshots/")));
    } finally {
      await w.close();
    }
  });
