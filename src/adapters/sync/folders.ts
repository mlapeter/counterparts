/**
 * WHICH PROJECT A FOLDER IS, the same on every computer: the address of its git
 * remote, `github.com/owner/repo`. Read from git's own files and never by
 * running git. No path leaves this computer, and neither does a name or a
 * password written in a remote's URL.
 *
 * A folder INSIDE a repository is that repository's address and its place in
 * it (`github.com/owner/repo#packages/api`), so its handoffs are never shown in
 * the repository's top folder on another computer.
 */
import { readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

import { isHome } from "../../core/counterpart-projects.js";
import { containsSecret } from "../../core/encode/secrets.js";
import { HANDOFF_ROLE } from "../../core/handoff/index.js";
import { NO_ADDRESS, STATE } from "../../core/sync/tables.js";
import { joinFolder } from "../../core/sync/handlers/project-join.js";
import type { Store } from "../../core/store/index.js";
import type { ProjectAddress } from "../../core/sync/types.js";

/** Null: it isn't in a repository, or the repository has no remote another computer could reach. */
export function gitAddress(folder: string): ProjectAddress | null {
  if (!isAbsolute(folder)) return null;
  for (let at = resolve(folder); ; at = dirname(at)) {
    const url = remoteUrl(join(at, ".git"));
    if (url !== undefined) {
      const repo = url === null ? null : normalAddress(spelledOut(url));
      const inside = relative(at, resolve(folder)).split(sep).join("/");
      // A home folder kept in git: what lies in it are a person's folders by name, and no part of that repository.
      if (inside !== "" && isHome(at)) return null;
      return repo === null || inside === "" ? repo : `${repo}#${inside}`;
    }
    if (dirname(at) === at) return null;
  }
}

/** `git@host:owner/repo.git`, `https://user:pass@host/owner/repo` and the rest, as one address. Null for a path on a disk. */
export function normalAddress(url: string): ProjectAddress | null {
  const s = url.trim();
  const m = /^(?:https?|ssh|git|git\+ssh):\/\/(?:[^/]*@)?([^/:@]+)(?::\d+)?\/(.+)$/i.exec(s) ?? (s.includes("://") ? null : /^(?:[^@/\s]+@)?([^/:\s]{2,}):(.+)$/.exec(s));
  if (m === null) return null;
  const host = (m[1] as string).toLowerCase();
  // A raw `@` or `/` in a password puts a piece of it where the path begins; and a path on somebody's server may say who
  // they are. So may what follows a `;` (`/someone;token=…/kiln`). In doubt there is no address.
  if (/[@;]/.test(m[2] as string)) return null;
  const forge = /^(?:github|gitlab|bitbucket)\./.test(host);
  const path = (m[2] as string).replace(/[?#].*$/, "").replace(/^\/+|\/+$/g, "").replace(/\.git$/i, "");
  if (path === "" || host === "localhost" || path.startsWith(".") || /\s/.test(path) || (!forge && /(?:^|\/)(?:home|users|documents and settings|~[^/]*)(?:\/|$)/i.test(path))) return null;
  // A token may be a step of the path itself.
  if (containsSecret(path) || /(?:^|\/)(?:\w*token|auth|secret)\/|(?:^|\/)(?=\w*\d)(?=\w*[a-z])\w{32,}(?:\/|$)/i.test(path)) return null;
  // These hosts take any case for an owner and a name.
  return `${host}/${forge ? path.toLowerCase() : path}`;
}

/**
 * Without the short names this computer alone knows: git's `insteadOf` and a
 * `Host` of ssh's (`git@github-work:me/app`). Another computer has its own for
 * the same repository. Only those two words are read from the two files.
 */
function spelledOut(url: string): string {
  const home = process.env["HOME"] || homedir();
  let best = "", to = "", section: string | null = null;
  for (const line of linesOf(join(home, ".gitconfig"))) {
    const at = /^\s*\[\s*([^\s"\]]+)\s*(?:"([^"]*)")?\s*\]/.exec(line);
    if (at !== null) section = at[1]?.toLowerCase() === "url" ? (at[2] ?? null) : null;
    const short = /^\s*insteadOf\s*=\s*"?(.+?)"?\s*$/i.exec(line)?.[1];
    if (section !== null && short !== undefined && url.startsWith(short) && short.length > best.length) [best, to] = [short, section];
  }
  const full = `${to}${url.slice(best.length)}`;
  const m = /^((?:ssh:\/\/)?(?:[^@/\s]+@)?)([^/:@\s]{2,})([:/].*)$/.exec(full);
  if (m === null || (/^[a-z+]+:\/\//i.test(full) && !full.startsWith("ssh://"))) return full;
  let named: readonly string[] = [];
  for (const line of linesOf(join(home, ".ssh", "config"))) {
    const [, key = "", value = ""] = /^\s*(\w+)(?:\s+|\s*=\s*)"?(.+?)"?\s*$/.exec(line) ?? [];
    if (/^(?:host|match)$/i.test(key)) named = key.toLowerCase() === "host" ? value.split(/\s+/) : [];
    if (/^hostname$/i.test(key) && named.includes(m[2] as string) && !value.includes("%")) return `${m[1] as string}${value}${m[3] as string}`;
  }
  return full;
}
function linesOf(file: string): string[] {
  try {
    return readFileSync(file, "utf8").split("\n");
  } catch {
    return [];
  }
}

/** Undefined: no `.git` here. Null: one, with no remote. */
function remoteUrl(dotGit: string): string | null | undefined {
  let dir = dotGit;
  try {
    if (!statSync(dotGit).isDirectory()) {
      // A worktree or a submodule: a file that says where the real one is.
      const to = /^gitdir:\s*(.+)$/m.exec(readFileSync(dotGit, "utf8"))?.[1]?.trim();
      if (to === undefined) return null;
      dir = resolve(dirname(dotGit), to);
      if (basename(dirname(dir)) === "worktrees") dir = resolve(dir, readFileSync(join(dir, "commondir"), "utf8").trim());
    }
  } catch {
    return undefined;
  }
  try {
    const urls = new Map<string, string>();
    let remote: string | null = null;
    for (const line of readFileSync(join(dir, "config"), "utf8").split("\n")) {
      const section = /^\s*\[\s*([^\s"\]]+)\s*(?:"([^"]*)")?\s*\]/.exec(line);
      if (section !== null) remote = section[1]?.toLowerCase() === "remote" ? (section[2] ?? null) : null;
      const url = /^\s*url\s*=\s*(.+?)\s*$/i.exec(line)?.[1];
      if (remote !== null && url !== undefined && !urls.has(remote)) urls.set(remote, url.replace(/^"(.*)"$/, "$1"));
    }
    // `origin`, or the only one there is.
    return urls.get("origin") ?? (urls.size === 1 ? ([...urls.values()][0] ?? null) : null);
  } catch {
    return null;
  }
}

/**
 * Look at a folder somebody works in, and keep its address; true when that is news. Of two with one address, what
 * comes from elsewhere goes to the one worked in last (`handlers/birth.ts#folderOf`), so that is kept too. Only with sync
 * on. Cheap enough for a session's start: a few small files, no program run.
 */
export function noteFolder(store: Store, folder: string): boolean {
  return look(store, folder, true);
}

function look(store: Store, folder: string, worked: boolean): boolean {
  if (store.observer || !isAbsolute(folder) || store.syncRead((t) => t.on()) !== true) return false;
  const address = gitAddress(folder);
  const had = store.syncRead((t) => t.addressOf(folder));
  if (worked && had === address && address !== null) {
    const other = store.syncRead((t) => t.db.get("SELECT 1 FROM sync_folders WHERE address = ? AND folder != ? AND at >= (SELECT at FROM sync_folders WHERE folder = ?) LIMIT 1", address, folder, folder));
    if (other != null) store.syncStep((t) => t.setAddress(folder, address, store.now()), { applying: true });
  }
  // A folder that isn't here just now (an unplugged disk) keeps what was known of it.
  if (had === address || (address === null && had !== undefined)) return false;
  store.syncStep((t) => {
    t.setAddress(folder, address, store.now());
    if (address === null) return;
    joinFolder(store, t, folder, address);
    // Its handoffs stayed here for want of an address: the next round reads the rows, and they go.
    const stayed = t.db.get(`SELECT 1 FROM sync_local l JOIN memories m ON m.id = l.memory_id WHERE l.why = ? AND json_valid(m.meta) AND json_extract(m.meta, '$.scope') = ? LIMIT 1`, NO_ADDRESS, folder);
    if (stayed !== undefined && t.get(STATE.ROWS_OWED) === undefined) t.set(STATE.ROWS_OWED, "new");
  }, { applying: true });
  return address !== null;
}

/** Every folder this store already knows. When sync is turned on, before its rows are read. */
export function noteFolders(store: Store): number {
  const folders = new Set<string>(store.folderProjects().map((f) => f.folder));
  for (const id of store.list()) {
    const from = store.row(id)?.origin_scope;
    if (typeof from === "string") folders.add(from);
  }
  // A handoff's folder is in its own bag, and may be one where nothing else was ever saved.
  for (const r of store.syncRead((t) => t.db.all<{ f: unknown }>("SELECT DISTINCT json_extract(meta, '$.scope') AS f FROM memories WHERE type = 'schema' AND json_valid(meta) AND json_extract(meta, '$.role') = ?", HANDOFF_ROLE)) ?? []) if (typeof r.f === "string") folders.add(r.f);
  let n = 0;
  for (const f of folders) if (look(store, f, false)) n += 1;
  return n;
}
