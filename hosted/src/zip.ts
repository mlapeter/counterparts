/**
 * A ZIP WRITER, for the readable download (OWN1, 2026-12-02): one folder of
 * files in, one `.zip` out, written to disk an entry at a time.
 *
 * No dependency (the default is zero): neither bun nor Node has a zip writer
 * built in, and what this needs is small — local headers, DEFLATE from
 * `node:zlib` (both runtimes have it), a central directory and the end record.
 * Stored (no compression) when DEFLATE would not make an entry smaller.
 * Names are UTF-8 (flag bit 11) with forward slashes. CRC-32 is a table here
 * rather than `zlib.crc32`, which is newer than some runtimes this runs on.
 *
 * NO ZIP64. The classic records count entries in 16 bits and sizes and offsets
 * in 32, and their top values are ZIP64's sentinels. At either (65,535 files, or 4 GiB) this REFUSES by name rather than
 * write a wrapped count an unzip tool would misread; a hosted store's quota
 * (100 MB by default) keeps both far off for any store we know of.
 */
import { closeSync, openSync, readdirSync, readFileSync, rmSync, statSync, writeSync } from "node:fs";
import { join } from "node:path";
import { deflateRawSync } from "node:zlib";

const CRC_TABLE: Uint32Array = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * The classic format's ZIP64 sentinels: a count of 0xFFFF or a size or offset of
 * 0xFFFFFFFF MEANS "look in the ZIP64 record", so a value must stay strictly
 * below them. At or past either this refuses (no ZIP64).
 */
export const ZIP_MAX_ENTRIES = 0xffff;
export const ZIP_MAX_BYTES = 0xffffffff;

/** The limits, lowerable by a test. */
export interface ZipLimits {
  readonly entries: number;
  readonly bytes: number;
}

export class ZipTooLarge extends Error {
  constructor(what: string) {
    super(`too large for a zip without ZIP64: ${what}`);
    this.name = "ZipTooLarge";
  }
}

/** Every file under `dir`, as forward-slash paths relative to it, sorted. */
function walk(dir: string, prefix = ""): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    const rel = prefix === "" ? name : `${prefix}/${name}`;
    if (statSync(full).isDirectory()) out.push(...walk(full, rel));
    else out.push(rel);
  }
  return out;
}

/** MS-DOS time and date of `at`, as zip headers carry them (local time, 2-second steps). */
function dosTime(at: Date): { time: number; date: number } {
  const year = Math.max(1980, at.getFullYear());
  return {
    time: (at.getHours() << 11) | (at.getMinutes() << 5) | Math.floor(at.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((at.getMonth() + 1) << 5) | at.getDate(),
  };
}

/**
 * Zip every file under `dir` into `out`, each under `root/` (e.g.
 * `counterparts-2026-12-02/README.md`), so unzipping makes one folder.
 * Returns how many files went in.
 */
export function zipDirectory(dir: string, out: string, root: string, at: Date = new Date(), limits: ZipLimits = { entries: ZIP_MAX_ENTRIES, bytes: ZIP_MAX_BYTES }): number {
  const files = walk(dir);
  if (files.length >= limits.entries) throw new ZipTooLarge(`${String(files.length)} files`);
  const { time, date } = dosTime(at);
  const central: Buffer[] = [];
  let offset = 0;
  const fd = openSync(out, "wx", 0o600);
  try {
    const write = (b: Buffer): void => {
      writeSync(fd, b);
      offset += b.length;
    };
    for (const rel of files) {
      const name = Buffer.from(`${root}/${rel}`, "utf8");
      const data = readFileSync(join(dir, rel));
      const crc = crc32(data);
      const deflated = deflateRawSync(data);
      const stored = deflated.length >= data.length;
      const body = stored ? data : deflated;
      if (data.length >= limits.bytes || offset + 30 + name.length + body.length >= limits.bytes) throw new ZipTooLarge(`${String(limits.bytes)} bytes or more`);
      const local = Buffer.alloc(30);
      local.writeUInt32LE(0x04034b50, 0);
      local.writeUInt16LE(20, 4); // version needed: 2.0
      local.writeUInt16LE(0x0800, 6); // UTF-8 names
      local.writeUInt16LE(stored ? 0 : 8, 8);
      local.writeUInt16LE(time, 10);
      local.writeUInt16LE(date, 12);
      local.writeUInt32LE(crc, 14);
      local.writeUInt32LE(body.length, 18);
      local.writeUInt32LE(data.length, 22);
      local.writeUInt16LE(name.length, 26);
      local.writeUInt16LE(0, 28);
      const at0 = offset;
      write(local);
      write(name);
      write(body);
      const entry = Buffer.alloc(46);
      entry.writeUInt32LE(0x02014b50, 0);
      entry.writeUInt16LE((3 << 8) | 20, 4); // made by: Unix, 2.0
      entry.writeUInt16LE(20, 6);
      entry.writeUInt16LE(0x0800, 8);
      entry.writeUInt16LE(stored ? 0 : 8, 10);
      entry.writeUInt16LE(time, 12);
      entry.writeUInt16LE(date, 14);
      entry.writeUInt32LE(crc, 16);
      entry.writeUInt32LE(body.length, 20);
      entry.writeUInt32LE(data.length, 24);
      entry.writeUInt16LE(name.length, 28);
      // extra 30, comment 32, disk 34, internal attrs 36: all zero
      entry.writeUInt32LE((0o100600 << 16) >>> 0, 38); // a regular file, 0600
      entry.writeUInt32LE(at0, 42);
      central.push(entry, name);
    }
    const cdStart = offset;
    for (const b of central) write(b);
    const cdSize = offset - cdStart;
    if (offset + 22 >= limits.bytes) throw new ZipTooLarge(`${String(limits.bytes)} bytes or more`);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(files.length, 8);
    end.writeUInt16LE(files.length, 10);
    end.writeUInt32LE(cdSize, 12);
    end.writeUInt32LE(cdStart, 16);
    write(end);
  } catch (err) {
    // No half-written zip left beside the caller's folder.
    closeSync(fd);
    rmSync(out, { force: true });
    throw err;
  }
  closeSync(fd);
  return files.length;
}
