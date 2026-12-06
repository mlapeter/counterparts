/**
 * WHAT A HANDOFF'S SESSION DID AFTER IT (P8 lane H0, 2026-12-06): from
 * metadata only, never a word of the log. A handoff written mid-session reads
 * as the session's last word when the session went on for hours after it (the
 * review of step 0: "written 18:36; the session ran 40 more turns after it").
 *
 * Read from `boundaries.jsonl`, which retention never strikes: the writing
 * session's `stop` boundaries (turn-ends) after the write, and a `session-end`
 * after it. The first turn-end after the write closes the turn the handoff was
 * written in (a `session_end` call is made inside a turn, often the Stop ask's
 * own), so it is not a turn "after"; a handoff the session's last turn wrote
 * has none after it, and says nothing. The time said is the last turn-end's,
 * never the `session-end`'s, which is when the host closed it (review of #300
 * MINOR-2, as `coverage/#sessionsHere` reads it).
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
  /** Turn-ends after the one that closed the handoff's own turn (0 when none). */
  readonly turns: number;
  /** Epoch ms of the session's last turn-end after the write; null when none. */
  readonly lastAt: number | null;
  /** A `session-end` boundary after the write. */
  readonly ended: boolean;
  /** Other sessions with a turn-end in the handoff's folder after the write. */
  readonly later: number;
}

/**
 * **CAL.** CAUSE, NOT HEDGING (the Skeptic, via the coordinator, 2026-12-06): the
 * clause is said only when the session ran on well past its handoff — at least
 * this many turns after it, or this long between the write and its last
 * turn-end — or a later session captured in the same folder. A handoff written
 * at or near the session's last turn says nothing.
 */
export const AFTER_HANDOFF_MIN_TURNS = 5;
export const AFTER_HANDOFF_MIN_MS = 30 * 60_000;

const norm = (s: string): string => s.trim().replace(/\/+$/, "");

/**
 * For each handoff (by id) with a session and a write time, what came after
 * it — only those with cause (`AFTER_HANDOFF_MIN_TURNS`, `AFTER_HANDOFF_MIN_MS`,
 * or a later session here). `skip`: sessions that are not "later" (the reader,
 * the unattended). One read of each scope's boundaries, whatever the number of
 * handoffs. Never throws.
 */
export function afterHandoffs(buffer: SpanBuffer, written: readonly HandoffWritten[], skip: ReadonlySet<string> = new Set()): Map<string, AfterHandoff> {
  const out = new Map<string, AfterHandoff>();
  const asked = written.filter((w): w is HandoffWritten & { session: string; at: number } => w.session !== null && w.session.length > 0 && w.at !== null && Number.isFinite(w.at));
  if (asked.length === 0) return out;
  try {
    const scopes = new Set(asked.map((w) => norm(w.scope)));
    // Per folder: every session's turn-ends, and its session-ends.
    const stops = new Map<string, Map<string, number[]>>();
    const ends = new Map<string, number[]>();
    for (const held of buffer.scopes()) {
      const key = norm(held);
      if (!scopes.has(key)) continue;
      const here = stops.get(key) ?? new Map<string, number[]>();
      stops.set(key, here);
      for (const b of buffer.boundaries(held)) {
        if (typeof b.session !== "string" || typeof b.at !== "number" || !Number.isFinite(b.at)) continue;
        if (b.kind === "stop") here.set(b.session, [...(here.get(b.session) ?? []), b.at]);
        else if (b.kind === "session-end") ends.set(b.session, [...(ends.get(b.session) ?? []), b.at]);
      }
    }
    for (const w of asked) {
      const here = stops.get(norm(w.scope)) ?? new Map<string, number[]>();
      const after = (here.get(w.session) ?? []).filter((t) => t > w.at).sort((a, b) => a - b);
      // The first closes the handoff's own turn.
      const turns = Math.max(0, after.length - 1);
      const lastAt = turns > 0 ? (after[after.length - 1] as number) : null;
      let later = 0;
      for (const [session, ts] of here) if (session !== w.session && !skip.has(session) && ts.some((t) => t > w.at)) later += 1;
      const ranOn = turns >= AFTER_HANDOFF_MIN_TURNS || (lastAt !== null && lastAt - w.at >= AFTER_HANDOFF_MIN_MS);
      if (!ranOn && later === 0) continue;
      out.set(w.id, { turns: ranOn ? turns : 0, lastAt: ranOn ? lastAt : null, ended: (ends.get(w.session) ?? []).some((t) => t > w.at), later });
    }
  } catch {
    return new Map();
  }
  return out;
}
