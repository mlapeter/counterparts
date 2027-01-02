/**
 * WHAT MAKES A SIGN-IN THIS COMPUTER'S, AND THIS USER'S. A store's folder
 * travels: to another computer, another person, a stick, a backup. So whatever
 * is in it is never enough (the third review that found a way past a check of
 * the folder, 2027-01-01). The sign-in in the folder is locked, and its key is
 * in the user's own place on this computer, one small file for each: without it
 * the folder opens no account, in any program's hands.
 *
 * THE SECOND LOCK is the folder (`here.ts`), written beside the key and not in
 * the store: for a copy on the same computer, and for a home folder moved whole
 * to another one.
 *
 * NOT CAUGHT: a disk copied block by block, the image of a virtual machine or a
 * container, and somebody who copies both the folder and the user's own files
 * and puts the same inode behind them on purpose. On one computer, for one
 * user: two disks that keep no time of making, the store each one's top folder,
 * in the same place one after the other. And `at` is believed wherever it points.
 *
 * A key left behind (a store deleted by hand, or set aside) opens nothing.
 * Never printed, logged, backed up or exported. Nothing falls back to the folder
 * alone: where the place can't be used, sync isn't turned on, or pauses.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, sep } from "node:path";

import { explicitDirRequired } from "../../core/store/paths.js";
import { folderNow, sameFolder } from "./here.js";
import type { Folder } from "./here.js";

type Env = Readonly<Record<string, string | undefined>>;

/** The user's own place for this. Not one that follows them to other computers (Windows' roaming profile). */
export function placeOf(env: Env = process.env, platform: string = process.platform): string {
  const home = (platform === "win32" ? env["USERPROFILE"] : env["HOME"]) || homedir();
  const given = platform === "win32" ? env["LOCALAPPDATA"] : platform === "darwin" ? undefined : env["XDG_STATE_HOME"];
  const base = given !== undefined && isAbsolute(given) ? given : platform === "win32" ? join(home, "AppData", "Local") : platform === "darwin" ? join(home, "Library", "Application Support") : join(home, ".local", "state");
  const place = join(base, "counterparts");
  // A test that names no home of its own would write beside the person's sign-ins. bun says `HOME` where node says whose
  // computer it is, so this asks for a temporary folder and not for another home.
  if ((explicitDirRequired(env) || inATest(env)) && !["/tmp", "/private/tmp", "/var/folders", "/private/var/folders", tmpdir(), realpathSync(tmpdir())].some((t) => place.startsWith(`${t}${sep}`)))
    throw new Error("refused: this is a test, or COUNTERPARTS_REQUIRE_EXPLICIT_DIR is set, and the sign-in's key would go into a home that isn't a temporary one. Name a temporary HOME (and LOCALAPPDATA or XDG_STATE_HOME).");
  return place;
}

/** node says so; under `bun test` the program is the test file, whatever folder it was started in. */
const inATest = (env: Env): boolean => env["NODE_TEST_CONTEXT"] !== undefined || /\.test\.[cm]?[jt]s$/.test(process.argv[1] ?? "");

/** The same in a person's words, for a line that is written before anybody knows what is wrong. */
export const PLACE_IN_WORDS = process.platform === "win32" ? "%LOCALAPPDATA%\\counterparts" : process.platform === "darwin" ? "~/Library/Application Support/counterparts" : "~/.local/state/counterparts";

/** What is kept in the store's folder: which key, and where it was put. A program started without the terminal's variables finds it too. */
export interface Locked {
  readonly key: string;
  readonly at: string;
  readonly iv: string;
  readonly tag: string;
  readonly text: string;
}
interface KeyFile {
  readonly key: string;
  readonly folder: Folder;
}

export type Opened = { readonly is: "in"; readonly said: unknown } | { readonly is: "moved" | "blocked"; readonly said: null };

