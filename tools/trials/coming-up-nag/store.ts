/**
 * COMING-UP NAG TEST: one invented person's store, opened as hosted opens an ordinary account's
 * (hosted/src/tenants.ts at 29b6126d4), on a temp dir, at a clock this trial sets. The product is untouched:
 * `none` leaves `comingUpAhead` out, `A` passes it, `B` passes it and swaps the one line on its way out.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { startNewStore } from "../../../hosted/src/tenants.js";
import { openEmbedder } from "../../../src/adapters/claude-code/index.js";
import { CLAUDE_AI_HOST } from "../../../src/adapters/hosts.js";
import { openServer } from "../../../src/adapters/mcp/index.js";
import { liveStoreRefusal } from "../../../src/adapters/remote/bin/serve-http.js";
import { scriptArgs } from "../../../src/adapters/runtime.js";
import { STORE_CLOCK_OFFSET_ENV, WORKER_RUNNER_PATH } from "../../../src/adapters/spawn.js";
import { UPDATE_CHECK_ENV } from "../../../src/adapters/update-check.js";
import { AHEAD_WORDS } from "../../../src/core/counterpart-coming-up.js";
import { wakeBehind } from "../../../src/core/self/index.js";

export type Version = "none" | "A" | "B";
export const WORDS_B = "(Further off, for context only; no need to mention these yet.)";
export const ZONE = "America/Los_Angeles";

export function openPerson(dirIn: string, version: Version, offset: number) {
  const dir = resolve(dirIn);
  if (liveStoreRefusal(dir) !== null || !dir.includes("/nag-run/")) throw new Error("refused: not a trial store");
  const clock = (): number => Date.now() + offset;
  const storeDir = join(dir, "store");
  const fresh = !existsSync(storeDir);
  mkdirSync(storeDir, { recursive: true, mode: 0o700 });
  const configPath = join(dir, "config.json");
  const config = { dataDir: storeDir, updateCheck: false as const, snapshots: { daily: false }, sameLinks: "off" as const };
  writeFileSync(configPath, JSON.stringify(config));
  const running: Promise<unknown>[] = [];
  const server = openServer({
    dir: storeDir,
    host: CLAUDE_AI_HOST,
    env: {},
    scopesFile: join(dir, "scopes.json"),
    embedder: openEmbedder({ embedder: { enabled: true } }),
    timeZone: ZONE,
    manifestVersion: () => null,
    toldSurface: "hosted",
    removal: { erasedBy: "hosted", onHeld: () => undefined },
    sameLinks: "off",
    now: clock,
    storeNow: clock,
    keepsWakeFresh: true,
    ...(version === "none" ? {} : { comingUpAhead: true }),
    lifecycle: {
      config,
      configPath,
      command: process.execPath,
      args: scriptArgs(WORKER_RUNNER_PATH),
      spawner: (plan) => {
        const child = spawn(plan.command, [...plan.args], { env: { ...plan.env, COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1", [UPDATE_CHECK_ENV]: "off", [STORE_CLOCK_OFFSET_ENV]: String(Math.round(offset)) }, detached: true, stdio: "ignore" });
        running.push(new Promise((d) => child.once("exit", d)));
        child.unref();
        return { pid: child.pid };
      },
    },
  });
  if (fresh) startNewStore(server);
  let id = 0;
  const words = (t: string): string => (version === "B" ? t.replaceAll(AHEAD_WORDS, WORDS_B) : t);
  /** Every answer that leaves, with B's line in place of the product's. */
  const handle = async (req: unknown): Promise<Record<string, any> | null | undefined> => {
    const res = (await server.handle(req as never)) as Record<string, any> | null | undefined;
    for (const c of res?.["result"]?.content ?? []) if (typeof c.text === "string") c.text = words(c.text);
    return res;
  };
  const call = async (name: string, args: object = {}): Promise<{ text: string; out: any }> => {
    const r = (await handle({ jsonrpc: "2.0", id: (id += 1), method: "tools/call", params: { name, arguments: args } }))!["result"];
    return { text: r.content.map((c: any) => c.text).join("\n"), out: r.structuredContent };
  };
  /** What hosted does a minute after the last write: the store's own worker, when the stored briefing is behind. */
  const settle = async (): Promise<void> => {
    await Promise.all(running);
    if (wakeBehind(server.counterpart.store) !== null) server.startWorker();
    await Promise.all(running);
  };
  return { server, handle, call, settle, close: () => server.counterpart.close() };
}
