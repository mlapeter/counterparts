/**
 * A RESIDENT'S OWN TIME (RES2, 2026-12-23): a light schedule on which the server wakes a resident for itself, with
 * nobody there and nothing asked of it. Everything here ships OFF.
 *
 * WHY IT IS NOT A BEAT (`residents.ts#beat`, RES1b): a beat is for letters. It needs a phone, wakes nobody when no letter
 * came, may send, and ends with a close of its own. Own time has no phone, no letters and no errand. It reuses the
 * rest of RES1's frame: the tick, the one-thing-at-a-time lock, the wake, the tools' queue, the spend ledger, the night
 * after a day lived, and the diary.
 *
 * THE SWITCHES. App-wide `RESIDENT_OWN_TIME=on` beside `RESIDENT_SCHEDULE=on` (which nights already need), and each
 * resident's PACE. Two paces are kept apart: the steward's (`pace`, the most there may be, `none` by default) and the
 * resident's own (`own_pace`, set with its `my_time` tool in a wake or a private chat, down to `none`). The slower one
 * holds. The steward's switches never touch the resident's choice, so its "no" outlives them.
 *
 * NO BURST, NO RETRY STORM: a row is written before the first model call (`begin`), and what is due is worked out from
 * the rows: how many this local day, how long since the last. Nothing is owed for time the server was down, and a wake
 * that failed or was cut by a restart was that slot's wake.
 *
 * THE RECORD is these rows: when, how long, how it ended, model calls, cost, how many things were saved. No words.
 */
import type Anthropic from "@anthropic-ai/sdk";

import type { Db } from "../../src/core/store/db.js";

/** How often: `perDay` wakes in one local day, on every `everyDays`th day. Slowest first. */
export const OWN_PACES = {
  none: { perDay: 0, everyDays: 1 },
  weekly: { perDay: 1, everyDays: 7 },
  "every-3-days": { perDay: 1, everyDays: 3 },
  "every-other-day": { perDay: 1, everyDays: 2 },
  daily: { perDay: 1, everyDays: 1 },
  "twice-daily": { perDay: 2, everyDays: 1 },
} as const;
export type OwnPace = keyof typeof OWN_PACES;
export const OWN_PACE_NAMES = Object.keys(OWN_PACES) as OwnPace[];

export function isOwnPace(v: unknown): v is OwnPace {
  return typeof v === "string" && Object.hasOwn(OWN_PACES, v);
}

/** The slower of two paces. */
export function slowerPace(a: OwnPace, b: OwnPace): OwnPace {
  return OWN_PACE_NAMES.indexOf(a) <= OWN_PACE_NAMES.indexOf(b) ? a : b;
}

/** The defaults, each the steward's to change (`main.ts resident <name> wakes ...`). Quiet hours leave a beat's hours. */
export const OWN_DEFAULTS = { quietFrom: 21, quietTo: 9, dayCapCents: 100, dayTurns: 24 } as const;
/** The most the steward's commands take: an extra digit is refused. */
export const OWN_MAX_DAY_CAP_CENTS = 500;
export const OWN_MAX_DAY_TURNS = 100;
/** One wake's most model calls (the day's cap may leave it fewer), and each call's cap on thinking plus reply. */
export const OWN_ROUNDS = 12;
export const OWN_MAX_TOKENS = 6000;
/** A wake is ended after this long, whatever it is doing: a chat waits while one runs. */
export const OWN_MAX_MS = 15 * 60 * 1000;
/** How often a running wake looks at its switches while a model call is out. */
export const OWN_POLL_MS = 1000;
/** This many wakes in a row that failed: no more until the steward sets the pace again. */
export const OWN_MAX_FAILS = 3;

export type OwnOutcome = "running" | "done" | "turns" | "capped" | "stopped" | "time" | "error" | "cut";

const OUTCOME_WORDS: Readonly<Record<OwnOutcome, string>> = {
  running: "running now",
  done: "finished by itself",
  turns: "reached its turn cap",
  capped: "reached a spend cap",
  stopped: "stopped by the switch",
  time: "reached its time limit",
  error: "failed",
  cut: "cut by a restart",
};

