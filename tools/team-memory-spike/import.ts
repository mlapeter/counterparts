#!/usr/bin/env bun
/** SPIKE: put a project's entries into a temp store through `remember`. bun import.ts <store> <scope> <entries.json> [question] */
import { mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { openEmbedder } from "../../src/adapters/claude-code/index.js";
import { McpServer } from "../../src/adapters/mcp/index.js";
import { Counterpart } from "../../src/core/counterpart.js";

const [d, scope, file, question] = process.argv.slice(2);
if (!d || !scope || !file) throw new Error("store, scope, entries");
const dir = resolve(d);
if ([".counterparts", ".bansai", ".claude-engram"].some((n) => dir.startsWith(join(homedir(), n)))) throw new Error("name a temp store");
const embedder = openEmbedder({ embedder: { enabled: true } });
if (embedder === null) throw new Error("no embedder");
mkdirSync(dir, { recursive: true });
const c = Counterpart.open({ dir, budgetBytes: 9000, identity: { name: "the team" }, embed: embedder.embed });
const s = new McpServer({ counterpart: c, session: "team-import", scope, env: {}, embedder });
if (question === "--close") { // end the import session, so the opening page is composed
  const date = new Date().toLocaleDateString("en-CA");
  await c.sessionEnd({ date, at: date, budgetBytes: 9000 });
  console.log(JSON.stringify(c.wake(9000).text ?? "").replaceAll("\\n", "\n"));
} else if (question) {
  console.log(((await s.call("recall", { question, mode: "facts" })).structuredContent as { answer?: string }).answer);
} else {
  const refused: string[] = [];
  let n = 0;
  for (const e of JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>[]) {
    const r = await s.call("remember", { session: "team-import", about: "work", saidBy: "inferred", ...e });
    if (/mem_[A-Za-z0-9]/.test(JSON.stringify(r.structuredContent)) && r.isError !== true) n++;
    else refused.push(JSON.stringify(r.structuredContent).slice(0, 200));
  }
  console.log(JSON.stringify({ kept: n, refused: refused.length, first: refused.slice(0, 5) }));
}
c.close();
