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
  /**
   * The first turn-end after `at` closes the turn it was written in, so it is
   * not counted (a handoff, written inside a turn). False for a moment that IS
   * a turn-end's (a quote, captured at its turn's Stop): every later one counts.
   */
  readonly inTurn?: boolean;
}

/** What its session did after it: turns, the last turn-end, and whether it ended. */
export interface AfterHandoff {
  /** Turn-ends after the one that closed the handoff's own turn. */
  readonly turns: number;
  /** Epoch ms of the session's last turn-end after the write. */
  readonly lastAt: number;
  /** A `session-end` boundary after the write. */
  readonly ended: boolean;
}

const norm = (s: string): string => s.trim().replace(/\/+$/, "");

/**
 * For each handoff (by id) with a session and a write time, what its session
 * did after: only those with at least one turn after the one it was written
 * in. One read of each scope's boundaries, whatever the number of handoffs.
 */
export function afterHandoffs(buffer: SpanBuffer, written: readonly HandoffWritten[]): Map<string, AfterHandoff> {
  const out = new Map<string, AfterHandoff>();
  const asked = written.filter((w): w is HandoffWritten & { session: string; at: number } => w.session !== null && w.session.length > 0 && w.at !== null && Number.isFinite(w.at));
  if (asked.length === 0) return out;
  try {
    const scopes = new Set(asked.map((w) => norm(w.scope)));
    const sessions = new Set(asked.map((w) => w.session));
    const stops = new Map<string, number[]>();
    const ends = new Map<string, number[]>();
    for (const held of buffer.scopes()) {
      if (!scopes.has(norm(held))) continue;
      for (const b of buffer.boundaries(held)) {
        if (!sessions.has(b.session) || typeof b.at !== "number" || !Number.isFinite(b.at)) continue;
        const into = b.kind === "stop" ? stops : b.kind === "session-end" ? ends : null;
        if (into === null) continue;
        const list = into.get(b.session) ?? [];
        list.push(b.at);
        into.set(b.session, list);
      }
    }
    for (const w of asked) {
      const after = (stops.get(w.session) ?? []).filter((t) => t > w.at).sort((a, b) => a - b);
      // The first closes the handoff's own turn.
      const turns = after.length - (w.inTurn === false ? 0 : 1);
      if (turns < 1) continue;
      out.set(w.id, { turns, lastAt: after[after.length - 1] as number, ended: (ends.get(w.session) ?? []).some((t) => t > w.at) });
    }
  } catch {
    return new Map();
  }
  return out;
}
