/**
 * THE SYNC TESTS ON WINDOWS (2027-01-01), a preload for `windows.yml`'s `sync` job alone.
 *
 * The tests name their folders `/work/shed`. On Windows that is no whole path: it becomes `D:\work\shed`, and the
 * settings, the fence and the project a test wrote for `/work/shed` are then about another folder. So here such a name
 * stays as it is, as on the systems it was written on. What Windows does with its own paths is not tested by these,
 * and is in `test/sync-j-computer.test.ts`, which names none.
 *
 * And a folder in the temp directory that can't be removed since a database in it is still open is left: the machine
 * is thrown away.
 */
import { mock } from "bun:test";

if (process.platform === "win32") {
  const path = { ...(await import("node:path")) };
  const fs = { ...(await import("node:fs")) };
  const { posix, win32 } = path;
  const invented = (p: unknown): p is string => typeof p === "string" && /^\/(work(\/|$)|$)/.test(p);
  const named = {
    ...path,
    resolve: (...p: string[]): string => (invented(p[0]) && !p.slice(1).some((x) => win32.isAbsolute(x)) ? posix.resolve(...p) : win32.resolve(...p)),
    join: (...p: string[]): string => (invented(p[0]) ? posix.join(...p) : win32.join(...p)),
    dirname: (p: string): string => (invented(p) ? posix.dirname(p) : win32.dirname(p)),
  };
  void mock.module("node:path", () => ({ ...named, default: named }));
  const realpathSync = Object.assign((p: string, ...rest: []): string => (invented(p) ? p : fs.realpathSync(p, ...rest)), { native: fs.realpathSync.native });
  const rmSync: typeof fs.rmSync = (p, opts) => {
    try {
      fs.rmSync(p, opts);
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (opts?.recursive !== true || (code !== "EBUSY" && code !== "EPERM" && code !== "ENOTEMPTY")) throw err;
    }
  };
  const files = { ...fs, realpathSync, rmSync };
  void mock.module("node:fs", () => ({ ...files, default: files }));
}
