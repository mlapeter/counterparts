/**
 * A FOLD'S LINE LEADS WITH THE MEMORY THAT MATCHED (2026-12-22; `NOTES.md`,
 * same date). When a turn reaches a memory a dream folded into a summary, the
 * summary stands for it (`index.ts#headsWin`, 2026-10-11): right for a memory
 * a later one replaced, but a fold's part still holds, and its title often IS
 * the fact, while the summary's title only says which days it covers. So the
 * summary's line names the part first: `<part's title> [part], in: <summary>
 * [summary]`. The summary still shows; only what the line says changes.
 *
 * NEVER A TITLE THE TURN WOULD NOT HAVE SHOWN ALONE. The gate's own verdict is
 * the test: `inhibited` is recorded only for a candidate that cleared the
 * session's dedup, the floor, its bar and the echo and project skips, so the
 * one thing that stopped this part was the summary standing for it. The
 * deny-list (removed, or held for removal) and the host's folder setting are
 * asked here as well, as see-also asks them.
 *
 * NEVER AN OUT-OF-DATE TITLE (the 10-11 rule, kept). Only a part whose every
 * settle is a fold's, whose newest fold is this very summary, and which carries
 * no other label in front ("Corrected by", "Unsettled", …): anything else
 * leaves the line as it was, pointing by id.
 */
import type { Candidate } from "./activate.js";
import { recallableRow } from "./activate.js";
import type { CandidateVerdict } from "./gate.js";
import { foldedOverIn, isFoldPair, standingOf } from "./standing.js";
import { isResolutionPair } from "../types.js";
import type { Store } from "../store/index.js";

/** How many of a session's latest turns `ledLines` reads back. */
const LED_TURNS = 200;

/**
 * The lines this session was shown that led with a part: part id → the shown
 * summary's id, the latest showing first. The showing on record is the
 * summary's, so a rating given by the id in front is read as that line's
 * (`Counterpart#rateShown`). Off the durable decision rows; none when unreadable.
 */
export function ledLines(store: Pick<Store, "eventLog">, sessionId: string, eventName: string): Map<string, string> {
  const out = new Map<string, string>();
  try {
    for (const row of store.eventLog({ name: eventName, ref: sessionId, order: "desc", limit: LED_TURNS })) {
      const p = JSON.parse(row.payload ?? "null") as Record<string, unknown> | null;
      for (const tier of ["surfaced", "footnotes"]) {
        const list = p?.[tier];
        if (!Array.isArray(list)) continue;
        for (const e of list as { id?: unknown; part?: unknown }[]) {
          if (typeof e?.id === "string" && typeof e.part === "string" && !out.has(e.part)) out.set(e.part, e.id);
        }
      }
    }
  } catch {
    /* what was read stands */
  }
  return out;
}

/** The part a shown fold's line leads with. An id and its pointers, never its words: the render resolves those. */
export interface FoldLead {
  readonly id: string;
  /** The part's own pointers after its id (` (disagrees with [id])`), as its line alone would carry. */
  readonly suffix: string;
}

/**
 * The part's standing when it is folded into `head` and nothing else was ever
 * settled over it, else null: changed, corrected or unsettled itself, or its
 * fold not the end of the chain. Throws only what the store throws.
 */
function foldedOnly(store: Store, id: string, head: string, closed?: (id: string) => boolean): FoldLead | null {
  const pairs = store.contradictionsOf([id]).get(id) ?? [];
  // Any real change or correction over it, standing or closed through another pair.
  if (pairs.some((p) => p.state === "settled" && p.over === id && p.holds !== null && !isFoldPair(p) && !isResolutionPair(p) && (p.how === "changed" || p.how === "corrected"))) return null;
  if (!foldedOverIn(pairs, id, head)) return null;
  const st = standingOf(store, id, { pairs, ...(closed === undefined ? {} : { closed }) });
  if (st === null) return null;
  // A problem fixed since says so after its id: its line has no front of its own here.
  const since = st.since === undefined ? "" : `${st.since}; `;
  return st.prefix === `${since}Folded into [${head}]: ` ? { id, suffix: `${since === "" ? "" : ` (${st.since ?? ""})`}${st.suffix}` } : null;
}

/**
 * For each shown memory (`shown`, ids), the part its line leads with: the
 * strongest-reached one folded into it that passes every check above. Reads
 * only; a store that will not answer leads with nothing.
 */
export function foldLeads(input: {
  readonly store: Store;
  readonly day: number;
  readonly shown: readonly string[];
  readonly candidates: readonly Candidate[];
  readonly verdicts: readonly CandidateVerdict[];
  /** Closed by the host's folder setting (`Turn.namedClosed`). */
  readonly closed?: (id: string) => boolean;
}): Map<string, FoldLead> {
  const out = new Map<string, FoldLead>();
  const { store } = input;
  try {
    const shown = new Set(input.shown);
    const inhibited = new Set(input.verdicts.filter((v) => v.verdict === "inhibited").map((v) => v.id));
    const parts = input.candidates
      .filter((c) => c.head !== undefined && shown.has(c.head) && c.linkOnly !== true && inhibited.has(c.id))
      .sort((a, b) => b.activation - a.activation || (a.id < b.id ? -1 : 1));
    if (parts.length === 0) return out;
    const denied = new Set(store.deniedIds());
    for (const c of parts) {
      const head = c.head as string;
      if (out.has(head)) continue;
      const row = recallableRow(store, c.id, { denied, ambient: true, day: input.day });
      if (row === undefined || typeof row === "string") continue;
      const lead = foldedOnly(store, c.id, head, input.closed);
      if (lead === null) continue;
      // A summary itself out of date says so before anything else it holds.
      if ((standingOf(store, head)?.prefix ?? "") !== "") continue;
      // Last: it reads the setting's file.
      if (input.closed?.(c.id) === true) continue;
      out.set(head, lead);
    }
    return out;
  } catch {
    return new Map();
  }
}
