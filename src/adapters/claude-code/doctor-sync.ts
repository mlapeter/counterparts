/** Doctor's `Sync` line (2027-01-01). Nothing at all while sync was never on; never a memory's words. */
import { inTheirWords, syncLine, syncNeedsYou, syncNotes, syncState, stopped } from "../sync/state.js";
import { finding } from "./doctor-finding.js";
import type { InstallRoute } from "../plugin.js";
import type { Store } from "../../core/store/index.js";
import type { Finding } from "./doctor-finding.js";

/** Out of reach for a night is a laptop closed; for longer, worth a look. */
const QUIET_MS = 36 * 3_600_000;

export function syncFindings(store: Store, route?: InstallRoute): Finding[] {
  const s = syncState(store);
  if (!s.on) return [];
  const aside = Object.values(s.aside).reduce((a, b) => a + b, 0);
  const long = s.trouble !== null && store.now() - s.trouble.since > QUIET_MS;
  const amber = syncNeedsYou(s) || long || aside > 0 || s.heldForFolders > 0;
  const fix = s.trouble === null ? (s.signedIn || s.account ? "" : stopped(s.blocked ? "blocked" : "signed-out").fix) : stopped(s.trouble.code).fix;
  return [
    finding("sync", amber ? "amber" : "green", "Sync", [syncLine(s, store), ...syncNotes(s, store, undefined, route)].join(" "), inTheirWords(fix ?? (amber ? "Run `counterparts sync --now` to try it now" : ""), route), {
      on: true,
      signedIn: s.signedIn,
      toSend: s.toSend,
      waiting: Object.values(s.waiting).reduce((a, b) => a + b, 0),
      aside,
      heldForFolders: s.heldForFolders,
      stopped: s.trouble?.code ?? null,
    }),
  ];
}
