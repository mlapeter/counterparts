/**
 * THE ACCOUNT'S LOG, as everything else sees it: one ordered list per person,
 * on their account. This file is the interface; `fake-log.ts` is one in memory
 * for tests, and the real one is hosted's (builder B) with a client that
 * reaches it over HTTPS (builder D).
 *
 * WHAT ANY LOG HERE PROMISES:
 *
 *   1. An accepted entry has a number (`seq`) that is never given to another,
 *      not even after the entry is blanked.
 *   2. Sending an entry again is harmless: the same id answers with the number
 *      it already has.
 *   3. One entry it won't take never stops the ones after it. Each gets its
 *      own answer.
 *   4. It takes a kind it doesn't know. It reads envelopes, not payloads.
 *   5. One person's log is reached only as that person. The methods take no
 *      user: whoever hands out an `AccountLog` has already decided whose.
 *   6. An erase takes that memory's words out of every entry as it is accepted,
 *      and no later entry may bring them. Except an erase for a delete (the
 *      same memory, the same `heldAt`) whose undo the log had already taken
 *      in time by its own clock: that one is an entry like any other.
 *   7. A log that was reset, or put back from a backup, has a NEW identity, so
 *      no cursor from before means anything in it.
 */
import type { ActionId, AnyAction, CalendarDate, ComputerId, Instant, LogId, Ref } from "./types.js";

/** After everything up to this number. 0 is the beginning. */
export type Cursor = number;

export interface LogEntry {
  readonly seq: number;
  /** When the account took it, by the account's clock. The 24 hours of a delete are judged by this clock. */
  readonly receivedAt: Instant;
  /** `unknown` on purpose: it came over a wire, and `kinds.ts#readEnvelope` reads it. */
  readonly action: unknown;
}

/** What became of one entry sent. `refused` is final: sending it again gets the same answer. */
export type Receipt =
  | { readonly id: ActionId; readonly state: "accepted" | "already"; readonly seq: number; readonly receivedAt: Instant }
  | { readonly id: ActionId; readonly state: "refused"; readonly reason: RefusedBecause };

/**
 * `too-late`: an undo that reached the account after the 24 hours (Mike,
 * 2027-01-01: an undo counts only once it is here). `erased`: words of a memory
 * that is already erased. `night-taken`: a result of a night (`night`) that is
 * another computer's, running or done; with no claim on that date it is taken.
 * `too-big`, `malformed`: what they say.
 */
export type RefusedBecause = "too-late" | "erased" | "night-taken" | "too-big" | "malformed";

/** `other-log`: the identity the caller named is not this log's any more. Nothing was done. */
export interface OtherLog {
  readonly ok: false;
  readonly reason: "other-log";
  readonly log: LogId;
}

export interface LogPage {
  readonly ok: true;
  readonly log: LogId;
  readonly after: Cursor;
  readonly entries: readonly LogEntry[];
  /** Where to read from next: the last entry's number, or `head` when there was none. */
  readonly through: Cursor;
  /** The newest number the log has given. A cursor past it is from another life of this log. */
  readonly head: Cursor;
  readonly more: boolean;
}

export type NightClaim =
  /** It is this computer's, until `until`. `again`: it already was (a retry, or a claim kept alive). */
  | { readonly won: true; readonly token: string; readonly until: Instant; readonly again: boolean }
  /** `behind`: it hasn't read the log to the end, and a night is dreamed on everything. */
  | { readonly won: false; readonly why: "held" | "done" | "behind"; readonly by: ComputerId | null; readonly until: Instant | null; readonly head: Cursor };

export interface AccountLog {
  identity(): Promise<{ readonly log: LogId; readonly head: Cursor }>;

  /** In the order given. `log`: the identity the caller thinks it is talking to. */
  append(log: LogId, batch: readonly AnyAction[]): Promise<{ readonly ok: true; readonly receipts: readonly Receipt[] } | OtherLog>;

  /**
   * Entries after `after`, oldest first. A blanked one is among them, in its place, with a null payload.
   *
   * WORDS STAY IN THE LOG FOR A MONTH AT MOST. An older entry is blanked, so one
   * that reads from before it is a computer that is new or was long away, and the
   * account sends its own rows again, after everything else, for it to find.
   * `looking`: this is a search and not such a computer; it gets what there is.
   */
  read(log: LogId, after: Cursor, limit?: number, how?: { readonly looking?: boolean }): Promise<LogPage | OtherLog>;

  /**
   * TAKE THE WORDS OF THESE MEMORIES OUT of every entry whose envelope names
   * one in `words`, and keep each entry's number and envelope. Idempotent.
   * Later entries that name one are refused `erased`. An accepted `erase` does
   * the same by itself (6), whatever it names; here a memory the account never
   * had is passed over, and nothing is kept of its name.
   *
   * `entries`: and out of just these, by their own ids. That bars nothing later:
   * it is for one that quotes an erased memory and doesn't name it.
   */
  blank(log: LogId, memories: readonly Ref[], entries?: readonly ActionId[]): Promise<{ readonly ok: true; readonly blanked: number } | OtherLog>;

  /** Empty it under a new identity. Every computer then sends what it has again. */
  reset(why: "asked" | "restored"): Promise<{ readonly log: LogId }>;

  /**
   * CLAIM A NIGHT, first come. The same computer asking again keeps it and
   * moves `until`. A claim past its `until` can be taken over by another.
   */
  claimNight(log: LogId, ask: { readonly date: CalendarDate; readonly computer: ComputerId; readonly cursor: Cursor; readonly forMs: number }): Promise<NightClaim | OtherLog>;

  /** It is finished (nobody runs that date again) or given back. False: the token is not the standing claim's. */
  endNight(log: LogId, end: { readonly date: CalendarDate; readonly token: string; readonly how: "done" | "given-back" }): Promise<boolean | OtherLog>;
}
