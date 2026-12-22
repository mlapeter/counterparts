/** One worker: `bun worker.ts --gen 1 --from 0 --to 50 --shard 0/3 --weeks 13 --out f.jsonl [--set m.K=V]... [--hold]`. One settings set per process. */
import { appendFileSync, writeFileSync } from "node:fs";
import { createStaticEmbedder } from "../../src/adapters/claude-code/embed-client.js";
import { loadStaticModel } from "../../src/core/embed/static.js";
import { applySettings } from "../harness/settings.js";
import { live } from "./live.js";
import { summarize } from "./score.js";
import type { Generator } from "./types.js";

for (const k of Object.keys(process.env)) if (k.startsWith("COUNTERPARTS_") && k !== "COUNTERPARTS_STATIC_WEIGHTS_DIR") delete process.env[k];
const args = process.argv.slice(2);
const opt = (k: string, d: string): string => { const i = args.indexOf(`--${k}`); return i < 0 ? d : (args[i + 1] as string); };
const sets = args.flatMap((a, i) => (a === "--set" ? [args[i + 1] as string] : []));
applySettings(sets);
const work = opt("work", "");
if (work === "") throw new Error("--work <temp dir> is required");
const generate = ((await import(opt("gen", "1") === "2" ? "./gen2/index.js" : "./gen1/index.js")) as { generate: Generator }).generate;
const model = loadStaticModel({ ...(process.env["COUNTERPARTS_STATIC_WEIGHTS_DIR"] === undefined ? {} : { dir: process.env["COUNTERPARTS_STATIC_WEIGHTS_DIR"] }) } as Parameters<typeof loadStaticModel>[0]);
const embed = createStaticEmbedder(model).embed;
const [shard, of] = opt("shard", "0/1").split("/").map(Number) as [number, number];
const out = opt("out", "");
if (out !== "") writeFileSync(out, "");
for (let i = Number(opt("from", "0")); i < Number(opt("to", "1")); i++) {
  if (i % of !== shard) continue;
  const r = await live(generate(i, Number(opt("weeks", "13"))), { workRoot: work, embed, hold: args.includes("--hold") });
  const line = JSON.stringify(summarize(r));
  if (out === "") console.log(line); else appendFileSync(out, `${line}\n`);
}
