/**
 * WHAT A HANDOFF'S SESSION DID AFTER IT (P8 lane H, 2026-12-06): an INTERNAL
 * helper, rendered nowhere. Lane H0 said it in the wake as a metadata clause;
 * dropped the same day (the coordinator: on the real registry 86% of sessions
 * ran at least 15 minutes past their handoff, so it would hedge nearly every
 * wake). Kept, with its tests, for H1: the owner's own words after a handoff,
 * quoted from spans, once Lab's judging says that helps.
 *
 * Read from what Counterparts records itself: the span buffer's
 * `boundaries.jsonl` (turn-ends and session-ends, never struck) and its
 * conversation spans (owner turns, held about three days after a write-up),
 * and the session registry (last boundary, end). The first turn-end after the
 * write closes the turn the handoff was written in (a `session_end` call is
 * made inside a turn, often the Stop ask's own), so what it captured is not
 * "after". Never Claude Code's own transcripts.
 *
 * No search, no index, no transcript text. Never throws.
 */
import type { SpanBuffer } from "../remember/spans.js";

/** One handoff to ask about: its session and when it was written. */
export interface HandoffWritten {
  readonly id: string;
  readonly scope: string;
  readonly session: string | null;
  readonly at: number | null;
}

/** What its session did after it, and how many later sessions captured here. */
export interface AfterHandoff {
  /** Owner turns its session captured after the write (spans with owner words, past the turn that wrote it). */
  readonly ownerTurns: number;
  /** Its session's last activity after the write: the registry's end, else its last boundary; null when none. */
  readonly lastAt: number | null;
  /** Ended after the write: a `session-end` boundary or the registry's `endedAt`. */
  readonly ended: boolean;
  /** Ran past the handoff (the owner-turn or active-time rule held). */
  readonly ranOn: boolean;
  /** Other sessions with a turn-end in the handoff's folder after the write. */
  readonly later: number;
}

/** What the session registry knows of a session (host state, `adapters/sessions.ts`). */
export interface RegistryFacts {
  /** `max(lastBoundaryAt, endedAt)`. */
  readonly lastAt: number;
  readonly endedAt?: number | null;
}

/** The thresholds (`WAKE_SHAPE_LIMITS.HANDOFF_AFTER_OWNER_TURNS`, `HANDOFF_AFTER_ACTIVE_MS`). */
export interface AfterRule {
  readonly ownerTurns: number;
  readonly activeMs: number;
}

const norm = (s: string): string => s.trim().replace(/\/+$/, "");

/**
 * For each handoff (by id) with a session and a write time, what came after
 * it — only those with cause, the board's rule (2026-12-06): its session
 * captured `rule.ownerTurns` owner turns after the write, or stayed active
 * `rule.activeMs` after it (the registry's end or last boundary), or a later
 * session captured in the same folder. A handoff written at or near its
 * session's last turn: none. `skip`: sessions that are not "later" (the reader,
 * the unattended). `ownerWords`: the owner's words in a conversation span, or
 * null (`last-exchange.ts#ownerWords`, passed in). One read per folder.
 * Never throws.
 */
export function afterHandoffs(
  buffer: SpanBuffer,
  written: readonly HandoffWritten[],
  o: { readonly rule: AfterRule; readonly registry: (session: string) => RegistryFacts | undefined; readonly ownerWords: (text: string) => string | null; readonly skip?: ReadonlySet<string> },
): Map<string, AfterHandoff> {
  const out = new Map<string, AfterHandoff>();
  const asked = written.filter((w): w is HandoffWritten & { session: string; at: number } => w.session !== null && w.session.length > 0 && w.at !== null && Number.isFinite(w.at));
  if (asked.length === 0) return out;
  const skip = o.skip ?? new Set<string>();
  try {
    const scopes = new Set(asked.map((w) => norm(w.scope)));
    const stops = new Map<string, Map<string, number[]>>();
    const owned = new Map<string, Map<string, number[]>>();
    const ends = new Map<string, number[]>();
    const push = (m: Map<string, Map<string, number[]>>, key: string, session: string, at: number): void => {
      const here = m.get(key) ?? new Map<string, number[]>();
      m.set(key, here);
      here.set(session, [...(here.get(session) ?? []), at]);
    };
    for (const held of buffer.scopes()) {
      const key = norm(held);
      if (!scopes.has(key)) continue;
      for (const b of buffer.boundaries(held)) {
        if (typeof b.session !== "string" || typeof b.at !== "number" || !Number.isFinite(b.at)) continue;
        if (b.kind === "stop") push(stops, key, b.session, b.at);
        else if (b.kind === "session-end") ends.set(b.session, [...(ends.get(b.session) ?? []), b.at]);
      }
      // Owner turns: conversation spans that hold the owner's words (held about three days after a write-up).
      for (const sp of buffer.spans(held)) {
        if (sp.kind !== "conversation" || !Number.isFinite(sp.at) || o.ownerWords(sp.text) === null) continue;
        push(owned, key, sp.session, sp.at);
      }
    }
    for (const w of asked) {
      const key = norm(w.scope);
      const myStops = (stops.get(key)?.get(w.session) ?? []).filter((t) => t > w.at).sort((a, b) => a - b);
      // The first turn-end after the write closes the turn it was written in: what it captured isn't "after".
      const closed = myStops[0] ?? w.at;
      const ownerTurns = (owned.get(key)?.get(w.session) ?? []).filter((t) => t > closed).length;
      const reg = o.registry(w.session);
      const endedAt = typeof reg?.endedAt === "number" && reg.endedAt > w.at ? reg.endedAt : null;
      const ended = endedAt !== null || (ends.get(w.session) ?? []).some((t) => t > w.at);
      const lastStop = myStops.length > 0 ? (myStops[myStops.length - 1] as number) : null;
      const lastAt = Math.max(reg?.lastAt ?? -Infinity, lastStop ?? -Infinity);
      const last = Number.isFinite(lastAt) && lastAt > w.at ? lastAt : null;
      const ranOn = ownerTurns >= o.rule.ownerTurns || (last !== null && last - w.at >= o.rule.activeMs);
      let later = 0;
      for (const [session, ts] of stops.get(key) ?? new Map<string, number[]>()) if (session !== w.session && !skip.has(session) && ts.some((t) => t > w.at)) later += 1;
      if (!ranOn && later === 0) continue;
      out.set(w.id, { ownerTurns, lastAt: last, ended, ranOn, later });
    }
  } catch {
    return new Map();
  }
  return out;
}
