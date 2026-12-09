/**
 * WHICH STORE THE DASHBOARD ON THIS MACHINE'S PORT SERVES — the one outbound
 * request in the package, and it never leaves the machine.
 *
 * `counterparts dashboard` finds its port taken. A dashboard already serving
 * the same store is the common case (the sidebar's button on the desktop runs
 * the command whether or not one is up), and the right answer there is to open
 * the browser on it, not to fail. Asking it is one GET of `/api/whoami` on
 * 127.0.0.1 — the same question the sidebar asks it — answered with a store id
 * or nothing. No other host, no other path, no body sent, a short timeout.
 *
 * Loaded lazily by `cli/commands-dashboard.ts#realDashboard`, so a console that
 * never hits a taken port never has this in its module graph.
 */
import { STORE_ID_RE } from "../../store-id.js";

/** How long a dashboard that holds the port may take to say which store it serves. */
const PROBE_TIMEOUT_MS = 1500;

/** What the dashboard on a port says of itself: its store id, and the Counterparts build serving it (null when it does not say). */
export interface DashboardWho {
  readonly store: string;
  readonly version: string | null;
}

/** The store id the dashboard on `port` serves, or null: nothing there, not ours, no id, too slow. */
export async function dashboardStoreAt(port: number): Promise<string | null> {
  return (await dashboardAt(port))?.store ?? null;
}

/**
 * The store id AND the build of the dashboard on `port` (DB1): `/api/whoami`
 * has said its `version` since 2026-10-12, so a dashboard started by an older
 * build (the plugin's bundled copy, or one that outlived an update) can be told
 * apart from this one. Null as `dashboardStoreAt` is.
 */
export async function dashboardAt(port: number): Promise<DashboardWho | null> {
  if (!Number.isInteger(port) || port <= 0 || port > 65535) return null;
  try {
    const r = await globalThis.fetch(`http://127.0.0.1:${String(port)}/api/whoami`, {
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    if (!r.ok) return null;
    const body = (await r.json()) as { store?: unknown; version?: unknown } | null;
    const store = body?.store;
    if (typeof store !== "string" || !STORE_ID_RE.test(store)) return null;
    const version = body?.version;
    return { store, version: typeof version === "string" && version.length > 0 ? version : null };
  } catch {
    return null;
  }
}
