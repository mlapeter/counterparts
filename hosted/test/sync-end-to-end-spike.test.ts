import { test } from "node:test";
import { World, save, level, standing, forget, settled, pictured, recalled, HOUR, correct, feel } from "./sync-end-to-end-kit.js";
test("spike", async () => {
  const w = await World.open("spike"); const t0 = performance.now(); const lap = (s: string) => console.log(s, Math.round(performance.now() - t0));
  try {
    const ann = w.person("ann@example.com");
    const a = await ann.computer("laptop"), b = await ann.computer("desk"); lap("init");
    const x = await save(a, "The kiln was bought at an auction in spring.", { tags: ["pottery"], people: ["Odile"] });
    const y = await save(b, "The tide table hangs by the back door.");
    console.log(await a.syncOn()); lap("on"); await b.syncOn(); lap("on2");
    await level(a, b); lap("level");
    const z = await save(ann.online, "The ferry leaves from the east quay on Sundays."); lap("online save");
    const x2 = await correct(b, x, "The kiln was bought at an auction in autumn."); console.log(JSON.stringify(await feel(a, y, "relieved", "the sea was calm that day")).slice(0, 300));
    await level(a, b); lap("level2");
    for (const p of [a, b, ann.online]) { for (const id of [x, x2, y, z]) console.log(p.name, JSON.stringify(await standing(p, id))); await settled(p); console.log((await recalled(p, "where was the kiln bought?")).slice(0, 500)); }
    console.log(JSON.stringify(await forget(a, y)).slice(0, 600)); await level(a, b); lap("forget");
    await w.pass(25 * HOUR); await a.worker(); lap("worker"); await b.worker(); await level(a, b);
    for (const p of [a, b, ann.online]) console.log(p.name, JSON.stringify(await standing(p, y)));
    console.log(JSON.stringify(Object.keys(await pictured(a)))); console.log(JSON.stringify(await pictured(ann.online)).slice(0, 1500));
    await save(a, "A last one, before the crash."); await a.workerKilled("/sync/append", "after"); lap("killed"); await a.worker(); console.log((await a.cli(["sync"])).text);
    w.r; const n = await a.night({ dream: async (call) => console.log(JSON.stringify(await call("dream", { phase: "begin" })).slice(0, 700)) }); console.log(JSON.stringify(n)); lap("night");
  } finally { await w.close(); }
});
