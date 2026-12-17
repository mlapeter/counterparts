/**
 * A RESIDENT'S WORK FILES, READ-ONLY (RES1b, 2026-12-17; decision 5 of `RES1-build.md`, scoping §5 "Hands"): a
 * per-resident folder on the volume (`<data root>/resident-work/<name>/`; for Reel, a copy of Marquee), with
 * `work_list` and `work_read` as app tools for `turn.ts#runTurn`. No folder: no tools, and nothing is said.
 *
 * SANDBOXED TO THAT FOLDER: a path is relative, with no `..`, no NUL, no symlink anywhere along it (each part is
 * looked at with `lstat`), and its real path must sit inside the folder's real path. Reads are capped
 * (`WORK_READ_CHARS` a call, with an offset to go on), a file that looks binary is refused, and a listing is capped.
 * No writes, no execution (writes later, with a quota).
 *
 * The folder is filled by the operator (`main.ts resident <name> work-in <folder>`, `copyWorkIn`): regular files and
 * folders only (symlinks and anything else left out), at most `WORK_QUOTA_BYTES` in all.
 */
import { cpSync, existsSync, lstatSync, mkdirSync, openSync, readSync, closeSync, readdirSync, realpathSync, renameSync, rmSync, statSync } from "node:fs";
import { isAbsolute, join, relative, sep } from "node:path";

import type { AppTool } from "./turn.js";

/** Characters a `work_read` gives in one call. */
export const WORK_READ_CHARS = 48_000;
/** Entries a `work_list` gives at most. */
export const WORK_LIST_MAX = 400;
/** A work folder's whole size, copied in (scoping §5: about 5 MB). */
export const WORK_QUOTA_BYTES = 5 * 1024 * 1024;
/** Files a work folder holds at most. */
export const WORK_MAX_FILES = 2000;

/** The folder that holds every resident's work folder, on the volume. */
export function residentWorkRoot(dataRoot: string): string {
  return join(dataRoot, "resident-work");
}

/** Where a resident's work folder is, under the work root. */
export function workDirOf(workRoot: string, name: string): string {
  return join(workRoot, name);
}

/** A path the model gave, refused (thrown, with words) unless it names something inside `root` with no link on the way. */
export function insideWork(root: string, rel: unknown): string {
  const p = typeof rel === "string" ? rel.trim() : "";
  if (p.includes("\0")) throw new Error("that isn't a path");
  if (isAbsolute(p) || /^[a-zA-Z]:/.test(p) || p.startsWith("~")) throw new Error("paths are relative to your work folder");
  const parts = p.split(/[\\/]+/).filter((s) => s !== "" && s !== ".");
  if (parts.some((s) => s === "..")) throw new Error("paths stay inside your work folder (no ..)");
  const realRoot = realpathSync(root);
  let at = realRoot;
  for (const part of parts) {
    at = join(at, part);
    let st;
    try {
      st = lstatSync(at);
    } catch {
      throw new Error(`no such file or folder: ${parts.join("/")}`);
    }
    if (st.isSymbolicLink()) throw new Error("links aren't followed in your work folder");
  }
  const real = realpathSync(at);
  if (real !== realRoot && !real.startsWith(realRoot + sep)) throw new Error("paths stay inside your work folder");
  return real;
}

