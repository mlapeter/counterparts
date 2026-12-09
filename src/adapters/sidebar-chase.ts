/**
 * THE SIDEBAR'S STATUS FILE, AS A REMOVAL FINDS IT (WS2, 2026-12-09): its
 * name, where the store points at the one last written for it, and the chase
 * that deletes it when it names a removed or held memory. Split out of
 * `sidebar-status.ts`, which reads the dashboard to write the file, so the MCP
 * server's delete can chase it without loading any of that. Node built-ins
 * only.
 */
import { existsSync, readFileSync, rmSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";

export const SIDEBAR_FILE_NAME = "sidebar.json";

/**
 * Where the store keeps the path of the status file last written for it, so a
 * removal or a fresh start finds it whatever the layout (a `dataDir` outside
 * the configuration's folder included). Host state, in `sessions/` like the
 * rest of it (`core/store/paths.ts#LAYOUT`).
 */
export function sidebarPointerPath(dataDir: string): string {
  return join(dataDir, "sessions", "sidebar-status-path");
}

/**
 * Every status file that may show this store: the one its pointer names (the
 * last one written for it, wherever the configuration is) and the one beside
 * the store's parent (the layout `install` writes: `<config dir>/store`).
 */
export function sidebarFilesFor(storeDir: string): string[] {
  const out = [join(dirname(storeDir), SIDEBAR_FILE_NAME)];
  try {
    const named = readFileSync(sidebarPointerPath(storeDir), "utf8").trim();
    if (isAbsolute(named) && named.endsWith(`/${SIDEBAR_FILE_NAME}`) && !out.includes(named)) out.push(named);
  } catch {
    // no pointer: the usual layout only
  }
  return out;
}

/**
 * A REMOVAL'S CHASE (the console's `remove`, and since WS2 a chat's delete over MCP): the status
 * file holds a few memories' words, so a memory removed must not stay
 * readable in it until the next write. Each file that may show this store
 * (`sidebarFilesFor`) is deleted when it names the id; the next writer writes
 * it again without the memory. Never throws: the answer is a surface line for
 * the removal's report, or null when there was no file to look in.
 */
export function chaseSidebarStatus(storeDir: string, id: string): { chased: boolean; line: string } | null {
  let looked = 0;
  let deleted = 0;
  const left: string[] = [];
  for (const file of sidebarFilesFor(storeDir)) {
    try {
      if (!existsSync(file)) continue;
      looked += 1;
      if (!readFileSync(file, "utf8").includes(id)) continue;
      rmSync(file, { force: true });
      deleted += 1;
    } catch {
      left.push(file);
    }
  }
  if (left.length > 0) return { chased: false, line: `sidebar status file — ${left.join(", ")} may still name it until the next write` };
  if (looked === 0) return null;
  return {
    chased: true,
    line: deleted === 0 ? "sidebar status file (0, it did not name it)" : "sidebar status file (deleted; written again without it)",
  };
}
