/** No model: what each version's briefing says a day and two days after a plan is saved. NAG_ROOT=<temp dir> bun probe.ts [prior memories] */
import { rmSync, cpSync } from "node:fs";
import { join } from "node:path";
import { openPerson } from "./store.js";
import type { Version } from "./store.js";
const root = join(process.env["NAG_ROOT"]!, "nag-run", "probe");
const n = Number(process.argv[2] ?? "0");
const DAY = 86_400_000, T0 = Date.parse("2027-02-02T10:00:00-08:00");
const at = (d: number): number => T0 + d * DAY - Date.now();
const topics = ["bees behind the shed", "a cello", "an old kettle", "a blue bicycle", "two ovens", "a chess club", "a leaky tap", "a tall fence", "a grey cat", "a pottery wheel", "a sailing course", "a rye starter", "a stamp album", "a lemon tree"];
rmSync(root, { recursive: true, force: true });
const base = join(root, "base");
for (let i = 0; i < n; i += 2) {
  const p = openPerson(base, "none", at(-21 + i));
  const s = (await p.call("wake")).out.session;
  for (const t of topics.slice(i, i + 2)) await p.call("remember", { session: s, text: `They told me about ${t} at length.`, about: "owner", saidBy: "owner" });
  await p.settle(); p.close();
}
{ const p = openPerson(base, "none", at(0)); const w = await p.call("wake"); console.log("CHAT 1\n" + w.text);
  console.log((await p.call("remember", { session: w.out.session, text: "They fly to Lisbon on 17 February for five days.", about: "owner", saidBy: "owner", eventDate: "2027-02-17", status: "planned" })).text.slice(0, 300));
  await p.call("remember", { session: w.out.session, text: "They live in a flat with a cream carpet.", about: "owner", saidBy: "owner" });
  await p.settle(); p.close(); }
for (const v of ["none", "A", "B"] as Version[]) { const d = join(root, v); cpSync(base, d, { recursive: true });
  for (const k of [1, 2]) { const p = openPerson(d, v, at(k)); console.log(`\n######## ${v} day ${k}\n` + (await p.call("wake")).text); if (k === 2) console.log("RECALL:", (await p.call("recall", { handle: "coming up" })).text.slice(0, 500)); await p.settle(); p.close(); } }
