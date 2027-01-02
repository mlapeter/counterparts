/**
 * The move-in's staging child (`move-in-stage.ts`): `<scratch> <upload> <cap> <embed 0|1>`,
 * paths only in argv, one JSON line out. Its SQLite heap is capped (process-wide,
 * which is why this is a child and not the server). With `merge` or `undo` after
 * those (`<merge|undo> <base database> <other database> <zone or -> <merged at>`)
 * it puts two staged stores together instead (`move-in-merge.ts`), and `<upload>`
 * isn't read; then `open` or `shut` says whether the online one is in use, and the copy to go back to, its note or -,
 * and when it was made, if there is one. With `changed <the
 * store as it was copied> <the store>` it compares those two. Exit 0 whatever it answers:
 * the parent reads the line, never stderr.
 */
import { changedSince, mergeFile } from "./move-in-merge.js";
import { stageFile } from "./move-in-stage.js";

/** SQLite's heap in the child: room for a 100 MB store's copy and index build, and a wall for anything else. */
export const STAGE_HEAP_LIMIT_BYTES = 768 * 1024 * 1024;

const [scratch, upload, capArg, embedArg, mode, base, other, zone, mergedAt, inUse, keptDb, keptNoted, keptAt] = process.argv.slice(2);
const cap = Number(capArg);
let line: string;
if (scratch === undefined || upload === undefined || !Number.isSafeInteger(cap) || cap <= 0) {
  line = JSON.stringify({ ok: false, status: 500, key: "failed", where: "args" });
} else if (mode === "changed" && base !== undefined && other !== undefined) {
  try {
    line = JSON.stringify({ ok: true, changed: changedSince(base, other) });
  } catch {
    line = JSON.stringify({ ok: false });
  }
} else if ((mode === "merge" || mode === "undo") && base !== undefined && other !== undefined) {
  const r = mergeFile(scratch, base, other, cap, {
    embed: embedArg === "1",
    heapLimitBytes: STAGE_HEAP_LIMIT_BYTES,
    ...(zone === undefined || zone === "-" ? {} : { timeZone: zone }),
    ...(inUse === "open" ? { open: true } : {}),
    ...(keptDb === undefined ? {} : { kept: { db: keptDb, noted: keptNoted === undefined || keptNoted === "-" ? null : keptNoted, mergedAt: Number(keptAt) } }),
    ...(mode === "undo" ? { undo: { mergedAt: Number(mergedAt) } } : {}),
  });
  line = JSON.stringify(r);
} else {
  line = JSON.stringify(await stageFile(scratch, upload, cap, { embed: embedArg === "1", heapLimitBytes: STAGE_HEAP_LIMIT_BYTES }));
}
process.stdout.write(`${line}\n`);
