#!/usr/bin/env bun
/**
 * FIRST-CHAT TRIAL: the memory's claude.ai tools over stdio, for a stand-in of
 * a newcomer's first chat. Opened as hosted opens a new account's store
 * (`startNewStore`: starter notes, first meeting not started), on a temp store.
 *
 * Two things Claude Code shows a model and claude.ai doesn't are taken out:
 * the server's `instructions` and the `anthropic/alwaysLoad` flag
 * (anthropics/claude-ai-mcp issues 93 and 1105).
 */
import { spawn } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";

import { startNewStore } from "../../../hosted/src/tenants.js";
import { openEmbedder } from "../../../src/adapters/claude-code/index.js";
import { CLAUDE_AI_HOST } from "../../../src/adapters/hosts.js";
import { openServer } from "../../../src/adapters/mcp/index.js";
import { liveStoreRefusal } from "../../../src/adapters/remote/bin/serve-http.js";
import { scriptArgs } from "../../../src/adapters/runtime.js";
import { WORKER_RUNNER_PATH } from "../../../src/adapters/spawn.js";
import { UPDATE_CHECK_ENV } from "../../../src/adapters/update-check.js";
import { VARIANTS } from "./variants.js";

const dir = resolve(process.env["TRIAL_DIR"] ?? "");
const variant = VARIANTS[process.env["TRIAL_VARIANT"] ?? ""];
if (!process.env["TRIAL_DIR"] || variant === undefined) throw new Error("TRIAL_DIR and TRIAL_VARIANT are required");
if (liveStoreRefusal(dir) !== null || !dir.includes("/first-chat-run/")) throw new Error("refused: not a trial store");
const storeDir = join(dir, "store");
const fresh = !existsSync(storeDir);
mkdirSync(storeDir, { recursive: true, mode: 0o700 });
const configPath = join(dir, "config.json");
const config = { dataDir: storeDir, updateCheck: false, snapshots: { daily: false }, sameLinks: "off" as const };
writeFileSync(configPath, JSON.stringify(config));
const server = openServer({
  dir: storeDir,
  host: CLAUDE_AI_HOST,
  env: {},
  scopesFile: join(dir, "scopes.json"),
  embedder: openEmbedder({ embedder: { enabled: true } }),
  manifestVersion: () => null,
  toldSurface: "hosted",
  sameLinks: "off",
  lifecycle: {
    config,
    configPath,
    command: process.execPath,
    args: scriptArgs(WORKER_RUNNER_PATH),
    // The background worker a wake starts, as hosted's does: detached, on this store only.
    spawner: (plan) => {
      const child = spawn(plan.command, [...plan.args], { env: { ...plan.env, COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1", [UPDATE_CHECK_ENV]: "off" }, detached: true, stdio: "ignore" });
      child.unref();
      return { pid: child.pid };
    },
  },
});
if (fresh) startNewStore(server);

const toServed = variant.names;
const toProduct = Object.fromEntries(Object.entries(toServed).map(([a, b]) => [b, a]));
/** The words name tools as `x` or "the x tool": rename those only. */
function renameIn(text: string): string {
  let out = text;
  for (const [from, to] of Object.entries(toServed)) {
    out = out.replaceAll(`\`${from}\``, `\`${to}\``).replace(new RegExp(`\\b${from} tool\\b`, "g"), `${to} tool`).replace(new RegExp(`\\b${from} with\\b`, "g"), `${to} with`);
  }
  return out;
}
const log = (row: object): void => appendFileSync(join(dir, "calls.jsonl"), `${JSON.stringify(row)}\n`);

for await (const line of createInterface({ input: process.stdin })) {
  if (line.trim() === "") continue;
  const req = JSON.parse(line) as { id?: number; method: string; params?: Record<string, any> };
  const asked = req.params?.["name"] as string | undefined;
  if (req.method === "tools/call" && asked !== undefined) req.params!["name"] = toProduct[asked] ?? asked;
  const res = (await server.handle(req as never)) as Record<string, any> | null | undefined;
  if (res === null || res === undefined) continue;
  if (req.method === "initialize") delete res["result"]?.["instructions"];
  if (req.method === "tools/list") {
    if (variant.only !== undefined) res["result"].tools = res["result"].tools.filter((t: { name: string }) => variant.only!.includes(t.name));
    for (const t of res["result"].tools) {
      delete t._meta;
      if (variant.upFront?.includes(t.name) === true) t._meta = { "anthropic/alwaysLoad": true };
      t.description = variant.descriptions[t.name] ?? renameIn(t.description);
      t.name = toServed[t.name] ?? t.name;
    }
  }
  if (req.method === "tools/call") {
    const name = req.params!["name"] as string;
    log({ tool: name, args: req.params!["arguments"], result: res["result"] ?? res["error"] });
    const content = res["result"]?.content;
    if (Array.isArray(content) && content[0]?.type === "text") {
      if (variant.noMeetingOffer === true) content[0].text = content[0].text.replace(/<counterparts-meet>[\s\S]*?<\/counterparts-meet>/g, "").trimEnd();
      content[0].text = (variant.results[name] ?? "") + renameIn(content[0].text);
      // claude.ai reads the text, not the structured copy.
      delete res["result"].structuredContent;
    }
  }
  process.stdout.write(`${JSON.stringify(res)}\n`);
}
server.counterpart.close();
