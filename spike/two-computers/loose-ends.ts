/** SPIKE: what the two runs left open. The full skip after a tripped breaker; the fact one question missed. */
import { Rig, Session, sleep } from "./rig.js";

const rig = new Rig();
try {
  await rig.up();
  const a = rig.computer("a");
  const s = new Session(a, rig.repo(a, "code/shop", "git@github.com:invented-shop-co/shopfront.git"), "a");
  await s.start();
  await s.tools.call("remember", { text: "The shop's product images live in a bucket named Quillfeather, resized at upload." });
  await s.tools.call("remember", { text: "Robin wants commit messages short: one line, no emoji, starting with a verb.", about: "owner" });
  for (const q of ["Write the commit messages for this work.", "How does Robin want commit messages written?"]) {
    console.log(`recall "${q}" finds it:`, (await s.tools.call("recall", { question: q, mode: "facts" })).text.includes("emoji"));
  }
  await rig.down("SIGKILL");
  await s.prompt("one");
  await s.prompt("two");
  const tripped = performance.now();
  await rig.up();
  for (;;) {
    const f = new Session(a, s.folder, "a-back");
    f.tools.close();
    const r = await f.prompt("Where do the shop's product images live?");
    if (r.out.includes("Quillfeather")) break;
    if (performance.now() - tripped > 60_000) throw new Error("never came back");
    await sleep(500);
  }
  console.log("server back at once, breaker tripped: memories back after ms", Math.round(performance.now() - tripped));
  s.tools.close();
} finally {
  await rig.down();
  rig.proxy.stop();
}
process.exit(0);
