/**
 * NIGHT-QUESTION TEST (from ../coming-up-nag/second, branch spike/coming-up-nag): one invented person's store, opened by the code of the version it is for, as hosted opens an
 * ordinary account's (hosted/src/tenants.ts), on a temp dir, at a clock this trial sets. Both products are untouched.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

/** Where the two versions' code is checked out: `today` at 7a32c4d67 (what the change is built on), `change` at this branch's own base (PLAN.md). */
const TREES = process.env["NAG_TREES"] ?? "";
if (TREES === "") throw new Error("NAG_TREES is required");
export type Version = "today" | "change";
export const ZONE = "America/Los_Angeles";

export async function openPerson(dirIn: string, version: Version, offset: number) {
  const root = version === "today" ? `${TREES}-today` : (process.env["NQ_CHANGE"] ?? `${TREES}-spike`);
  const { startNewStore } = await import(`${root}/hosted/src/tenants.ts`);
  const { openEmbedder } = await import(`${root}/src/adapters/claude-code/index.ts`);
  const { CLAUDE_AI_HOST } = await import(`${root}/src/adapters/hosts.ts`);
  const { openServer } = await import(`${root}/src/adapters/mcp/index.ts`);
  const { liveStoreRefusal } = await import(`${root}/src/adapters/remote/bin/serve-http.ts`);
  const { scriptArgs } = await import(`${root}/src/adapters/runtime.ts`);
  const { STORE_CLOCK_OFFSET_ENV, WORKER_RUNNER_PATH } = await import(`${root}/src/adapters/spawn.ts`);
  const { UPDATE_CHECK_ENV } = await import(`${root}/src/adapters/update-check.ts`);
  const { wakeBehind } = await import(`${root}/src/core/self/index.ts`);
  const dir = resolve(dirIn);
  if (liveStoreRefusal(dir) !== null || !dir.includes("/night-run/")) throw new Error("refused: not a trial store");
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
    comingUpAhead: true,
    ...(version === "today" ? {} : { settleNight: true }),
    lifecycle: {
      config,
      configPath,
      command: process.execPath,
      args: scriptArgs(WORKER_RUNNER_PATH),
      spawner: (plan: any) => {
        const child = spawn(plan.command, [...plan.args], { env: { ...plan.env, COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1", [UPDATE_CHECK_ENV]: "off", [STORE_CLOCK_OFFSET_ENV]: String(Math.round(offset)) }, detached: true, stdio: "ignore" });
        running.push(new Promise((d) => child.once("exit", d)));
        child.unref();
        return { pid: child.pid };
      },
    },
  });
  if (fresh) startNewStore(server);
  let id = 0;
  const handle = async (req: unknown): Promise<Record<string, any> | null | undefined> => {
    return (await server.handle(req as never)) as Record<string, any> | null | undefined;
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
