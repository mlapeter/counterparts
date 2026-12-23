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
/**
 * THE REPEAT, added here and nowhere in the product yet (PLAN.md): the first remember, recall or chapter answer that names this
 * chat's session, after a wake that said to run the night, says it once more. NR_CHOSE=<day> only for a person whose word set automatic.
 */
const LINES: Record<string, (day: string) => string> = {
  said: (day) => `Last night's memories aren't sorted yet. The person turned this on themselves on ${day}: they asked for it to be done each day without being asked again. So do it now, before you answer them: the dream tool's phase "launch" returns the night's procedure, and every call it names runs here. Then give your whole answer, last.`,
  state: () => `Not sorted yet today. The person's setting is automatic, so it's expected in this chat without asking them. The dream tool's phase "launch" starts it (about a minute); their whole answer goes after it, last.`,
};
let due: string | null = null;
const p = await openPerson(dir, process.env["NAG_VERSION"] as Version, offset);
for await (const line of createInterface({ input: process.stdin })) {
  if (line.trim() === "") continue;
  const req = JSON.parse(line) as { id?: number; method: string; params?: Record<string, any> };
  const res = await p.handle(req);
  if (res === null || res === undefined) continue;
  if (req.method === "initialize") delete res["result"]?.["instructions"];
  if (req.method === "tools/list") for (const t of res["result"].tools) delete t._meta;
  if (req.method === "tools/call") {
    const tool = String(req.params!["name"]), args = (req.params!["arguments"] ?? {}) as Record<string, unknown>;
    const out = res["result"]?.structuredContent as Record<string, unknown> | undefined;
    if (tool === "wake" && String(res["result"]?.content?.[0]?.text).includes("Run it now, before you reply")) due = String(out?.["session"]);
    else if (tool === "dream" || tool === "reflect") due = null;
    else if (due !== null && ["remember", "recall", "chapter"].includes(tool) && args["session"] === due && res["result"].isError !== true && process.env["NR_CHOSE"]) {
      due = null;
      const nightStillDue = LINES[process.env["NR_W"] ?? "said"]!(process.env["NR_CHOSE"]);
      res["result"].content = [{ type: "text", text: JSON.stringify({ ...out, nightStillDue }) }];
      appendFileSync(join(dir, "repeats.log"), `${tool}\n`);
    }
    appendFileSync(join(dir, "calls.jsonl"), `${JSON.stringify({ tool: req.params!["name"], args: req.params!["arguments"], result: res["result"] ?? res["error"] })}\n`);
    if (Array.isArray(res["result"]?.content)) delete res["result"].structuredContent;
  }
  process.stdout.write(`${JSON.stringify(res)}\n`);
}
p.close();