export function readLocked(said: unknown): Locked | null {
  const l = said as Partial<Locked> | null | undefined;
  if (typeof l?.key !== "string" || !/^[0-9a-f]{32}$/.test(l.key) || typeof l.at !== "string" || !isAbsolute(l.at)) return null;
  return [l.iv, l.tag, l.text].every((x) => typeof x === "string") ? (l as Locked) : null;
}

const fileOf = (l: Pick<Locked, "key" | "at">): string => join(l.at, `sign-in-${l.key}.json`);

/** Null: there is none. Throws when it is there, or may be, and can't be read. */
function keyOf(l: Pick<Locked, "key" | "at">): KeyFile | null {
  let text: string;
  try {
    text = readFileSync(fileOf(l), "utf8");
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") return null;
    throw err;
  }
  try {
    const k = JSON.parse(text) as KeyFile;
    return typeof k.key === "string" && typeof k.folder.ino === "string" && typeof k.folder.path === "string" ? k : null;
  } catch {
    return null;
  }
}

export function unlock(storeDir: string, l: Locked): Opened {
  try {
    const k = keyOf(l);
    if (k === null || !sameFolder(k.folder, folderNow(storeDir))) return { is: "moved", said: null };
    const d = createDecipheriv("aes-256-gcm", Buffer.from(k.key, "base64"), Buffer.from(l.iv, "base64"), { authTagLength: 16 });
    d.setAuthTag(Buffer.from(l.tag, "base64"));
    return { is: "in", said: JSON.parse(Buffer.concat([d.update(Buffer.from(l.text, "base64")), d.final()]).toString("utf8")) };
  } catch (err) {
    return { is: typeof (err as NodeJS.ErrnoException).syscall === "string" ? "blocked" : "moved", said: null };
  }
}

/** Under the key it had, where that is this folder's. Otherwise a new one is written first. */
export function lock(storeDir: string, had: Locked | null, say: unknown): Locked {
  let own: KeyFile | null = null;
  try {
    own = had === null ? null : keyOf(had);
  } catch {
    // Not to be read: a new one.
  }
  const kept = had !== null && own !== null && sameFolder(own.folder, folderNow(storeDir)) ? { at: had.at, name: had.key, key: own.key } : null;
  const { at, name, key } = kept ?? { at: placeOf(), name: randomBytes(16).toString("hex"), key: randomBytes(32).toString("base64") };
  if (kept === null) writeOwn(at, `sign-in-${name}.json`, `${JSON.stringify({ key, folder: folderNow(storeDir) } satisfies KeyFile)}\n`);
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", Buffer.from(key, "base64"), iv);
  const text = Buffer.concat([c.update(JSON.stringify(say), "utf8"), c.final()]).toString("base64");
  return { key: name, at, iv: iv.toString("base64"), tag: c.getAuthTag().toString("base64"), text };
}

/** The key goes with the sign-in. Not from a copy: there it is still the other folder's. */
export function dropKey(storeDir: string, l: Locked): void {
  try {
    const k = keyOf(l);
    if (k !== null && sameFolder(k.folder, folderNow(storeDir))) removeFile(fileOf(l));
  } catch {
    // It opens nothing any more: what it was for is gone from the folder.
  }
}

const DAY_MS = 86_400_000;

/** Every whole key in this user's place, and the folder it is for. */
export function keysKept(): { readonly key: string; readonly folder: Folder; readonly file: string; readonly at: number }[] {
  const at = placeOf();
  const names = existsSync(at) ? readdirSync(at) : [];
  return names.flatMap((name) => {
    const key = /^sign-in-([0-9a-f]{32})\.json$/.exec(name)?.[1];
    try {
      const k = key === undefined ? null : keyOf({ key, at });
      return key === undefined || k === null ? [] : [{ key, folder: k.folder, file: join(at, name), at: statSync(join(at, name)).mtimeMs }];
    } catch {
      return [];
    }
  });
}

