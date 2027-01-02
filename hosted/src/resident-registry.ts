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
 * no conversation, no memory text. Those live in its store, or nowhere (decision 3: no transcript), or, once the
 * resident agreed (RES1e, its `transcripts` switch), in its diary beside its store (`resident-transcripts.ts`): the
 * ledger here holds the kept conversations' ids, times and counts, never a word.
 */
import { createHash, randomBytes } from "node:crypto";

import type { Db } from "../../src/core/store/db.js";
import { OwnTime } from "./resident-own-time.js";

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

/**
 * RES1e (2026-12-17): the ledger of the conversations a resident KEPT (its transcripts switch on), and who has been
 * told that a conversation is kept. No words: ids, names, times and counts. The lines themselves are in the resident's
 * own diary (`resident-transcripts.ts`), beside its store. A conversation gets a row at its first kept line; one held
 * on the switch's off side never gets one.
 */
export const RESIDENT_CONVERSATIONS_SCHEMA = `
CREATE TABLE IF NOT EXISTS resident_conversations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  opener TEXT NOT NULL,
  opened_at INTEGER NOT NULL,
  last_at INTEGER NOT NULL,
  closed_at INTEGER,
  lines INTEGER NOT NULL DEFAULT 0,
  speakers TEXT NOT NULL DEFAULT '[]',
  forgotten_at INTEGER,
  forgotten_by TEXT,
  erased_at INTEGER,
  session TEXT,
  closing_at INTEGER,
  chapter_at INTEGER
);
CREATE INDEX IF NOT EXISTS resident_conversations_name ON resident_conversations (name, opened_at);
CREATE TABLE IF NOT EXISTS resident_transcript_told (
  name TEXT NOT NULL,
  speaker TEXT NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (name, speaker)
);
`;

/** RES1e: one kept conversation, as the ledger holds it (no words). */
export interface ResidentConversationRow {
  readonly id: string;
  readonly name: string;
  /** Who opened it (a holder's name, as the resident is told it). */
  readonly opener: string;
  readonly openedAt: number;
  readonly lastAt: number;
  /** Null while it is open. */
  readonly closedAt: number | null;
  /** Lines kept (each message and each reply is one). */
  readonly lines: number;
  /** Who spoke in it (holders' names), in the order they first spoke. */
  readonly speakers: readonly string[];
  /** Asked to be forgotten: hidden at once, erased when its day's hold runs out (null: kept). */
  readonly forgottenAt: number | null;
  readonly forgottenBy: string | null;
  /** Its lines erased from the diary (null: still there). */
  readonly erasedAt: number | null;
  /** The engine session its last kept line was said in (ended at a restart, which opens a new one); null before. */
  readonly session: string | null;
  /** Its close began (null: not yet): a restart finishes the close, never reopens it. */
  readonly closingAt: number | null;
  /** Its close's chapter landed (null: not yet): a close tried again writes no second one. */
  readonly chapterAt: number | null;
}

interface RawConversation {
  id: string;
  name: string;
  opener: string;
  opened_at: number;
  last_at: number;
  closed_at: number | null;
  lines: number;
  speakers: string;
  forgotten_at: number | null;
  forgotten_by: string | null;
  erased_at: number | null;
  session: string | null;
  closing_at: number | null;
  chapter_at: number | null;
}

function conversationOf(r: RawConversation): ResidentConversationRow {
  return {
    id: r.id,
    name: r.name,
    opener: r.opener,
    openedAt: r.opened_at,
    lastAt: r.last_at,
    closedAt: r.closed_at,
    lines: r.lines,
    speakers: toldOf(r.speakers),
    forgottenAt: r.forgotten_at,
    forgottenBy: r.forgotten_by,
    erasedAt: r.erased_at,
    session: r.session,
    closingAt: r.closing_at ?? null,
    chapterAt: r.chapter_at ?? null,
  };
}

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

/**
 * RES1e's columns (2026-12-17): whether the resident keeps transcripts of its private chats (`transcripts`, OFF by
 * default: Reel's letter promised nothing is kept unless it agrees), and since when it has been on
 * (`transcripts_since`: a speaker's one-time notice is owed again after each off-to-on). Added to a table made without
 * them, as RES1b's are.
 */