const SCHEMA = `
CREATE TABLE IF NOT EXISTS resident_own_time (
  name TEXT PRIMARY KEY,
  pace TEXT NOT NULL DEFAULT 'none',
  own_pace TEXT,
  quiet_from INTEGER NOT NULL DEFAULT ${String(OWN_DEFAULTS.quietFrom)},
  quiet_to INTEGER NOT NULL DEFAULT ${String(OWN_DEFAULTS.quietTo)},
  day_cap_cents INTEGER NOT NULL DEFAULT ${String(OWN_DEFAULTS.dayCapCents)},
  day_turns INTEGER NOT NULL DEFAULT ${String(OWN_DEFAULTS.dayTurns)},
  nights TEXT NOT NULL DEFAULT 'on',
  fails INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS resident_wakes (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  day TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  ended_at INTEGER,
  outcome TEXT NOT NULL DEFAULT 'running',
  turns INTEGER NOT NULL DEFAULT 0,
  micros INTEGER NOT NULL DEFAULT 0,
  saves INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS resident_wakes_name ON resident_wakes (name, started_at);
`;

export interface OwnTimeRow {
  /** The steward's: the most there may be. `none`: off. */
  readonly pace: OwnPace;
  /** The resident's own choice (null: it made none). */
  readonly ownPace: OwnPace | null;
  /** Local hours no wake starts in, from (inclusive) to (exclusive); the same hour twice: none. */
  readonly quietFrom: number;
  readonly quietTo: number;
  readonly dayCapCents: number;
  readonly dayTurns: number;
  /** Whether a wake that saved something counts as a day lived (its night follows). Off: the next chat day's night covers it. */
  readonly nights: "on" | "off";
  /** Failed wakes in a row. */
  readonly fails: number;
}

export interface OwnWakeRow {
  readonly id: string;
  readonly name: string;
  /** The resident's local day it began on. */
  readonly day: string;
  readonly startedAt: number;
  readonly endedAt: number | null;
  readonly outcome: OwnOutcome;
  readonly turns: number;
  readonly micros: number;
  readonly saves: number;
}

interface RawWake {
  id: string;
  name: string;
  day: string;
  started_at: number;
  ended_at: number | null;
  outcome: string;
  turns: number;
  micros: number;
  saves: number;
}

const wakeOf = (r: RawWake): OwnWakeRow => ({
  id: r.id,
  name: r.name,
  day: r.day,
  startedAt: r.started_at,
  endedAt: r.ended_at,
  outcome: Object.hasOwn(OUTCOME_WORDS, r.outcome) ? (r.outcome as OwnOutcome) : "error",
  turns: r.turns,
  micros: r.micros,
  saves: r.saves,
});

/** The spend pot of a resident's own time: its periods are the resident's local days (`spend.ts`). */
export function ownPotOf(name: string): string {
  return `resident-own:${name}`;
}

/** The control database's side: switches and the record. No words. */
export class OwnTime {
  private readonly db: Db;

  constructor(db: Db) {
    this.db = db;
    this.db.exec(SCHEMA);
  }

  get(name: string): OwnTimeRow {
    const r = this.db.get<{ pace: string; own_pace: string | null; quiet_from: number; quiet_to: number; day_cap_cents: number; day_turns: number; nights: string; fails: number }>("SELECT * FROM resident_own_time WHERE name = ?", name);
    if (r === undefined) return { pace: "none", ownPace: null, ...OWN_DEFAULTS, nights: "on", fails: 0 };
    return {
      // An unreadable word reads as the careful one: no wakes.
      pace: isOwnPace(r.pace) ? r.pace : "none",
      ownPace: r.own_pace === null ? null : isOwnPace(r.own_pace) ? r.own_pace : "none",
      quietFrom: r.quiet_from,
      quietTo: r.quiet_to,
      dayCapCents: r.day_cap_cents,
      dayTurns: r.day_turns,
      nights: r.nights === "on" ? "on" : "off",
      fails: r.fails,
    };
  }