/** What a program killed in the middle of a write left, a day ago or more: our own names alone. */
export function sweepHalves(folders: readonly string[], now: number): void {
  for (const at of folders) {
    for (const name of existsSync(at) ? readdirSync(at) : []) {
      if (!/^(?:sign-in(?:-[0-9a-f]{32})?\.json|unanswered\.json|computer|try-[0-9a-f]{16})\.\d+\.tmp$|^try-[0-9a-f]{16}$/.test(name)) continue;
      const file = join(at, name);
      if (now - statSync(file).mtimeMs > DAY_MS) rmSync(file, { force: true });
    }
  }
}

function writeOwn(at: string, name: string, text: string): void {
  mkdirSync(at, { recursive: true, mode: 0o700 });
  putWhole(join(at, name), text);
}

/** Written whole or not at all, and its user's alone to read. */
export function putWhole(file: string, text: string): void {
  const tmp = `${file}.${String(process.pid)}.tmp`;
  try {
    writeFileSync(tmp, text, { encoding: "utf8", mode: 0o600 });
    try {
      chmodSync(tmp, 0o600);
    } catch {
      // a filesystem without modes: the write stands
    }
    putOver(tmp, file);
  } catch (err) {
    rmSync(tmp, { force: true });
    throw err;
  }
}

/** A renewed sign-in that isn't kept is a lost one, and one that isn't deleted is left behind: both wait. */
const putOver = (tmp: string, file: string): void => onceFree(() => renameSync(tmp, file));
export const removeFile = (file: string): void => onceFree(() => rmSync(file, { force: true }));

/** On Windows a file can be neither replaced nor deleted while another program has it open, a scanner for one. About three seconds at most. */
function onceFree(change: () => void): void {
  for (let wait = 10; ; wait *= 2) {
    try {
      return change();
    } catch (err) {
      const held = process.platform === "win32" && ["EPERM", "EACCES", "EBUSY"].includes(String((err as { code?: unknown }).code));
      if (!held || wait > 1_500) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, wait);
    }
  }
}

/** One number for this user on this computer, and no secret: whether an id a store went by was given here. Null: none yet. */
export function markHere(make = false): string | null {
  const at = placeOf();
  try {
    return createHash("sha256").update(readFileSync(join(at, "computer"), "utf8")).digest("hex");
  } catch (err) {
    if (!make || (err as NodeJS.ErrnoException).code !== "ENOENT") return null;
  }
  writeOwn(at, "computer", randomBytes(16).toString("hex"));
  return markHere();
}

/** The real path of what may not be there yet. */
function whole(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return dirname(path) === path ? path : join(whole(dirname(path)), basename(path));
  }
}

/**
 * MAY A SIGN-IN BE KEPT HERE? Asked before anybody signs in, because one that
 * can't be known again would ask for ever. Null: it may. Otherwise the reason,
 * for the person.
 */
export function cantKeep(storeDir: string): string | null {
  const at = placeOf();
  const no = (why: string): string => `Not turned on: ${why} Nothing was sent or changed.`;
  // Before anything is written: a folder of ours in the store would make the store refuse to open.
  const store = realpathSync(storeDir);
  if ([at, whole(at)].some((p) => p === store || p.startsWith(`${store}${sep}`))) return no(`this computer's half of the sign-in would be kept in ${at}, which is inside the memory's own folder (${store}). Keep the memory in a folder of its own, and run this again.`);
  try {
    markHere(true);
    const name = `try-${randomBytes(8).toString("hex")}`;
    writeOwn(at, name, name);
    const same = readFileSync(join(at, name), "utf8") === name && markHere() !== null;
    rmSync(join(at, name), { force: true });
    if (!same) throw new Error("not the same");
  } catch {
    return no(`this computer's half of the sign-in is kept in ${at}, outside the memory's own folder, and that couldn't be written and read back. Make that folder yours to write, and run this again.`);
  }
  const now = folderNow(storeDir);
  if (!sameFolder(now, folderNow(storeDir))) return no(`the disk this memory is on (${store}) can't tell its folders apart, so a copy couldn't be told from this one. Keep the memory on this computer's own disk, and run this again.`);
  return null;
}
