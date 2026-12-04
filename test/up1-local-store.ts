/**
 * A local store for the UP1 tests: two memories (one in a folder) and a
 * session's recall state, made through the MCP server's own `remember`.
 * Hermetic: the caller names a temp dir.
 */
import { Database } from "bun:sqlite";
import { join } from "node:path";

import { DEFAULT_HOST } from "../src/adapters/hosts.js";
import { openServer } from "../src/adapters/mcp/index.js";
import type { SpawnPlan } from "../src/adapters/spawn.js";

export async function localStore(dir: string): Promise<{ heron: string; kiln: string }> {
  const server = openServer({ dir, host: DEFAULT_HOST, env: {}, lifecycle: { spawner: (_p: SpawnPlan) => ({ pid: 4242 }) }, manifestVersion: () => null });
  let heron = "";
  let kiln = "";
  try {
    const a = await server.call("remember", { session: "s1", title: "Heron by the mill pond", text: "The heron nests by the mill pond every April." });
    heron = String((a.structuredContent as Record<string, unknown>)["id"]);
    const b = await server.call("remember", { session: "s1", title: "The kiln project", text: "The pottery kiln build uses firebrick from the old mill." });
    kiln = String((b.structuredContent as Record<string, unknown>)["id"]);
  } finally {
    server.counterpart.close();
  }
  const db = new Database(join(dir, "counterparts.sqlite"));
  try {
    db.run("INSERT INTO folder_projects (folder, project_id, via, created_at) VALUES (?, ?, ?, ?)", ["/work/kiln", "proj-kiln", "test", Date.now()]);
    db.run("UPDATE memories SET origin_scope = ? WHERE id = ?", ["/work/kiln", kiln]);
    db.run("INSERT INTO gate_session (session_id, kind, ref, turn, value, last_day) VALUES (?, ?, ?, ?, ?, ?)", ["s1", "cues", "t1", 1, "heron mill pond", 0]);
  } finally {
    db.close();
  }
  return { heron, kiln };
}
