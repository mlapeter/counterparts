/**
 * THE REAL LITESTREAM, FOR THE FEW THINGS ONLY IT CAN SHOW (backups that let go of erased words; a restart that reads on
 * from the wrong place). `LITESTREAM_REAL=<path>` names the program (the Dockerfile's version, 0.5.17, from its official
 * release, checksum checked); without it the tests that need it are skipped, as on CI.
 *
 * `realLitestream` writes a small program the server starts as its Litestream. It takes the configuration the SERVER
 * wrote and changes only what a run on one computer needs:
 *   - each replica becomes a folder (`<replicas>/<the replica's own path>`), so nothing leaves the computer;
 *   - the metrics port goes (two runs at once would meet on it);
 *   - with `faster`, every duration is divided by it: those the configuration names, and the four it leaves at
 *     Litestream's defaults (0.5.17: L0 kept 5m, a look each 1s, a checkpoint after 1m, an upload each 1s). With `floor`,
 *     none but the snapshots' goes under that many ms (a bucket is asked at each).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** The real program's path, or undefined: skip. */
export const LITESTREAM_REAL = process.env["LITESTREAM_REAL"];

const MS: Record<string, number> = { ms: 1, s: 1_000, m: 60_000, h: 3_600_000 };
const scaled = (duration: string, faster: number, floor = 1): string => {
  const m = /^(\d+)(ms|s|m|h)$/.exec(duration);
  if (m === null) throw new Error(`not a duration this knows: ${duration}`);
  return faster === 1 ? duration : `${String(Math.max(floor, Math.round((Number(m[1]) * MS[m[2]!]!) / faster)))}ms`;
};

/** The server's configuration, for a run on one computer (above). `snapshot`: "<interval>/<retention>" in place of the server's, to time a setting before it ships. */
export function localConfig(yml: string, o: { replicas: string; faster: number; snapshot?: string; floor?: number }): string {
  const least = (or = 1): number => Math.max(or, o.floor ?? 1);
  const out: string[] = [];
  let section = "";
  let inReplica = false;
  const [interval, retention] = (o.snapshot ?? "").split("/");
  for (let line of yml.split("\n")) {
    if (/^\S/.test(line)) section = line.replace(/:.*/, "");
    if (/^ {2}- path: /.test(line)) inReplica = false;
    if (section === "addr") continue;
    if (section === "snapshot" && interval !== undefined && interval !== "") line = line.replace(/^ {2}interval: .*/, `  interval: ${interval}`).replace(/^ {2}retention: .*/, `  retention: ${retention ?? interval}`);
    if (section === "levels" && line.startsWith("  - interval: ")) out.push(`  - interval: ${scaled(line.slice(14), o.faster, least())}`);
    else if (section === "l0-retention-check-interval" && /^\S/.test(line)) {
      out.push(`l0-retention-check-interval: ${scaled(line.split(": ")[1]!, o.faster, least())}`);
      if (o.faster !== 1) out.push(`l0-retention: ${scaled("5m", o.faster, least())}`);
    } else if (section === "snapshot" && /^ {2}(interval|retention): /.test(line)) out.push(line.replace(/: (.*)$/, (_, d: string) => `: ${scaled(d, o.faster)}`));
    else if (section === "dbs" && line === "    replica:") {
      if (o.faster !== 1) out.push(`    monitor-interval: ${scaled("1s", o.faster, least(50))}`, `    checkpoint-interval: ${scaled("1m", o.faster, least())}`);
      out.push(line);
      if (o.replicas !== "") out.push("      type: file");
      if (o.faster !== 1) out.push(`      sync-interval: ${scaled("1s", o.faster, least(50))}`);
      inReplica = o.replicas !== "";
    } else if (inReplica) {
      const path = /^ {6}path: (.*)$/.exec(line);
      if (path !== null) out.push(`      path: ${JSON.stringify(join(o.replicas, JSON.parse(path[1]!) as string))}`);
      else if (!/^ {6}/.test(line)) out.push(line);
    } else out.push(line);
  }
  return out.join("\n");
}

/**
 * Does a backup file hold this mark (20 random letters)? Its pages are compressed: a piece of four letters that happens to
 * stand earlier in the page is written as a reference to it, which splits the mark. Seven letters in a row are enough.
 */
export function holds(body: Buffer, mark: string): boolean {
  for (let i = 0; i + 7 <= mark.length; i++) if (body.includes(mark.slice(i, i + 7))) return true;
  return false;
}

/**
 * The program to name as `LITESTREAM_BIN` (or `LitestreamSidecar`'s `binary`): `replicate` and `restore` both. Its log: `<dir>/litestream.log`.
 * `replicas` "" keeps the server's own (a test bucket: RUNBOOK, "The timed run on a test bucket"), only faster.
 */
export function realLitestream(o: { dir: string; replicas: string; real: string; faster?: number; snapshot?: string; floor?: number }): string {
  const bin = join(o.dir, "litestream");
  const self = new URL(import.meta.url).pathname;
  const hooks = new URL("../../../src/adapters/node-hooks.mjs", import.meta.url).pathname;
  const node = (process as { versions: { bun?: string } }).versions.bun === undefined ? `"${process.execPath}" --import "${hooks}"` : `"${process.execPath}"`;
  // `exec`: the process the server stops is Litestream itself.
  writeFileSync(
    bin,
    `#!/bin/sh\ncmd=$1; yml=$3; shift 3\n${node} "${self}" "$yml" "$yml.local" "${o.replicas}" ${String(o.faster ?? 1)} "${o.snapshot ?? ""}" ${String(o.floor ?? 1)} || exit 9\nexec "${o.real}" "$cmd" -config "$yml.local" "$@" 2>>"${join(o.dir, "litestream.log")}"\n`,
    { mode: 0o755 },
  );
  return bin;
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const [from, to, replicas, faster, snapshot, floor] = process.argv.slice(2);
  writeFileSync(to!, localConfig(readFileSync(from!, "utf8"), { replicas: replicas!, faster: Number(faster), snapshot: snapshot ?? "", floor: Number(floor ?? "1") }), { mode: 0o600 });
}
