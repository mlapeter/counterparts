/**
 * AN ACCOUNT'S LOG IN MEMORY, for tests. It keeps `log.ts`'s promises and
 * nothing else: no network, no people, gone when the test ends. Entries are
 * copied through JSON both ways, as a wire would.
 */
import { randomBytes } from "node:crypto";

import { blanked } from "./tables.js";
import { deleteIn, readEnvelope, reasonCutFor } from "./kinds.js";
import { REMOVAL_HOLD_MS } from "../store/index.js";
import type { AccountLog, Cursor, LogEntry, LogPage, NightClaim, OtherLog, Receipt } from "./log.js";
import type { ActionId, AnyAction, CalendarDate, ComputerId, Instant, LogId, Ref } from "./types.js";

interface Claim {
  computer: ComputerId;
  token: string;
  until: Instant;
  done: boolean;
}

export class FakeLog implements AccountLog {
  private log: LogId = newLogId();
  private seq = 0;
  private entries: { seq: number; receivedAt: Instant; action: AnyAction }[] = [];
  private byId = new Map<ActionId, { seq: number; receivedAt: Instant }>();
  private erased = new Set<Ref>();
  private held: { id: Ref; heldAt: Instant | null; receivedAt: Instant }[] = [];
  /** `<memory> <heldAt>`: deletes undone in time. */
  private undone = new Set<string>();
  private nights = new Map<CalendarDate, Claim>();

  private readonly now: () => Instant;

  /** `now`: the ACCOUNT's clock. */
  constructor(now: () => Instant = Date.now) {
    this.now = now;
  }

  async identity(): Promise<{ log: LogId; head: Cursor }> {
    return { log: this.log, head: this.seq };
  }

  async append(log: LogId, batch: readonly AnyAction[]): Promise<{ ok: true; receipts: Receipt[] } | OtherLog> {
    if (log !== this.log) return this.other();
    return { ok: true, receipts: batch.map((a) => this.take(a)) };
  }

  private take(raw: AnyAction): Receipt {
    const read = readEnvelope(wire(raw));
    if (!read.ok) return { id: String((raw as { id?: unknown } | null)?.id ?? ""), state: "refused", reason: "malformed" };
    const a = read.action;
    const had = this.byId.get(a.id);
    if (had !== undefined) return { id: a.id, state: "already", ...had };
    const night = a.night === undefined ? undefined : this.nights.get(a.night);
    if (night !== undefined && night.computer !== a.computer) return { id: a.id, state: "refused", reason: "night-taken" };
    if (a.payload !== null && a.words.some((w) => this.erased.has(w))) return { id: a.id, state: "refused", reason: "erased" };
    const receivedAt = this.now();
    const del = deleteIn(a);
    if (del?.kind === "release") {
      // By this clock, from when the hold got here: two computers' clocks may disagree.
      const all = this.held.filter((h) => h.id === del.id);
      const same = all.filter((h) => h.heldAt === del.heldAt);
      const since = Math.min(receivedAt, ...(same.length > 0 ? same : all).map((h) => h.receivedAt));
      if (this.erased.has(del.id) || receivedAt - since > REMOVAL_HOLD_MS) return { id: a.id, state: "refused", reason: "too-late" };
      this.held = this.held.filter((h) => !same.includes(h));
      if (del.heldAt !== null) this.undone.add(`${del.id} ${String(del.heldAt)}`);
    }
    if (del?.kind === "hold") this.held.push({ id: del.id, heldAt: del.heldAt, receivedAt });
    const seq = ++this.seq;
    this.entries.push({ seq, receivedAt, action: reasonCutFor(a, (x) => this.erased.has(x)) });
    this.byId.set(a.id, { seq, receivedAt });
    if (del?.kind === "erase" && !this.undone.has(`${del.id} ${String(del.heldAt)}`)) this.erase([del.id]);
    return { id: a.id, state: "accepted", seq, receivedAt };
  }

  async read(log: LogId, after: Cursor, limit = 200, _how?: { readonly looking?: boolean }): Promise<LogPage | OtherLog> {
    if (log !== this.log) return this.other();
    const rest = this.entries.filter((e) => e.seq > after);
    const entries = rest.slice(0, limit).map((e): LogEntry => ({ ...e, action: wire(e.action) }));
    return { ok: true, log: this.log, after, entries, through: entries.at(-1)?.seq ?? this.seq, head: this.seq, more: rest.length > entries.length };
  }

  async blank(log: LogId, memories: readonly Ref[], entries: readonly ActionId[] = []): Promise<{ ok: true; blanked: number } | OtherLog> {
    if (log !== this.log) return this.other();
    let blankedOne = 0;
    for (const e of this.entries) {
      if (e.action.payload === null || !entries.includes(e.action.id)) continue;
      e.action = blanked(e.action);
      blankedOne += 1;
    }
    return { ok: true, blanked: blankedOne + this.erase(memories.filter((m) => this.erased.has(m) || this.entries.some((e) => e.action.words.includes(m)))) };
  }

  private erase(memories: readonly Ref[]): number {
    let n = 0;
    for (const m of memories) this.erased.add(m);
    for (const e of this.entries) {
      const less = e.action.payload !== null && e.action.words.some((w) => memories.includes(w)) ? blanked(e.action) : reasonCutFor(e.action, (x) => memories.includes(x));
      if (less === e.action) continue;
      e.action = less;
      n += 1;
    }
    return n;
  }

  async reset(_why: "asked" | "restored"): Promise<{ log: LogId }> {
    this.log = newLogId();
    this.entries = [];
    this.byId.clear();
    this.held = [];
    // What is erased stays erased, what was undone stays undone, and a night that was dreamed is not dreamed again.
    return { log: this.log };
  }

  async claimNight(log: LogId, ask: { date: CalendarDate; computer: ComputerId; cursor: Cursor; forMs: number }): Promise<NightClaim | OtherLog> {
    if (log !== this.log) return this.other();
    const now = this.now();
    const standing = this.nights.get(ask.date);
    const no = (why: "held" | "done" | "behind"): NightClaim => ({ won: false, why, by: standing?.computer ?? null, until: standing?.until ?? null, head: this.seq });
    if (standing?.done === true) return no("done");
    const mine = standing?.computer === ask.computer;
    if (standing !== undefined && !mine && standing.until > now) return no("held");
    if (!mine && ask.cursor < this.seq) return no("behind");
    const claim: Claim = { computer: ask.computer, token: mine ? standing.token : randomBytes(8).toString("hex"), until: now + ask.forMs, done: false };
    this.nights.set(ask.date, claim);
    return { won: true, token: claim.token, until: claim.until, again: mine };
  }

  async endNight(log: LogId, end: { date: CalendarDate; token: string; how: "done" | "given-back" }): Promise<boolean | OtherLog> {
    if (log !== this.log) return this.other();
    const standing = this.nights.get(end.date);
    if (standing === undefined || standing.token !== end.token || standing.done) return false;
    if (end.how === "done") standing.done = true;
    else this.nights.delete(end.date);
    return true;
  }

  private other(): OtherLog {
    return { ok: false, reason: "other-log", log: this.log };
  }
}

function newLogId(): LogId {
  return `log_${randomBytes(9).toString("hex")}`;
}

function wire<T>(x: T): T {
  return JSON.parse(JSON.stringify(x)) as T;
}
