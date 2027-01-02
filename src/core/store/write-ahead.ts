/**
 * DOES THE WRITE-AHEAD FILE STILL HOLD WHAT WAS THERE? (2027-01-01) An erase ends by folding the `-wal` into the
 * database and emptying it. While something keeps a read open on the file it can't be emptied: on a server the backup
 * (Litestream) always does, so the words stay in it for a while after everything else is done. These two reads say when
 * that is over. They only read the `-wal`: no lock, no connection, and the database file and the `-shm` are never
 * opened, because closing either drops SQLite's locks on it in the whole process.
 *
 * SQLite writes the `-wal` in ROUNDS. Once every frame has been copied into the database and nobody reads them, the
 * next write begins again at the start of the file, with new salts. So a round that is over is wholly in the database,
 * and what an older round left is in the file only after the newest round's last frame. SQLite's file format, 4.1 and
 * 4.2: a 32-byte header, the page size at 8 and the salts at 16; then 24 bytes and a page a frame, the same salts at 8.
 */
import { closeSync, fstatSync, openSync, readSync, statSync } from "node:fs";

const HEADER = 32;
const FRAME_HEADER = 24;

function read<T>(database: string, fn: (fd: number, size: number, salts: Buffer, page: number) => T): T | null {
  if ((statSync(`${database}-wal`, { throwIfNoEntry: false })?.size ?? 0) < HEADER) return null;
  const fd = openSync(`${database}-wal`, "r");
  try {
    const head = Buffer.alloc(HEADER);
    if (readSync(fd, head, 0, HEADER, 0) < HEADER) return null;
    return fn(fd, fstatSync(fd).size, head.subarray(16, 24), head.readUInt32BE(8));
  } finally {
    closeSync(fd);
  }
}

/** Which round the `-wal` is in; null when there is nothing in it. Throws what the disk says. */
export function walRound(database: string): string | null {
  return read(database, (_fd, _size, salts) => salts.toString("hex"));
}

/**
 * Has everything written up to this round left both the `-wal` and the database file? Throws what the disk says.
 *
 * A frame whose salts are zeros is a large write's that was taken back, and nothing says in which round: it counts as an
 * old one, unless the caller has just written over all that lay behind the newest round (`overwritten`).
 */
export function pastRound(database: string, round: string, overwritten = false): boolean {
  const past = read(database, (fd, size, salts, page) => {
    if (salts.toString("hex") === round || page < 512) return false;
    const its = Buffer.alloc(8);
    const frame = FRAME_HEADER + page;
    // From the end: that is where an older round's are.
    for (let i = Math.ceil((size - HEADER) / frame) - 1; i >= 0; i -= 1) {
      // Too short to have any of its page.
      if (readSync(fd, its, 0, 8, HEADER + i * frame + 8) < 8) continue;
      if (!its.equals(salts) && !(overwritten && its.every((b) => b === 0))) return false;
    }
    return true;
  });
  return past ?? true;
}
