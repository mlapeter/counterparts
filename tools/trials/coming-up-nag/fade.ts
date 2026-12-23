/** No model: how many days today's briefing (`none`) names a plan 15 days off, with a wake every day. NAG_ROOT=<temp dir> bun fade.ts */
import { rmSync } from "node:fs"; import { join } from "node:path";
import { openPerson } from "./store.js";
const DAY = 86_400_000, T0 = Date.parse("2027-02-02T10:00:00-08:00");
for (const busy of [0, 3]) { const root = join(process.env["NAG_ROOT"]!, "nag-run", "fade" + busy); rmSync(root, { recursive: true, force: true }); let id = "";
  for (let d = 0; d <= 15; d++) { const p = openPerson(root, "none", T0 + d * DAY - Date.now()); const w = await p.call("wake"); const L = w.text.split("\n");
    console.log(`busy ${busy} day ${d}: ${L.some(l => /Ghent/.test(l)) ? "NAMED" : "-"} | ${L.filter(l => /^Coming up/.test(l)).join()}`);
    if (d === 0) await p.call("remember", { session: w.out.session, text: "They go to Ghent on 17 February for five days.", about: "owner", saidBy: "owner", eventDate: "2027-02-17", status: "planned" });
    for (let i = 0; i < busy; i++) await p.call("remember", { session: w.out.session, text: ["They keep a rota for the allotment","Their desk faces the window","They prefer the early train","They mend clocks","They dislike coriander","They sing alto","The hall is painted green"][(d*busy+i)%7] + ` (${d}-${i}).`, about: "owner", saidBy: "owner" });
    await p.settle(); p.close(); } }
