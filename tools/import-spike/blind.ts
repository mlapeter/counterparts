#!/usr/bin/env bun
/**
 * SPIKE: hide which arm wrote which answer, and undo it once scored.
 *   bun blind.ts mix   <answers folder> <questions.json> <out.json> <map.json>
 *   bun blind.ts tally <scores.json> <map.json> <key.json>
 * An answers folder holds <arm>.json, {"q01": "answer", ...}. A score is
 * {"q01": {"A": {"right": 0|0.5|1, "stale": bool, "invented": bool, "leaked": bool}, ...}}.
 */
import { randomInt } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [cmd, a, b, c, d] = process.argv.slice(2) as [string, string, string, string, string];
const json = (p: string): any => JSON.parse(readFileSync(p, "utf8"));

if (cmd === "mix") {
  const arms = readdirSync(a).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5));
  const answers = Object.fromEntries(arms.map((x) => [x, json(join(a, `${x}.json`))]));
  const map: Record<string, Record<string, string>> = {};
  const out = (json(b) as { id: string; asker: string; question: string }[]).map((q) => {
    const order = [...arms];
    for (let i = order.length - 1; i > 0; i--) { const j = randomInt(i + 1); [order[i], order[j]] = [order[j]!, order[i]!]; }
    map[q.id] = Object.fromEntries(order.map((x, i) => ["ABCDEFGH"[i]!, x]));
    return { ...q, answers: Object.fromEntries(order.map((x, i) => ["ABCDEFGH"[i]!, answers[x][q.id] ?? "(no answer)"])) };
  });
  writeFileSync(c, JSON.stringify(out, null, 1));
  writeFileSync(d, JSON.stringify(map, null, 1));
} else {
  const scores = json(a); const map = json(b); const key = json(c);
  const type = Object.fromEntries((Array.isArray(key) ? key : Object.values(key)).map((k: any) => [k.id, k.type]));
  const t: Record<string, any> = {}; const by: Record<string, any> = {}; const each: Record<string, any> = {};
  for (const [q, row] of Object.entries(scores) as [string, any][]) for (const [letter, s] of Object.entries(row) as [string, any][]) {
    const arm = map[q][letter];
    const r = (t[arm] ??= { right: 0, stale: 0, invented: 0, leaked: 0 });
    r.right += s.right; for (const k of ["stale", "invented", "leaked"]) r[k] += s[k] ? 1 : 0;
    ((by[type[q]] ??= {})[arm] ??= 0); by[type[q]][arm] += s.right;
    (each[q] ??= { type: type[q] })[arm] = `${s.right}${s.stale ? " stale" : ""}${s.invented ? " invented" : ""}${s.leaked ? " LEAK" : ""}`;
  }
  console.table(t); console.table(by); console.table(each);
}
