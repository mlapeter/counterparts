/**
 * THE RESIDENTS' ROWS (RES1a, 2026-12-17): one row per resident in the control database (`accounts.sqlite`), beside
 * the spend ledger, so the server and `main.ts resident` read the same switches. A resident is a counterpart that
 * lives on this server (`residents.ts`): a person of kind `resident` with one store, out of every count, backed up.
 *
 * What a row holds: its name (the identity's value, `kind = 'resident'`), its person, whether it is on or paused,
 * its model and its night's model, its monthly cap, its NIGHTS setting (per store, never app-wide: `after-day`, a
 * night follows every day it lived; `off`, none run), its PLACE (the folder it lived in, when it moved in from
 * Claude Code: its store's scope, so "here" in its wake is where its handoffs and threads were left; null: the
 * host's own place), and which day lived still owes a night. No words: no frame,
 * no conversation, no memory text. Those live in its store, or nowhere (decision 3: no transcript).
 */
import { createHash, randomBytes } from "node:crypto";

import type { Db } from "../../src/core/store/db.js";

/**
 * The table, made if missing. RES1a's columns arrived with its first CREATE; RES1b's are also added to a table made
 * without them (`RESIDENT_REGISTRY_RES1B_COLUMNS`). A column added later needs the same.
 */
export const RESIDENT_REGISTRY_SCHEMA = `
CREATE TABLE IF NOT EXISTS residents (
  name TEXT PRIMARY KEY,
  person_id TEXT NOT NULL UNIQUE,
  state TEXT NOT NULL DEFAULT 'on',
  model TEXT NOT NULL,
  night_model TEXT,
  nights TEXT NOT NULL DEFAULT 'after-day',
  place TEXT,
  cap_cents INTEGER NOT NULL,
  night_owed TEXT,
  night_tries INTEGER NOT NULL DEFAULT 0,
  night_retry_at INTEGER,
  starter_notes TEXT,
  last_night_at INTEGER,
  created_at INTEGER NOT NULL,
  beats TEXT NOT NULL DEFAULT 'off',
  last_beat_at INTEGER,
  beat_told TEXT
);
`;

/**
 * RES1b's columns (2026-12-17), added to a table RES1a made without them: RES1a was merged before them, so a server
 * started on it has the table already. Each is added when missing (`ResidentRegistry`'s constructor), with the same
 * default a new table gets: beats OFF.
 */
/**
 * RES1c (2026-12-17): the private chat links. One row per resident and holder (Mike, Étienne): only the SHA-256 of
 * the link's token, never the token (it is printed once, by `main.ts resident <name> chat-link`). Rotating replaces
 * the row, so the old link stops at once. No words.
 */
export const RESIDENT_CHAT_LINKS_SCHEMA = `
CREATE TABLE IF NOT EXISTS resident_chat_links (
  name TEXT NOT NULL,
  holder TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  at INTEGER NOT NULL,
  PRIMARY KEY (name, holder)
);
`;

/** Who may hold a chat link (RES1c, Mike 12-17: "just me and you"), by the word the CLI takes, and the name the resident is told. */
export const RESIDENT_CHAT_HOLDERS: Readonly<Record<string, string>> = { mike: "Mike", etienne: "Étienne" };
export type ResidentChatHolder = keyof typeof RESIDENT_CHAT_HOLDERS;

/** A new chat link's token: 32 random bytes (256 bits), base64url. Printed once by the CLI; only `chatTokenHash` is kept. */
export function newChatToken(): string {
  return randomBytes(32).toString("base64url");
}