/** The two tools over one folder. */
export function workTools(root: string): AppTool[] {
  const run = (fn: (input: Record<string, unknown>) => string): ((input: Record<string, unknown>) => string) => (input) => {
    try {
      return fn(input);
    } catch (err) {
      return `Not done: ${err instanceof Error ? err.message : String(err)}`;
    }
  };
  return [
    {
      def: {
        name: "work_list",
        description: "List the files in your work folder (a read-only copy of your work), or in one folder of it (path, relative). Each entry: its path, and its size in bytes or that it is a folder.",
        input_schema: { type: "object", properties: { path: { type: "string" } } },
      },
      run: run((input) => {
        const start = insideWork(root, input["path"] ?? "");
        if (!statSync(start).isDirectory()) throw new Error("that is a file: read it with work_read");
        const realRoot = realpathSync(root);
        const out: string[] = [];
        let more = false;
        const walk = (dir: string, depth: number): void => {
          for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
            if (out.length >= WORK_LIST_MAX) {
              more = true;
              return;
            }
            const full = join(dir, e.name);
            const rel = relative(realRoot, full).split(sep).join("/");
            if (e.isSymbolicLink()) continue;
            if (e.isDirectory()) {
              out.push(`${rel}/`);
              if (depth < 8) walk(full, depth + 1);
            } else if (e.isFile()) out.push(`${rel}  ${String(lstatSync(full).size)} bytes`);
          }
        };
        walk(start, 0);
        return out.length === 0 ? "(empty)" : `${out.join("\n")}${more ? `\n(more than ${String(WORK_LIST_MAX)} entries: list one folder at a time)` : ""}`;
      }),
    },
    {
      def: {
        name: "work_read",
        description: `Read a text file in your work folder (path, relative), ${String(WORK_READ_CHARS)} characters at a time; offset: where to start, as an earlier read said. Read-only: nothing here changes a file.`,
        input_schema: { type: "object", properties: { path: { type: "string" }, offset: { type: "integer", minimum: 0 } }, required: ["path"] },
      },
      run: run((input) => {
        const file = insideWork(root, input["path"]);
        const st = statSync(file);
        if (!st.isFile()) throw new Error("that is a folder: list it with work_list");
        const offset = typeof input["offset"] === "number" && Number.isInteger(input["offset"]) && input["offset"] > 0 ? input["offset"] : 0;
        // Read only what one answer needs (4 bytes a character at most), never the whole file.
        const fd = openSync(file, "r");
        let text: string;
        let want = 0;
        try {
          const head = Buffer.alloc(Math.min(8192, st.size));
          readSync(fd, head, 0, head.length, 0);
          if (head.includes(0)) throw new Error("that file isn't text");
          want = Math.min(st.size, (offset + WORK_READ_CHARS) * 4);
          const buf = Buffer.alloc(want);
          readSync(fd, buf, 0, want, 0);
          text = buf.toString("utf8");
        } finally {
          closeSync(fd);
        }
        const part = text.slice(offset, offset + WORK_READ_CHARS);
        const end = offset + part.length;
        const more = end < text.length || want < st.size;
        return `${part}${more ? `\n\n[cut here: read on with offset ${String(end)}]` : ""}`;
      }),
    },
  ];
}

/**
 * The operator's copy-in (`main.ts resident <name> work-in <folder>`): the folder's regular files and folders,
 * replacing whatever work folder the resident had, in one rename. Links and anything else are left out; refused (and
 * nothing changed) past `WORK_QUOTA_BYTES` or `WORK_MAX_FILES`. Returns what was copied.
 */
export function copyWorkIn(workRoot: string, name: string, from: string): { files: number; bytes: number } {
  if (!isAbsolute(from)) throw new Error("work-in takes an absolute folder path on this volume");
  const st = lstatSync(from);
  if (!st.isDirectory()) throw new Error("work-in takes a folder");
  let files = 0;
  let bytes = 0;
  const count = (dir: string): void => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, e.name);
      if (e.isDirectory()) count(full);
      else if (e.isFile()) {
        files += 1;
        bytes += lstatSync(full).size;
        if (files > WORK_MAX_FILES) throw new Error(`more than ${String(WORK_MAX_FILES)} files: refused, nothing changed`);
        if (bytes > WORK_QUOTA_BYTES) throw new Error(`more than ${String(WORK_QUOTA_BYTES / 1024 / 1024)} MB: refused, nothing changed`);
      }
    }
  };
  count(from);
  mkdirSync(workRoot, { recursive: true });
  const dest = workDirOf(workRoot, name);
  const staging = `${dest}.incoming`;
  rmSync(staging, { recursive: true, force: true });
  cpSync(from, staging, { recursive: true, dereference: false, verbatimSymlinks: true, filter: (src) => {
    const s = lstatSync(src);
    return s.isDirectory() || s.isFile();
  } });
  const old = `${dest}.old`;
  rmSync(old, { recursive: true, force: true });
  if (existsSync(dest)) renameSync(dest, old);
  renameSync(staging, dest);
  rmSync(old, { recursive: true, force: true });
  return { files, bytes };
}