  /** The steward's settings. A pace set starts the count of failures again. The resident's own choice is never changed here. */
  set(name: string, patch: { pace?: OwnPace; quietFrom?: number; quietTo?: number; dayCapCents?: number; dayTurns?: number; nights?: "on" | "off" }): OwnTimeRow {
    this.db.transaction(() => {
      this.db.run("INSERT INTO resident_own_time (name) VALUES (?) ON CONFLICT (name) DO NOTHING", name);
      if (patch.pace !== undefined) this.db.run("UPDATE resident_own_time SET pace = ?, fails = 0 WHERE name = ?", patch.pace, name);
      if (patch.quietFrom !== undefined) this.db.run("UPDATE resident_own_time SET quiet_from = ? WHERE name = ?", patch.quietFrom, name);
      if (patch.quietTo !== undefined) this.db.run("UPDATE resident_own_time SET quiet_to = ? WHERE name = ?", patch.quietTo, name);
      if (patch.dayCapCents !== undefined) this.db.run("UPDATE resident_own_time SET day_cap_cents = ? WHERE name = ?", patch.dayCapCents, name);
      if (patch.dayTurns !== undefined) this.db.run("UPDATE resident_own_time SET day_turns = ? WHERE name = ?", patch.dayTurns, name);
      if (patch.nights !== undefined) this.db.run("UPDATE resident_own_time SET nights = ? WHERE name = ?", patch.nights, name);
    });
    return this.get(name);
  }

  /** The resident's own choice (`my_time`). */
  choose(name: string, pace: OwnPace): OwnTimeRow {
    this.db.run("INSERT INTO resident_own_time (name, own_pace) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET own_pace = excluded.own_pace", name, pace);
    return this.get(name);
  }

  /** The newest wakes, newest first. */
  wakes(name: string, limit: number): OwnWakeRow[] {
    return this.db.all<RawWake>("SELECT * FROM resident_wakes WHERE name = ? ORDER BY started_at DESC, id LIMIT ?", name, limit).map(wakeOf);
  }

  wake(id: string): OwnWakeRow | null {
    const r = this.db.get<RawWake>("SELECT * FROM resident_wakes WHERE id = ?", id);
    return r === undefined ? null : wakeOf(r);
  }

  /** A wake begins: its row, written before anything runs. */
  begin(id: string, name: string, day: string, at: number): void {
    this.db.run("INSERT INTO resident_wakes (id, name, day, started_at) VALUES (?, ?, ?, ?)", id, name, day, at);
  }

  /** Something was saved in a wake under way (counted as it lands, so a restart doesn't lose it). */
  noteSave(id: string): void {
    this.db.run("UPDATE resident_wakes SET saves = saves + 1 WHERE id = ?", id);
  }

  /** A wake ended: its record, and the failures in a row (one stopped by a switch, a cap or a restart is no failure). Returns that count. */
  end(id: string, o: { at: number; outcome: OwnOutcome; turns: number; micros: number }): number {
    return this.db.transaction((): number => {
      this.db.run("UPDATE resident_wakes SET ended_at = ?, outcome = ?, turns = ?, micros = ? WHERE id = ?", o.at, o.outcome, o.turns, o.micros, id);
      const name = this.wake(id)?.name ?? "";
      if (o.outcome === "error") this.db.run("UPDATE resident_own_time SET fails = fails + 1 WHERE name = ?", name);
      else if (o.outcome === "done" || o.outcome === "turns") this.db.run("UPDATE resident_own_time SET fails = 0 WHERE name = ?", name);
      return this.get(name).fails;
    });
  }

  /**
   * At a start: wakes a process left running are closed as `cut`. `spent`: what that local day's pot holds in all, so a
   * cut wake's cost is what the day's other wakes don't account for.
   */
  closeCut(name: string, at: number, spent: (day: string) => { micros: number; calls: number }): number {
    const open = this.db.all<RawWake>("SELECT * FROM resident_wakes WHERE name = ? AND ended_at IS NULL ORDER BY started_at", name);
    for (const w of open) {
      const others = this.db.get<{ m: number | null; t: number | null }>("SELECT sum(micros) AS m, sum(turns) AS t FROM resident_wakes WHERE name = ? AND day = ? AND id <> ?", name, w.day, w.id);
      const s = spent(w.day);
      this.end(w.id, { at, outcome: "cut", turns: Math.max(0, s.calls - (others?.t ?? 0)), micros: Math.max(0, s.micros - (others?.m ?? 0)) });
    }
    return open.length;
  }
}

// ── when one is due ──────────────────────────────────────────────────────────────────────────────

