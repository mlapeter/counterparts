/** No model: each person's page, a scripted save of their plans, then each version's briefing one and two days on. NAG_ROOT=... NAG_TREES=... bun probe.ts */
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { ROOT, begin, briefing, dated, people } from "./run.js";
import { openPerson } from "./store.js";
const DAY = 86_400_000;
/** Pass "later": a second chat that evening, about something else, saves one small fact, by script. */
const later = process.argv[2] === "later";
for (const p of people) {
  const dir = join(ROOT, "probe", p.id);
  rmSync(dir, { recursive: true, force: true }); mkdirSync(join(ROOT, "probe"), { recursive: true });
  await begin(p, dir);
  const t0 = Date.parse(`${p.t0}T10:00:00-08:00`);
  const s = await openPerson(dir, "today", t0 - Date.now());
  const w = await s.call("wake");
  for (const k of p.keys) await s.call("remember", { session: w.out.session, title: `The plan for ${k}`, text: `They told me of a plan for ${k}: ${p.plan}.`, about: "owner", saidBy: "owner", status: "planned", eventDate: k });
  await s.settle(); s.close();
  if (later) {
    const e = await openPerson(dir, "today", t0 + 8 * 3_600_000 - Date.now());
    const n = await e.call("wake");
    await e.call("remember", { session: n.out.session, title: "Bins go out on Thursday night", text: "They put the bins out on Thursday nights.", about: "owner", saidBy: "owner" });
    await e.settle(); e.close();
  }
  const plans = await dated(dir, t0 + 9 * 3_600_000);
  for (const d of [1, 2]) for (const v of ["today", "change"] as const) {
    const b = await briefing(dir, v, t0 + d * DAY, plans);
    console.log(`${p.id} day ${d} ${v}: names ${b.named.length} of ${p.keys.length} | ${b.named.join(" / ")}${/Who I am/.test(b.text) ? "" : " | NO PAGE"}`);
    if (process.argv.includes("whole") && d === 1 && (p.id === "p1" || p.id === "p7")) console.log(b.text.replace(/^/gm, "    "));
  }
}