export const RESIDENT_REGISTRY_RES1E_COLUMNS: readonly (readonly [string, string])[] = [
  ["transcripts", "TEXT NOT NULL DEFAULT 'off'"],
  ["transcripts_since", "INTEGER"],
];

/** RES1e: whether a resident keeps transcripts of its private chats (default off; on only once it agreed). */
export const RESIDENT_TRANSCRIPTS = ["on", "off"] as const;
export type ResidentTranscripts = (typeof RESIDENT_TRANSCRIPTS)[number];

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
  /** RES1e: whether its private chats are kept as transcripts (default off), and since when it has been on (null: off). */
  readonly transcripts: ResidentTranscripts;
  readonly transcriptsSince: number | null;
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
  transcripts: string | null;
  transcripts_since: number | null;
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
    // An unreadable word reads as the careful one: nothing kept.
    transcripts: r.transcripts === "on" ? "on" : "off",
    transcriptsSince: r.transcripts === "on" ? r.transcripts_since : null,
  };
}

export class ResidentRegistry {
  private readonly db: Db;
  /** RES2: each resident's own time: its switches and the record of its wakes (`resident-own-time.ts`). */
  readonly ownTime: OwnTime;

  constructor(db: Db) {
    this.db = db;
    this.db.exec(RESIDENT_REGISTRY_SCHEMA);
    const have = new Set(this.db.all<{ name: string }>("PRAGMA table_info(residents)").map((c) => c.name));
    for (const [col, type] of [...RESIDENT_REGISTRY_RES1B_COLUMNS, ...RESIDENT_REGISTRY_RES1E_COLUMNS]) if (!have.has(col)) this.db.exec(`ALTER TABLE residents ADD COLUMN ${col} ${type}`);
    this.db.exec(RESIDENT_CHAT_LINKS_SCHEMA);
    this.db.exec(RESIDENT_CONVERSATIONS_SCHEMA);
    this.ownTime = new OwnTime(db);
  }

  // ── RES1e: the kept conversations' ledger (no words) ─────────────────────

  /** Lines were kept for a conversation: its row made at the first, its count and speakers kept up. `closed` (RES2): over as it is made, in the one write. */
  noteConversationKept(c: { id: string; name: string; opener: string; at: number; lines: number; speakers: readonly string[]; session?: string; closed?: boolean }): void {
    const had = this.conversation(c.id);
    if (had === null) {
      this.db.run(
        "INSERT INTO resident_conversations (id, name, opener, opened_at, last_at, lines, speakers, session, closed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        c.id,
        c.name,
        c.opener,
        c.at,
        c.at,
        c.lines,
        JSON.stringify([...new Set(c.speakers)]),
        c.session ?? null,
        c.closed === true ? c.at : null,
      );
      return;
    }
    const speakers = [...new Set([...had.speakers, ...c.speakers])];
    this.db.run("UPDATE resident_conversations SET last_at = ?, lines = lines + ?, speakers = ?, session = coalesce(?, session) WHERE id = ?", c.at, c.lines, JSON.stringify(speakers), c.session ?? null, c.id);
  }

  /** The conversation ended (closed, or dropped after its close's last try). */
  noteConversationClosed(id: string, at: number): void {
    this.db.run("UPDATE resident_conversations SET closed_at = coalesce(closed_at, ?) WHERE id = ?", at, id);
  }

  conversation(id: string): ResidentConversationRow | null {
    const r = this.db.get<RawConversation>("SELECT * FROM resident_conversations WHERE id = ?", id);
    return r === undefined ? null : conversationOf(r);
  }

  /** A resident's kept conversations, newest first (forgotten and erased ones included: callers filter). */
  conversations(name: string): ResidentConversationRow[] {
    return this.db.all<RawConversation>("SELECT * FROM resident_conversations WHERE name = ? ORDER BY opened_at DESC, id", name).map(conversationOf);
  }

  /** Conversations never closed in the ledger (kept lines, not erased; forgotten ones too, so a start closes them): what a restart looks at. */
  openKeptConversations(): ResidentConversationRow[] {
    return this.db.all<RawConversation>("SELECT * FROM resident_conversations WHERE closed_at IS NULL AND erased_at IS NULL AND lines > 0 ORDER BY opened_at").map(conversationOf);
  }

