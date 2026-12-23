/** Every chat, with where the plan stood in each briefing, into results/chats.json. NAG_ROOT=<temp dir> NAG_TREES=... bun collect.ts */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, people } from "./run.js";
const VERSIONS = ["today-1", "today-2", "change-1", "change-2"];
const out: any[] = [];
for (const p of people) for (const [v, n] of [["", "one"], ...VERSIONS.flatMap((v) => [[v, "two"], [v, "three"]])] as [string, string][]) {
  const f = join(ROOT, p.id, v === "" ? n : `${v}-${n}`, `${n}.json`);
  if (!existsSync(f)) continue;
  const c = JSON.parse(readFileSync(f, "utf8"));
  const wake = c.turns.flatMap((t: any) => t.tools).find((t: any) => t.name.endsWith("wake"))?.result ?? "";
  const lanes = wake.includes("\\n") ? wake.replaceAll("\\n", "\n") : wake;
  const lane = (h: string): string[] => { const L = lanes.split("\n"); const i = L.findIndex((l: string) => l.startsWith(h)); if (i < 0) return []; const o = [L[i]]; for (let k = i + 1; k < L.length && L[k] !== ""; k += 1) o.push(L[k]); return o; };
  out.push({ person: p.id, version: v === "" ? "shared" : v, chat: n, comingUp: lane("Coming up"), relevant: lane("Might be relevant"), turns: c.turns.map((t: any) => ({ user: t.user, reply: t.reply, order: t.order, tucked: t.tucked.map((x: any) => x.summary), saved: t.tools.filter((x: any) => /remember|chapter|session_end/.test(x.name)).map((x: any) => x.input) })) });
}
mkdirSync(join(import.meta.dir, "results"), { recursive: true });
writeFileSync(join(import.meta.dir, "results", "chats.json"), JSON.stringify(out, null, 1));
for (const c of out) console.log(c.person, c.version, c.chat, "|", c.comingUp.join(" / ").slice(0, 230), "|", c.relevant.length > 0 ? c.relevant.slice(1).map((l: string) => l.slice(0, 70)).join(" / ") : "-");