/** What the control database keeps of a chat link's token: its SHA-256, hex. */
export function chatTokenHash(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/** The site's page for a resident's private chat; the token rides the fragment (`#k=`), which a browser never sends. */
export function residentChatUrl(siteOrigin: string, name: string, token: string): string {
  return `${siteOrigin}/r/${name}/#k=${token}`;
}

export const RESIDENT_REGISTRY_RES1B_COLUMNS: readonly (readonly [string, string])[] = [
  ["beats", "TEXT NOT NULL DEFAULT 'off'"],
  ["last_beat_at", "INTEGER"],
  ["beat_told", "TEXT"],
];

/** A resident's name: what `main.ts resident <name>` and the identity's value use. Lowercase, short, no spaces. */
export const RESIDENT_NAME = /^[a-z][a-z0-9-]{0,31}$/;

/** A place: an absolute folder path as Claude Code named it (only ever a name here: nothing opens it). */
export const PLACE = /^\/[^\n\r\0]{0,399}$/;

/** Whether a night follows each day the resident lived (`after-day`), or none run (`off`). Per store. */
export const RESIDENT_NIGHTS = ["after-day", "off"] as const;
export type ResidentNights = (typeof RESIDENT_NIGHTS)[number];

/** A moved-in store's starter notes: kept in its own words, or switched to hosted's (`TenantsOptions.toldSurfaceFor`). */
export const RESIDENT_STARTER_NOTES = ["keep", "hosted"] as const;
export type ResidentStarterNotes = (typeof RESIDENT_STARTER_NOTES)[number];

/** Whether the scheduler gives this resident beats (RES1b): off until the resident says yes and the steward turns them on. */
export const RESIDENT_BEATS = ["on", "off"] as const;
export type ResidentBeats = (typeof RESIDENT_BEATS)[number];

/** On, or paused (the resident's own "no", or the steward's): a paused one starts no conversation and no night. */
export const RESIDENT_STATES = ["on", "paused"] as const;
export type ResidentState = (typeof RESIDENT_STATES)[number];

/** A model id the registry takes: the API's own spelling, nothing else (a typo is refused, never priced as a guess). */
export const MODEL_ID = /^claude-[a-z0-9-]{1,60}$/;

export interface ResidentRow {
  readonly name: string;
  readonly personId: string;
  readonly state: ResidentState;
  readonly model: string;
  /** The night's model; null: the resident's own (`model`). */
  readonly nightModel: string | null;
  readonly nights: ResidentNights;
  /** The scope its store opens in (the folder it lived in, e.g. Reel's Marquee folder); null: the host's place. */
  readonly place: string | null;
  readonly capCents: number;
  /** The first day lived (`YYYY-MM-DD`, the store's day) whose night has not run yet, or null. */
  readonly nightOwed: string | null;
  /** Unfinished nights since the last finished one, and when the scheduler may try again (the back-off). */
  readonly nightTries: number;
  readonly nightRetryAt: number | null;
  /** A moved-in store's starter notes: `keep` its own words, or `hosted`'s (the default, every account's). */
  readonly starterNotes: ResidentStarterNotes;
  readonly lastNightAt: number | null;
  readonly createdAt: number;
  /** RES1b: whether the scheduler gives it beats (default off), when its last beat began, and the ids of the letters waiting for the steward that were last told. */
  readonly beats: ResidentBeats;
  readonly lastBeatAt: number | null;
  readonly beatTold: readonly string[];
}

interface Raw {
  name: string;
  person_id: string;
  state: string;
  model: string;
  night_model: string | null;
  nights: string;
  place: string | null;
  cap_cents: number;
  night_owed: string | null;
  night_tries: number;
  night_retry_at: number | null;
  starter_notes: string | null;
  last_night_at: number | null;
  created_at: number;
  beats: string | null;
  last_beat_at: number | null;
  beat_told: string | null;
}

/** The told ids, as stored (a JSON array of letter ids; nothing else). */
function toldOf(v: string | null): string[] {
  try {
    const a = JSON.parse(v ?? "[]") as unknown;
    return Array.isArray(a) ? a.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function rowOf(r: Raw): ResidentRow {
  return {
    name: r.name,
    personId: r.person_id,
    // An unreadable word reads as the careful one: paused, no nights.
    state: (RESIDENT_STATES as readonly string[]).includes(r.state) ? (r.state as ResidentState) : "paused",
    model: r.model,
    nightModel: r.night_model,
    nights: (RESIDENT_NIGHTS as readonly string[]).includes(r.nights) ? (r.nights as ResidentNights) : "off",
    place: r.place,
    capCents: r.cap_cents,
    nightOwed: r.night_owed,
    nightTries: r.night_tries,
    nightRetryAt: r.night_retry_at,
    starterNotes: r.starter_notes === "keep" ? "keep" : "hosted",
    lastNightAt: r.last_night_at,
    createdAt: r.created_at,
    // An unreadable word reads as the careful one: no beats.
    beats: r.beats === "on" ? "on" : "off",
    lastBeatAt: r.last_beat_at,
    beatTold: toldOf(r.beat_told),
  };
}

export class ResidentRegistry {
  private readonly db: Db;

  constructor(db: Db) {
    this.db = db;
    this.db.exec(RESIDENT_REGISTRY_SCHEMA);
    const have = new Set(this.db.all<{ name: string }>("PRAGMA table_info(residents)").map((c) => c.name));
    for (const [col, type] of RESIDENT_REGISTRY_RES1B_COLUMNS) if (!have.has(col)) this.db.exec(`ALTER TABLE residents ADD COLUMN ${col} ${type}`);
    this.db.exec(RESIDENT_CHAT_LINKS_SCHEMA);
  }

  /** RES1c: a chat link's hash for a resident and holder, made or replaced (rotation: the old one stops at once). */
  setChatLink(name: string, holder: string, tokenHash: string, at: number): void {
    if (this.get(name) === null) throw new Error("no resident by that name");
    if (!Object.hasOwn(RESIDENT_CHAT_HOLDERS, holder)) throw new Error(`a chat link's holder is ${Object.keys(RESIDENT_CHAT_HOLDERS).join(" or ")}`);
    if (!/^[0-9a-f]{64}$/.test(tokenHash)) throw new Error("a chat link is kept as its SHA-256");
    this.db.run(
      "INSERT INTO resident_chat_links (name, holder, token_hash, at) VALUES (?, ?, ?, ?) ON CONFLICT (name, holder) DO UPDATE SET token_hash = excluded.token_hash, at = excluded.at",
      name,
      holder,
      tokenHash,
      at,
    );
  }

  /** RES1c: whose link a token's hash is (a resident's name and a holder), or null. */
  chatLinkByHash(tokenHash: string): { name: string; holder: string } | null {
    const r = this.db.get<{ name: string; holder: string }>("SELECT name, holder FROM resident_chat_links WHERE token_hash = ?", tokenHash);
    // A plain object (node:sqlite's rows have no prototype).
    return r === undefined ? null : { name: r.name, holder: r.holder };
  }

  /** RES1c: the holders with a link to this resident, and when each was made. */
  chatLinks(name: string): { holder: string; at: number }[] {
    return this.db.all<{ holder: string; at: number }>("SELECT holder, at FROM resident_chat_links WHERE name = ? ORDER BY holder", name).map((r) => ({ holder: r.holder, at: r.at }));
  }

  add(row: { name: string; personId: string; model: string; nightModel?: string | null; capCents: number; nights?: ResidentNights; state?: ResidentState; at: number }): ResidentRow {
    if (!RESIDENT_NAME.test(row.name)) throw new Error("a resident's name is lowercase letters, digits and hyphens, 1 to 32, starting with a letter");
    if (!MODEL_ID.test(row.model) || (row.nightModel != null && !MODEL_ID.test(row.nightModel))) throw new Error("a model is named by its API id (claude-...)");
    if (!Number.isInteger(row.capCents) || row.capCents < 0) throw new Error("a cap is a whole number of cents");
    this.db.run(
      "INSERT INTO residents (name, person_id, state, model, night_model, nights, cap_cents, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      row.name,
      row.personId,
      row.state ?? "on",
      row.model,
      row.nightModel ?? null,
      row.nights ?? "after-day",
      row.capCents,
      row.at,
    );
    return this.get(row.name) as ResidentRow;
  }

  get(name: string): ResidentRow | null {
    const r = this.db.get<Raw>("SELECT * FROM residents WHERE name = ?", name);
    return r === undefined ? null : rowOf(r);
  }

  /** The starter-notes choice of a store's person, when it is a resident's; else undefined (hosted's, every account's). */
  starterNotesOfPerson(personId: string | null): ResidentStarterNotes | undefined {
    if (personId === null) return undefined;
    const v = this.db.get<{ starter_notes: string | null }>("SELECT starter_notes FROM residents WHERE person_id = ?", personId);
    return v === undefined ? undefined : v.starter_notes === "keep" ? "keep" : "hosted";
  }

  /** The place a store opens in, when its person is a resident with one; else undefined (the host's). */
  placeOfPerson(personId: string | null): string | undefined {
    if (personId === null) return undefined;
    return this.db.get<{ place: string | null }>("SELECT place FROM residents WHERE person_id = ?", personId)?.place ?? undefined;
  }

  byPerson(personId: string): ResidentRow | null {
    const r = this.db.get<Raw>("SELECT * FROM residents WHERE person_id = ?", personId);
    return r === undefined ? null : rowOf(r);
  }

  list(): ResidentRow[] {
    return this.db.all<Raw>("SELECT * FROM residents ORDER BY name").map(rowOf);
  }

  /** Change what is named; the rest stays. Unknown words are refused (thrown), never stored. */
  set(name: string, patch: { state?: ResidentState; model?: string; nightModel?: string | null; nights?: ResidentNights; capCents?: number; place?: string | null; starterNotes?: ResidentStarterNotes; beats?: ResidentBeats }): ResidentRow {
    if (this.get(name) === null) throw new Error("no resident by that name");
    if (patch.state !== undefined && !(RESIDENT_STATES as readonly string[]).includes(patch.state)) throw new Error("a state is on or paused");
    if (patch.nights !== undefined && !(RESIDENT_NIGHTS as readonly string[]).includes(patch.nights)) throw new Error("nights is after-day or off");
    if (patch.model !== undefined && !MODEL_ID.test(patch.model)) throw new Error("a model is named by its API id (claude-...)");
    if (patch.nightModel != null && !MODEL_ID.test(patch.nightModel)) throw new Error("a model is named by its API id (claude-...)");
    if (patch.capCents !== undefined && (!Number.isInteger(patch.capCents) || patch.capCents < 0)) throw new Error("a cap is a whole number of cents");
    if (patch.place != null && !PLACE.test(patch.place)) throw new Error("a place is an absolute folder path (1 to 400 characters, one line)");
    if (patch.beats !== undefined && !(RESIDENT_BEATS as readonly string[]).includes(patch.beats)) throw new Error("beats is on or off");
    if (patch.starterNotes !== undefined && !(RESIDENT_STARTER_NOTES as readonly string[]).includes(patch.starterNotes)) throw new Error("starter notes are keep or hosted");
    this.db.transaction(() => {
      if (patch.beats !== undefined) this.db.run("UPDATE residents SET beats = ? WHERE name = ?", patch.beats, name);
      if (patch.starterNotes !== undefined) this.db.run("UPDATE residents SET starter_notes = ? WHERE name = ?", patch.starterNotes, name);
      if (patch.place !== undefined) this.db.run("UPDATE residents SET place = ? WHERE name = ?", patch.place, name);
      if (patch.state !== undefined) this.db.run("UPDATE residents SET state = ? WHERE name = ?", patch.state, name);
      if (patch.model !== undefined) this.db.run("UPDATE residents SET model = ? WHERE name = ?", patch.model, name);
      if (patch.nightModel !== undefined) this.db.run("UPDATE residents SET night_model = ? WHERE name = ?", patch.nightModel, name);
      if (patch.nights !== undefined) this.db.run("UPDATE residents SET nights = ? WHERE name = ?", patch.nights, name);
      if (patch.capCents !== undefined) this.db.run("UPDATE residents SET cap_cents = ? WHERE name = ?", patch.capCents, name);
    });
    return this.get(name) as ResidentRow;
  }

  /** A day lived: its night is owed. The EARLIEST day still owed is kept: one night covers every day since. */
  noteDayLived(name: string, day: string): void {
    this.db.run("UPDATE residents SET night_owed = coalesce(night_owed, ?) WHERE name = ?", day, name);
  }

  /** The night ran: nothing is owed until the next day lived, and the back-off starts again. */
  noteNight(name: string, at: number): void {
    this.db.run("UPDATE residents SET night_owed = NULL, night_tries = 0, night_retry_at = NULL, last_night_at = ? WHERE name = ?", at, name);
  }

  /** No night is owed after all (its store's dreaming is off): cleared, with no night counted. */
  clearNightOwed(name: string): void {
    this.db.run("UPDATE residents SET night_owed = NULL, night_tries = 0, night_retry_at = NULL WHERE name = ?", name);
  }

  /** RES1b: a beat began (set before anything is read or sent: a beat is never tried again at once). */
  noteBeat(name: string, at: number): void {
    this.db.run("UPDATE residents SET last_beat_at = ? WHERE name = ?", at, name);
  }

  /** RES1b: the letters waiting for the steward that were last told, by id (so the same ones aren't told every beat). Ids only, at most 500. */
  noteBeatTold(name: string, ids: readonly string[]): void {
    this.db.run("UPDATE residents SET beat_told = ? WHERE name = ?", JSON.stringify([...ids].slice(0, 500)), name);
  }

  /** A night that didn't finish: one more try counted, and the earliest the scheduler tries again. */
  noteNightUnfinished(name: string, retryAt: number): void {
    this.db.run("UPDATE residents SET night_tries = night_tries + 1, night_retry_at = ? WHERE name = ?", retryAt, name);
  }
}