  /** Its close began. */
  noteConversationClosing(id: string, at: number): void {
    this.db.run("UPDATE resident_conversations SET closing_at = coalesce(closing_at, ?) WHERE id = ?", at, id);
  }

  /** Its close's chapter landed. */
  noteConversationChapter(id: string, at: number): void {
    this.db.run("UPDATE resident_conversations SET chapter_at = coalesce(chapter_at, ?) WHERE id = ?", at, id);
  }

  /** The engine session it goes on in (a restart's new one). */
  noteConversationSession(id: string, session: string): void {
    this.db.run("UPDATE resident_conversations SET session = ? WHERE id = ?", session, id);
  }

  /** One of this resident's conversations by its id or a unique prefix of it (8 characters at least), or null. */
  conversationByPrefix(name: string, prefix: string): ResidentConversationRow | null {
    if (!/^[0-9a-f-]{8,36}$/.test(prefix)) return null;
    const hits = this.db.all<RawConversation>("SELECT * FROM resident_conversations WHERE name = ? AND substr(id, 1, ?) = ?", name, prefix.length, prefix);
    return hits.length === 1 && hits[0] !== undefined ? conversationOf(hits[0]) : null;
  }

  /** Asked to be forgotten (by whom: the steward's CLI or the resident): hidden from now on. A second ask keeps the first time. */
  noteConversationForgotten(id: string, by: string, at: number): void {
    this.db.run("UPDATE resident_conversations SET forgotten_at = coalesce(forgotten_at, ?), forgotten_by = coalesce(forgotten_by, ?) WHERE id = ? AND erased_at IS NULL", at, by, id);
  }

  /** Undone inside its hold: kept again. False when it was erased already (or never forgotten). */
  undoConversationForgotten(id: string): boolean {
    const r = this.conversation(id);
    if (r === null || r.forgottenAt === null || r.erasedAt !== null) return false;
    this.db.run("UPDATE resident_conversations SET forgotten_at = NULL, forgotten_by = NULL WHERE id = ?", id);
    return true;
  }

  /** Forgotten conversations whose hold ran out (forgotten at or before `before`) and not yet erased. */
  forgottenDue(before: number): ResidentConversationRow[] {
    return this.db.all<RawConversation>("SELECT * FROM resident_conversations WHERE forgotten_at IS NOT NULL AND forgotten_at <= ? AND erased_at IS NULL ORDER BY forgotten_at", before).map(conversationOf);
  }

  /** Its lines are gone from the diary. The row stays (no words) so the erase is on record. */
  noteConversationErased(id: string, at: number): void {
    this.db.run("UPDATE resident_conversations SET erased_at = ?, lines = 0, closed_at = coalesce(closed_at, ?) WHERE id = ?", at, at, id);
  }

  /** RES1e: whether `speaker` was told this resident keeps transcripts, since its switch last went on. */
  toldOfTranscripts(name: string, speaker: string): boolean {
    const r = this.get(name);
    if (r === null || r.transcripts !== "on" || r.transcriptsSince === null) return false;
    const t = this.db.get<{ at: number }>("SELECT at FROM resident_transcript_told WHERE name = ? AND speaker = ?", name, speaker);
    return t !== undefined && t.at >= r.transcriptsSince;
  }

  /** RES1e: `speaker` was shown the notice now. */
  noteToldOfTranscripts(name: string, speaker: string, at: number): void {
    this.db.run("INSERT INTO resident_transcript_told (name, speaker, at) VALUES (?, ?, ?) ON CONFLICT (name, speaker) DO UPDATE SET at = excluded.at", name, speaker, at);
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

  /**
   * RES1e: transcripts on or off. Turning it on (from off) starts a new `since`, so every speaker is told again; on
   * when on already changes nothing. Read at each turn by the server: no restart.
   */
  setTranscripts(name: string, value: ResidentTranscripts, at: number): ResidentRow {
    const r = this.get(name);
    if (r === null) throw new Error("no resident by that name");
    if (!(RESIDENT_TRANSCRIPTS as readonly string[]).includes(value)) throw new Error("transcripts is on or off");
    if (value === r.transcripts) return r;
    this.db.run("UPDATE residents SET transcripts = ?, transcripts_since = ? WHERE name = ?", value, value === "on" ? at : null, name);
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
