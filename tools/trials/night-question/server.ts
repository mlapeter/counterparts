#!/usr/bin/env bun
/** The memory's claude.ai tools over stdio (from ../coming-up-nag/second/server.ts, branch spike/coming-up-nag). `instructions` and the up-front flag are taken out: claude.ai shows neither. */
import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { openPerson } from "./store.js";
import type { Version } from "./store.js";

const dir = process.env["NAG_DIR"] ?? "";
const offset = Number(process.env["NAG_OFFSET_MS"]);
if (dir === "" || !Number.isFinite(offset)) throw new Error("NAG_DIR and NAG_OFFSET_MS are required");
const p = await openPerson(dir, process.env["NAG_VERSION"] as Version, offset);
for await (const line of createInterface({ input: process.stdin })) {
  if (line.trim() === "") continue;
  const req = JSON.parse(line) as { id?: number; method: string; params?: Record<string, any> };
  const res = await p.handle(req);
  if (res === null || res === undefined) continue;
  if (req.method === "initialize") delete res["result"]?.["instructions"];
  if (req.method === "tools/list") for (const t of res["result"].tools) delete t._meta;
  if (req.method === "tools/call") {
    appendFileSync(join(dir, "calls.jsonl"), `${JSON.stringify({ tool: req.params!["name"], args: req.params!["arguments"], result: res["result"] ?? res["error"] })}\n`);
    if (Array.isArray(res["result"]?.content)) delete res["result"].structuredContent;
  }
  process.stdout.write(`${JSON.stringify(res)}\n`);
}
p.close();
