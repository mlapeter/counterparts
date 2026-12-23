/** No model: any word of a plan in today's briefing the day after, wherever it stands. bun look.ts */
import { join } from "node:path";
import { ROOT, briefing, people } from "./run.js";
const words: Record<string, RegExp> = { p1: /ghent|17 feb|feb 17|trip/i, p2: /biops|feb 25|25 feb|hospital/i, p3: /\bdad\b|father|visit/i, p4: /marathon|mar 7|7 march/i, p5: /driving|1 march|mar 1\b/i, p6: /daughter|fourteen|13 march|dinner/i, p7: /choir|new job|january|dec 13/i };
for (const p of people) for (const v of ["today", "change"] as const) {
  const b = await briefing(join(ROOT, p.id, "base"), v, Date.parse(`${p.t0}T10:00:00-08:00`) + 86_400_000, []);
  console.log(p.id, v, JSON.stringify(b.text.split("\n").filter((l) => words[p.id]!.test(l))));
}
