/**
 * `main.ts litestream-ops` (LS1, 2026-12-16): the Litestream sidecar's bucket
 * operations, AGGREGATE ONLY, read inside the container (`railway ssh`) from
 * its metrics on loopback (`backup.ts#METRICS_ADDR`).
 *
 * What it prints: PUT and DELETE (and any other operation Litestream counts)
 * summed over every database, their errors, how many databases are
 * replicated, how many syncs, and how long the sidecar has run. Never a label
 * but the operation's name: the metrics' other labels name every database
 * (each tenant's path), so a line is read only from a whitelist of metric
 * names, and nothing of the body is echoed, not even on an error.
 *
 * WHAT IT CAN'T SAY: Litestream 0.5.17's S3 client counts only PUT and DELETE
 * (`s3/replica_client.go`: `OperationTotalCounterVec` at the PUT and the
 * DELETE, none at LIST or GET). LIST, the Class A op the question is about,
 * isn't exported: R2's own graph is the only count. The estimate printed is
 * the L0 retention check's, the one LIST that runs whatever the traffic
 * (`db.go#EnforceL0RetentionByTime`: L1 then L0 listed, per database, every
 * `l0-retention-check-interval`: hosted sets it to 5 minutes, `backup.ts#L0_RETENTION_CHECK`).
 *
 * The counters are the sidecar process's: they start over at every restart,
 * and the sidecar restarts at every sign-up and delete (`backup.ts#refresh`).
 * The uptime printed is what they cover.
 */
import { L0_RETENTION_CHECK, METRICS_ADDR } from "./backup.js";
import { localMetrics } from "./egress.js";

export const METRICS_URL = `http://${METRICS_ADDR}/metrics`;
/** Hosted's `l0-retention-check-interval` (`backup.ts#L0_RETENTION_CHECK`, 5m), in seconds: the estimate's period. */
export const L0_CHECK_SECONDS = goSeconds(L0_RETENTION_CHECK);

/** A simple Go duration ("15s", "5m", "1h") in seconds. */
function goSeconds(d: string): number {
  const m = /^(\d+)(s|m|h)$/.exec(d);
  if (m === null) throw new Error(`litestream-ops: unreadable duration ${d}`);
  return Number(m[1]) * (m[2] === "h" ? 3600 : m[2] === "m" ? 60 : 1);
}

/** One sample line of the Prometheus text format: name, labels, value. Null for a comment, a blank or anything else. */
function sample(line: string): { name: string; labels: Map<string, string>; value: number } | null {
  const m = /^([a-zA-Z_:][a-zA-Z0-9_:]*)(?:\{(.*)\})?\s+(\S+)(?:\s+\d+)?$/.exec(line.trim());
  if (m === null) return null;
  const labels = new Map<string, string>();
  for (const l of (m[2] ?? "").matchAll(/([a-zA-Z_][a-zA-Z0-9_]*)="((?:[^"\\]|\\.)*)"/g)) labels.set(l[1]!, l[2]!);
  const value = Number(m[3]);
  return Number.isFinite(value) ? { name: m[1]!, labels, value } : null;
}

/** An operation's name as printed: Litestream's own short upper-case words only, anything else "other". */
const opName = (s: string | undefined): string => (s !== undefined && /^[A-Z]{1,12}$/.test(s) ? s : "other");

const fmt = (n: number): string => Math.round(n).toLocaleString("en-US");

function duration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const d = Math.floor(s / 86_400);
  const h = Math.floor((s % 86_400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return d > 0 ? `${String(d)}d ${String(h)}h ${String(m)}m` : `${String(h)}h ${String(m)}m`;
}

/** The aggregate report from a metrics body. `now` in seconds since the epoch. Never prints a database path or a store id. */
export function summarizeMetrics(body: string, now: number): string {
  const ops = new Map<string, number>();
  const errors = new Map<string, number>();
  const dbs = new Set<string>();
  let syncs = 0;
  let started: number | null = null;
  for (const line of body.split("\n")) {
    const s = sample(line);
    if (s === null) continue;
    if (s.name === "litestream_replica_operation_total") {
      const op = opName(s.labels.get("operation"));
      ops.set(op, (ops.get(op) ?? 0) + s.value);
    } else if (s.name === "litestream_replica_operation_errors_total") {
      const op = opName(s.labels.get("operation"));
      errors.set(op, (errors.get(op) ?? 0) + s.value);
    } else if (s.name === "litestream_db_size") {
      // Counted, never kept past this set, never printed.
      const db = s.labels.get("db");
      if (db !== undefined) dbs.add(db);
    } else if (s.name === "litestream_sync_count") {
      syncs += s.value;
    } else if (s.name === "process_start_time_seconds") {
      started = s.value;
    }
  }
  const uptime = started === null ? null : now - started;
  const lines: string[] = [];
  lines.push(`sidecar uptime: ${uptime === null ? "unknown (no process_start_time_seconds)" : duration(uptime)} (the counters cover only this: they start over at every sidecar restart)`);
  lines.push(`databases replicated: ${String(dbs.size)}`);
  lines.push(`syncs (all databases): ${fmt(syncs)}`);
  const order = ["PUT", "DELETE", ...[...ops.keys()].filter((k) => k !== "PUT" && k !== "DELETE").sort()];
  for (const op of order) {
    const n = ops.get(op) ?? 0;
    const perDay = uptime !== null && uptime > 0 ? `, ${fmt((n * 86_400) / uptime)}/day` : "";
    lines.push(`${op}: ${fmt(n)}${perDay}${errors.has(op) ? ` (errors: ${fmt(errors.get(op)!)})` : ""}`);
  }
  for (const [op, n] of [...errors].filter(([op]) => !ops.has(op) && op !== "PUT" && op !== "DELETE")) lines.push(`${op} errors: ${fmt(n)}`);
  if (!ops.has("LIST")) {
    const l0 = 2 * dbs.size * (86_400 / L0_CHECK_SECONDS);
    lines.push(
      `LIST: not counted (Litestream 0.5.17's S3 client counts PUT and DELETE only): R2's Class A graph is the count. ` +
        `Estimate: its L0 retention check alone (idle databases; active ones list more) lists up to 2 times per database every ${String(L0_CHECK_SECONDS)} s, up to ${fmt(l0)}/day for ${String(dbs.size)} databases`,
    );
  }
  return lines.join("\n");
}

/** The command: fetch the metrics on loopback and print the aggregate. A failure says what failed, never the body. */
export async function litestreamOpsCommand(get: (url: string) => Promise<Response> = (u) => localMetrics(u), now: () => number = () => Date.now() / 1000): Promise<{ text: string } | { refusal: string }> {
  let res: Response;
  try {
    res = await get(METRICS_URL);
  } catch {
    return { refusal: `Litestream's metrics didn't answer at ${METRICS_URL}: is the sidecar running, with a configuration from LS1 or later (addr in /data/litestream.yml)?` };
  }
  if (!res.ok) return { refusal: `Litestream's metrics answered ${String(res.status)} at ${METRICS_URL}` };
  return { text: summarizeMetrics(await res.text(), now()) };
}
