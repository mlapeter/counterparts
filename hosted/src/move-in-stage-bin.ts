/**
 * The move-in's staging child (`move-in-stage.ts`): `<scratch> <upload> <cap> <embed 0|1>`,
 * paths only in argv, one JSON line out. Its SQLite heap is capped (process-wide,
 * which is why this is a child and not the server). Exit 0 whatever it answers:
 * the parent reads the line, never stderr.
 */
import { stageFile } from "./move-in-stage.js";

/** SQLite's heap in the child: room for a 100 MB store's copy and index build, and a wall for anything else. */
export const STAGE_HEAP_LIMIT_BYTES = 768 * 1024 * 1024;

const [scratch, upload, capArg, embedArg] = process.argv.slice(2);
const cap = Number(capArg);
let line: string;
if (scratch === undefined || upload === undefined || !Number.isSafeInteger(cap) || cap <= 0) {
  line = JSON.stringify({ ok: false, status: 500, key: "failed", where: "args" });
} else {
  line = JSON.stringify(await stageFile(scratch, upload, cap, { embed: embedArg === "1", heapLimitBytes: STAGE_HEAP_LIMIT_BYTES }));
}
process.stdout.write(`${line}\n`);
