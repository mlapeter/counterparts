/** Doctor's `Sync` line (2027-01-01). Nothing at all while sync was never on; never a memory's words. */
import { fixOf, inTheirWords, syncLine, syncNeedsYou, syncNotes, syncState, stopped } from "../sync/state.js";
import { strayKeys } from "../sync/sign-in-file.js";
import { PLACE_IN_WORDS } from "../sync/this-computer.js";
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
  const fault = s.trouble?.fault;
  const fix = s.trouble === null ? (s.signedIn || s.account ? "" : stopped(s.blocked ? "blocked" : "signed-out").fix) : fixOf(s.trouble);
  return [
    finding("sync", amber ? "amber" : "green", "Sync", [syncLine(s, store), ...syncNotes(s, store, undefined, route), ...(fault === undefined ? [] : [`The error: ${fault.kind}${fault.place === null ? "" : ` at ${fault.place}`}.`])].join(" "), inTheirWords(fix ?? (amber ? "Run `counterparts sync --now` to try it now" : ""), route), {
      on: true,
      signedIn: s.signedIn,
      toSend: s.toSend,
      waiting: Object.values(s.waiting).reduce((a, b) => a + b, 0),
      aside,
      heldForFolders: s.heldForFolders,
      stopped: s.trouble?.code ?? null,
      ...(fault === undefined ? {} : { error: fault.kind, place: fault.place, times: s.trouble?.times ?? 1 }),
    }),
  ];
}

/** Keys of sign-ins whose memory isn't where it was. They open nothing, so it is only said. */
export function syncKeyFindings(): Finding[] {
  let n = 0;
  try {
    n = strayKeys().length;
  } catch {
    // The place can't be looked into: where that matters, the line above says so.
  }
  if (n === 0) return [];
  return [finding("sync.keys", "green", "Sync sign-ins", `${String(n)} ${n === 1 ? "key" : "keys"} in ${PLACE_IN_WORDS} ${n === 1 ? "belongs" : "belong"} to no memory found where it was: moved since, deleted, or on a disk that isn't in. ${n === 1 ? "It opens" : "They open"} nothing without it.`, "", { keys: n })];
}
