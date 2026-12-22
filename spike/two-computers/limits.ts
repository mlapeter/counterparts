/** SPIKE, added after the runs: travel delay, a save whose answer is lost, two projects at one path. */
import { Rig, Session, sleep } from "./rig.js";

const rig = new Rig();
try {
  await rig.up();
  const [a, b] = [rig.computer("a"), rig.computer("b")];
  const s = new Session(a, rig.repo(a, "code/shop", "git@github.com:invented-shop-co/shopfront.git"), "a");
  await s.start();
  await s.tools.call("remember", { text: "Refunds over 200 euros need Oleander's approval before they are paid out." });
  rig.proxy.rttMs = 300;
  const ms: number[] = [];
  let answered = 0;
  for (let i = 0; i < 20; i++) {
    const r = await s.prompt(`Refund question ${String(i)}: who approves a refund of ${String(201 + i)} euros?`);
    ms.push(Math.round(r.ms));
    if (r.out.length > 0) answered += 1;
  }
  console.log("300 ms delay:", JSON.stringify({ answered, of: 20, sorted: ms.sort((x, y) => x - y) }));
  rig.proxy.rttMs = 0;
  const text = "The summer sale starts on the 9th of June, says Bartholomew.";
  // A new session, so its tool server opens its connection with the fault on.
  const s2 = new Session(a, s.folder, "a2");
  rig.proxy.mode = "swallow";
  const t0 = performance.now();
  const lost = await s2.tools.call("remember", { text });
  const took = Math.round(performance.now() - t0);
  rig.proxy.mode = "ok";
  const retry = await s2.tools.call("remember", { text });
  const found = (await s.tools.call("recall", { question: "When does the summer sale start?", mode: "facts" })).text;
  console.log("lost save:", JSON.stringify({ error: lost.error, said: lost.text, took, retry: retry.text.slice(0, 300), copies: [...new Set(found.match(/mem_[a-z0-9]+/g) ?? [])].length }));
  // Two projects with no git address at the very same path, as two computers with one user name would have.
  const path = rig.repo(a, "code/notes", null);
  const one = new Session(a, path, "a-notes");
  await one.start();
  await one.tools.call("session_end", { session: one.id, memories: [{ content: "The garden plan has four beds." }], handoff: "next: order the Foxglove seeds" });
  await one.end();
  await sleep(4_000);
  const two = new Session({ ...b }, path, "b-notes");
  console.log("another project at the same path, no git address: B is given A's note:", (await two.start()).out.includes("Foxglove"));
  await two.end();
  rig.repo(a, "code/notes", "git@github.com:invented-other/garden.git");
  const three = new Session({ ...b }, path, "b-notes2");
  console.log("the same, with its own git address: B is given A's note:", (await three.start()).out.includes("Foxglove"));
  for (const x of [s, s2, two, three]) x.tools.close();
} finally {
  await rig.down();
  rig.proxy.stop();
}
process.exit(0);