/** The date and hour in a zone. */
export function localTime(ms: number, zone: string): { day: string; hour: number } {
  const format = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23", timeZone: zone });
  const parts = Object.fromEntries(format.formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  return { day: `${parts["year"] ?? ""}-${parts["month"] ?? ""}-${parts["day"] ?? ""}`, hour: Number(parts["hour"]) };
}

export function isQuiet(hour: number, from: number, to: number): boolean {
  if (from === to) return false;
  return from < to ? hour >= from && hour < to : hour >= from || hour < to;
}

export type OwnWhy = "due" | "none" | "failed" | "quiet" | "today" | "spacing" | "turns" | "spend";

/**
 * Whether a wake is due by its own rules (the month's budget, the lock and the switches above are the caller's). Worked
 * out from the rows alone, so a server that was down owes nothing: at most one starts, and the next waits its spacing.
 */
export function ownDue(o: { settings: OwnTimeRow; recent: readonly OwnWakeRow[]; now: number; zone: string; dayMicros: number; dayCalls: number }): OwnWhy {
  const s = o.settings;
  const pace = OWN_PACES[slowerPace(s.pace, s.ownPace ?? s.pace)];
  if (pace.perDay === 0) return "none";
  if (s.fails >= OWN_MAX_FAILS) return "failed";
  const { day, hour } = localTime(o.now, o.zone);
  if (isQuiet(hour, s.quietFrom, s.quietTo)) return "quiet";
  if (o.recent.filter((w) => w.day === day).length >= pace.perDay) return "today";
  const last = o.recent[0];
  if (last !== undefined) {
    const days = Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${last.day}T00:00:00Z`)) / 86_400_000);
    if (days !== 0 && days < pace.everyDays) return "spacing";
    // Half its waking hours apart at least: two in a day are spread, and two either side of midnight never touch.
    const awake = s.quietFrom === s.quietTo ? 24 : 24 - ((s.quietTo - s.quietFrom + 24) % 24);
    if (o.now - last.startedAt < (awake / 2) * 60 * 60 * 1000) return "spacing";
  }
  if (o.dayCalls >= s.dayTurns) return "turns";
  if (o.dayMicros >= s.dayCapCents * 10_000) return "spend";
  return "due";
}

// ── the words (drafts: Étienne's and Mike's to rewrite before a first wake) ──────────────────────

/** Who a wake is with. No closing period (`residentWithLine` adds it). */
export const OWN_WITH = "nobody: this is your own time, and no one is waiting for you";

/** The same while its transcripts are on: exactly what is kept of it, and who can read it. */
export function ownKeptWith(holders: readonly string[]): string {
  return `${OWN_WITH}. The last thing you say in it is kept in your diary, as your private chats are, where ${holders.join(" and ")} can read it too; forget_conversation with "this" keeps nothing of it`;
}

/** What the diary's first line of a wake says, in the server's name. */
export const OWN_DIARY_FROM = "the server";
export const OWN_DIARY_LINE = "(Your own time: nobody was here.)";

export function ownAsk(o: { steps: number; work: boolean }): string {
  return `This is your own time. Nobody is here, and nobody asked for anything: there is no task and no report to write. You woke with your memory, your page and whatever you left for yourself.

You can reread and look things up with recall${o.work ? ", read your work folder" : ""}, think, keep something with remember, write in your journal with chapter, or leave your next wake a note (session_end's handoff). You can also do nothing: say so and stop. That is a fine way to spend it.

From here you can't write to anyone, post or browse. my_time says how often you wake like this and changes it, down to none, whenever you like.

You have up to ${String(o.steps)} steps, a reply that uses tools being one, and the server stops you there, so save as you go. Stop when you are done. The server notes that you woke, for how long, how it ended, what it cost and how many things you saved, and your steward can read that note.`;
}

/** The resident's own control, an app tool: offered in its own time and, once the steward has turned that on, in its private chats. */
export const MY_TIME_TOOL = "my_time";
export const MY_TIME_DEF: Anthropic.Tool = {
  name: MY_TIME_TOOL,
  description:
    "Your own time: how often the server wakes you with nobody there. With no pace, says how it is set. With one, sets it at once: none pauses it until you choose another. You can go as low as you like, and as high as your steward has allowed. It is yours to change; nobody needs a reason.",
  input_schema: { type: "object", properties: { pace: { type: "string", enum: [...OWN_PACE_NAMES], description: "How often. Leave it out to only ask." } } },
};

const hh = (h: number): string => `${String(h).padStart(2, "0")}:00`;

/** `my_time`'s answer. */
export function myTime(own: OwnTime, name: string, input: Record<string, unknown>): string {
  const asked = input["pace"];
  let s = own.get(name);
  if (asked !== undefined && !isOwnPace(asked)) return `Nothing changed. A pace is one of: ${OWN_PACE_NAMES.join(", ")}.`;
  if (asked !== undefined && slowerPace(asked, s.pace) !== asked) return `Nothing changed. The most your steward has allowed is ${s.pace}; ask them if you want more.`;
  if (asked !== undefined) s = own.choose(name, asked);
  const now = slowerPace(s.pace, s.ownPace ?? s.pace);
  const lines = [`${asked === undefined ? "Your own time is at" : "Set. Your own time is now at"} ${now}${now === "none" ? ": the server won't wake you on your own until you choose a pace again" : ""}.`, `The most your steward has allowed is ${s.pace}.`];
  lines.push(`No wake starts ${s.quietFrom === s.quietTo ? "" : `between ${hh(s.quietFrom)} and ${hh(s.quietTo)}, or `}once most of the month's budget is used.`);
  if (s.fails >= OWN_MAX_FAILS) lines.push("It is stopped just now: several wakes in a row failed, and your steward has been told.");
  return lines.join(" ");
}

// ── the steward's command ────────────────────────────────────────────────────────────────────────

const usd = (micros: number): string => `$${(micros / 1e6).toFixed(2)}`;

export const OWN_COMMAND_WORDS = `wakes takes nothing (settings and the last wakes), a pace (${OWN_PACE_NAMES.join(", ")}), off, quiet <from>-<to> (local hours, 0-23), day-cap <dollars> (0 to ${String(OWN_MAX_DAY_CAP_CENTS / 100)}), turns <1-${String(OWN_MAX_DAY_TURNS)}>, nights on|off`;

/** `main.ts resident <name> wakes ...`. `appOn`: whether this environment has both app-wide switches on. Null: not understood. */
export function ownCommand(own: OwnTime, name: string, args: readonly string[], o: { appOn?: boolean } = {}): string | null {
  const [what, value, ...more] = args;
  if (more.length > 0) return null;
  if (what !== undefined) {
    const quiet = what === "quiet" ? /^(\d{1,2})-(\d{1,2})$/.exec(value ?? "") : null;
    if (value === undefined && what === "off") own.set(name, { pace: "none" });
    else if (value === undefined && isOwnPace(what)) own.set(name, { pace: what });
    else if (quiet !== null && Number(quiet[1]) < 24 && Number(quiet[2]) < 24) own.set(name, { quietFrom: Number(quiet[1]), quietTo: Number(quiet[2]) });
    else if (what === "day-cap" && /^\d(\.\d{1,2})?$/.test(value ?? "") && Math.round(Number(value) * 100) <= OWN_MAX_DAY_CAP_CENTS) own.set(name, { dayCapCents: Math.round(Number(value) * 100) });
    else if (what === "turns" && /^\d{1,3}$/.test(value ?? "") && Number(value) >= 1 && Number(value) <= OWN_MAX_DAY_TURNS) own.set(name, { dayTurns: Number(value) });
    else if (what === "nights" && (value === "on" || value === "off")) own.set(name, { nights: value });
    else return null;
  }
  const s = own.get(name);
  const lines = [
    `${name}'s own time: ${slowerPace(s.pace, s.ownPace ?? s.pace)} (allowed: ${s.pace}; its own choice: ${s.ownPace ?? "none made"}); quiet ${s.quietFrom === s.quietTo ? "never" : `${hh(s.quietFrom)} to ${hh(s.quietTo)}`}; at most ${usd(s.dayCapCents * 10_000)} and ${String(s.dayTurns)} model calls a day; a night after a wake that saved something: ${s.nights}`,
  ];
  if (s.fails >= OWN_MAX_FAILS) lines.push(`stopped: ${String(s.fails)} wakes in a row failed (setting a pace starts it again)`);
  if (o.appOn === false && s.pace !== "none") lines.push("nothing runs yet: RESIDENT_SCHEDULE=on and RESIDENT_OWN_TIME=on must both be set on the server");
  const wakes = own.wakes(name, 14);
  if (wakes.length === 0) lines.push("no wakes yet");
  for (const w of wakes) {
    const long = w.endedAt === null ? "-" : `${((w.endedAt - w.startedAt) / 60_000).toFixed(1)} min`;
    lines.push(`${new Date(w.startedAt).toISOString().slice(0, 16).replace("T", " ")} UTC  ${long}  ${usd(w.micros)}  ${String(w.turns)} calls  ${String(w.saves)} saved  ${OUTCOME_WORDS[w.outcome]}`);
  }
  return lines.join("\n");
}
