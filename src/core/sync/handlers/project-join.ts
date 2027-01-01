/** A git address joined to a project's card on another computer (`project.join`): every folder here with that address, and any found later. Builder D. */
import { saying, spokenOver } from "./order.js";
import type { Store } from "../../store/index.js";
import type { Handler } from "../apply.js";
import type { SyncTables } from "../tables.js";
import type { ProjectAddress, Ref } from "../types.js";

const key = (address: ProjectAddress): string => `project.${address}`;

export const projectJoin: Handler<"project.join"> = (ctx) => {
  const { store, tables, payload: p } = ctx;
  if (spokenOver(ctx, p.address, saying("address", p.address))) return { is: "already" };
  const project = ctx.here(p.project);
  tables.set(key(p.address), p.joined ? JSON.stringify([project, p.via]) : null);
  let n = 0;
  for (const { folder } of tables.db.all<{ folder: string }>("SELECT folder FROM sync_folders WHERE address = ? ORDER BY folder", p.address)) {
    const was = store.projectOfFolder(folder)?.project_id ?? null;
    if (p.joined && was !== project) store.setFolderProject(folder, project, p.via);
    else if (!p.joined && was === project) store.clearFolderProject(folder);
    else continue;
    n += 1;
  }
  return { is: n > 0 ? "applied" : "already" };
};

/** A folder here has just been found to have this address. */
export function joinFolder(store: Store, tables: SyncTables, folder: string, address: ProjectAddress): void {
  const v = tables.get(key(address));
  if (v === undefined || store.projectOfFolder(folder) !== null) return;
  const [project, via] = JSON.parse(v) as [Ref, string];
  if (store.row(project) !== undefined) store.setFolderProject(folder, project, via);
}
