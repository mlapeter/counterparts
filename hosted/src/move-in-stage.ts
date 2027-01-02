/**
 * THE MOVE-IN'S STAGING: from an uploaded file to a fresh store built by this
 * server (UP1, rewritten after the #939 security review, H2 and M1).
 *
 * A LOGICAL REBUILD, NEVER AN ADOPTION. The uploaded file is never opened as a
 * store and none of its schema survives: a fresh store is made here from this
 * server's own DDL, the upload is ATTACHed read-only (`immutable=1`), and only
 * the columns this server knows, of the tables this server knows, are copied
 * across (`INSERT INTO main.t (cols) SELECT cols FROM up.t NOT INDEXED`). Its
 * indexes, triggers, views, CHECKs, `sqlite_stat*` and unknown tables are never
 * created, so nothing in the file can run on a later write (H2: an attacker's
 * expression index cost 1.5 s and ~1 GB per write on the shared loop).
 *
 * WHAT IS READ BEFORE ANYTHING ELSE (M1): the first statement on the file is
 * `SELECT type, name, tbl_name, sql FROM up.sqlite_master`, on a connection
 * with `trusted_schema=OFF`, `cell_size_check=ON` and (Node) DEFENSIVE. A
 * virtual table anywhere, a known name that isn't a plain table, or a known
 * column that is GENERATED (it would compute on read) refuses the file. No
 * `quick_check` ever runs on the file: it would evaluate the file's own index
 * expressions. It runs on the rebuilt database instead.
 *
 * SAME FORMAT ONLY. A file at another schema version is refused: copying an
 * older file into today's tables would skip its migrations' data steps, and
 * migrating it in place would run them against the file's own schema. The
 * person updates Counterparts on their computer and exports again.
 *
 * WHAT TRAVELS. Every row of every table but `gate_session` (per-session recall
 * state, R1 §3) and sync's own (`NOT_COPIED`), and every `meta` row but the schema stamp and the night
 * setting hosted owns (`dream.setting*`: an imported "auto" or a local routine's
 * choice must not override hosted's default). Then ids and core vocabularies
 * are checked on the rebuilt rows (a path is built from an id and a kind, H1).
 *
 * PERSON CARDS DON'T (2026-12-31). Hosted has no person cards: nothing here
 * writes one, and nothing here switches them on or off. So a memory that had
 * them on a computer arrives without them: not the two switches, not a card's
 * record, not the night's notes of its card runs, and not the facts a night
 * wrote for a card (`cardFactOf`, source `dreamed`: rows that exist only for a card), with every
 * row that goes with one. The memories those facts were written from, the
 * people's own records and each memory's link to them all travel, and so does
 * a memory the counterpart put on a card itself, which is an ordinary memory.
 * The answer counts the cards left behind (`cards`), so the page can say so,
 * and how many of those facts the computer's own count took (`cardFacts`), so
 * the page can say why its number is lower. A memory that corrected such a
 * fact travels without its pointer at it (`META_OF_A_MEMORY`).
 * The reason for the facts: a server before person cards holds a fact as an
 * ordinary memory, and deleting the memory it was written from leaves it.
 *
 * IN A CHILD PROCESS (M1, M3). `move-in-stage-bin.ts` runs `stageFile` with a
 * SQLite heap limit (process-wide, so never in the server) and builds the word
 * index and vectors in the staged store's `cache/`, so the server's loop never
 * pays for it: a 100 MB store's `rebuildCache` measured 21 s (NOTES). The
 * answer is one JSON line of fixed vocabulary; never an error's text.
 */
import { createReadStream, createWriteStream, closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, renameSync, rmSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { createGunzip } from "node:zlib";

import { openEmbedder } from "../../src/adapters/claude-code/embed-client.js";
import { withEmbedderDefault } from "../../src/adapters/config.js";
import { ENCRYPTED_EXPORT_HEAD } from "../../src/adapters/cli/export.js";
import { MOVE_UP_VERSION_KEY } from "../../src/adapters/cli/move-up.js";
import { AUTO_RESET_KEY, AUTO_RESET_NOTICE_KEY, CARDS_ASK_KEY, CARDS_NIGHT_PREFIX, CARDS_TRIED_KEY, DREAMING_SETTING_KEY } from "../../src/core/dream/index.js";
import { CARDS_SHOW_KEY, CARDS_WRITING_KEY, PERSON_CARD_PREFIX } from "../../src/core/person-card.js";
import { cardFactOf } from "../../src/core/store/card-fact.js";
import { BIRTH_ROUTES, DATABASE_FILE, PROSE_TYPES, SCHEMA_VERSION, SUBJECT_KINDS, Store } from "../../src/core/store/index.js";
import { openDb, runtimeIsBun } from "../../src/core/store/db.js";
import { SYNC_TABLES } from "../../src/core/sync/tables.js";
import { HOSTED_NIGHTS_V2_AUTO_WORDS, LOCAL_V2_EARLIER_WORDS, SERVER_MADE_WORDS, TOLD_BODY_PREFIX, TOLD_REVISE_REASONS, toldSet, toldV1Words } from "../../src/core/told.js";
import { MEMORY_SOURCES } from "../../src/core/types.js";
import type { Band, Kind } from "../../src/core/types.js";

const SQLITE_MAGIC = "SQLite format 3\u0000";
const GZIP_MAGIC = Buffer.from([0x1f, 0x8b]);

/** The refusals staging can give: keys of `MOVE_IN_WORDS`, so the words stay in one place. */
export type StageRefusal = "tooBig" | "encrypted" | "notMemory" | "damaged" | "newer" | "older" | "failed";

/** What staging answers: the counts it measured, or a refusal with its HTTP status and (for the log) which check. */
export type StageAnswer =
  | { readonly ok: true; readonly memories: number; readonly lived: number; readonly bytes: number; /** People whose card was left behind; absent when there were none. */ readonly cards?: number; /** Of the facts left with them, those the computer's count took (not retired, not deleted or waiting to be). Absent when none. */ readonly cardFacts?: number }
  | { readonly ok: false; readonly status: number; readonly key: StageRefusal; readonly where?: string };

const no = (status: number, key: StageRefusal, where?: string): StageAnswer => (where === undefined ? { ok: false, status, key } : { ok: false, status, key, where });

/** This server's own Counterparts version (the repo's package.json), or null. */
export function serverPackageVersion(): string | null {
  try {
    const v = (JSON.parse(readFileSync(fileURLToPath(new URL("../../package.json", import.meta.url)), "utf8")) as { version?: unknown }).version;
    return typeof v === "string" ? v : null;
  } catch {
    return null;
  }
}

/** Is `a` a newer version than `b`? Only plain `x.y.z` heads compare; anything else is "can't tell" (false). */
export function newerVersion(a: string, b: string): boolean {
  const parse = (v: string): number[] | null => {
    const m = /^(\d+)\.(\d+)\.(\d+)/.exec(v);
    return m === null ? null : [Number(m[1]), Number(m[2]), Number(m[3])];
  };
  const x = parse(a);
  const y = parse(b);
  if (x === null || y === null) return false;
  for (let i = 0; i < 3; i++) if (x[i]! !== y[i]!) return x[i]! > y[i]!;
  return false;
}

// ── emptiness (L1) ───────────────────────────────────────────────────────────

/** Every body a starter memory has been planted with, on either surface, in any set. */
function plantedBodies(): Set<string> {
  const out = new Set<string>();
  // The demo's too (TRY7): a Save plants two of them into the account it makes (`told.ts#plantCarried`).
  for (const surface of ["hosted", "local", "demo"] as const) {
    for (const m of toldSet(surface)) out.add(m.body);
    if (surface !== "demo") for (const w of toldV1Words(surface)) for (const b of w.bodies) out.add(b);
  }
  for (const bodies of HOSTED_NIGHTS_V2_AUTO_WORDS.values()) for (const b of bodies) out.add(b);
  for (const bodies of LOCAL_V2_EARLIER_WORDS.values()) for (const b of bodies) out.add(b);
  for (const b of SERVER_MADE_WORDS.values()) out.add(b);
  return out;
}

/**
 * MEMORIES THAT AREN'T STARTERS AS PLANTED, in a database (the one place both
 * emptiness checks ask): every row that isn't `told`, and a `told` row whose
 * words were changed. The engine changes words only through a version, so a
 * version other than a set revision (v1 to v2, v2 to v3: `TOLD_REVISE_REASONS`) is a change. So is a body that no
 * set planted AND that has lost the starters' "Told, not lived: " opening: the
 * opening is the test rather than the exact words, because wordings planted
 * between releases (HN1's, 11-04) were never frozen here, and an empty account
 * still holding one must not read as full. Opened normally, so a WAL it has is
 * read too.
 */
export function livedMemories(dbPath: string): number {
  const db = openDb(dbPath);
  try {
    let n = db.get<{ n: number }>("SELECT COUNT(*) AS n FROM memories WHERE source IS NOT 'told'")?.n ?? 0;
    const planted = plantedBodies();
    const told = db.all<{ body: string; changes: number }>(
      `SELECT m.body AS body, (SELECT COUNT(*) FROM versions v WHERE v.memory_id = m.id${TOLD_REVISE_REASONS.map(() => " AND v.reason IS NOT ?").join("")}) AS changes FROM memories m WHERE m.source = 'told'`,
      ...TOLD_REVISE_REASONS,
    );
    for (const r of told) if (r.changes > 0 || (!planted.has(r.body) && !r.body.startsWith(TOLD_BODY_PREFIX))) n += 1;
    return n;
  } finally {
    db.close();
  }
}

// ── the raw connection ───────────────────────────────────────────────────────

interface RawStatement {
  all(...params: unknown[]): unknown[];
  run(...params: unknown[]): unknown;
  finalize?(): void;
}
interface RawDb {
  exec(sql: string): void;
  prepare(sql: string): RawStatement;
  close(): void;
  enableDefensive?(on: boolean): void;
}

const require_ = createRequire(import.meta.url);

/** A read-write connection that takes `file:` names (for the ATTACH), DEFENSIVE where the driver offers it. */
function openRaw(path: string): RawDb {
  if (runtimeIsBun()) {
    const { Database, constants } = require_("bun:sqlite") as { Database: new (p: string, o?: unknown) => RawDb; constants: Record<string, number> };
    return new Database(path, (constants["SQLITE_OPEN_READWRITE"] ?? 0x02) | (constants["SQLITE_OPEN_CREATE"] ?? 0x04) | (constants["SQLITE_OPEN_URI"] ?? 0x40));
  }
  const builtin = (process as { getBuiltinModule?: (id: string) => unknown }).getBuiltinModule;
  const mod = (typeof builtin === "function" ? builtin.call(process, "node:sqlite") : require_("node:sqlite")) as { DatabaseSync: new (p: string, o?: unknown) => RawDb };
  const raw = new mod.DatabaseSync(path, { defensive: true });
  raw.enableDefensive?.(true);
  return raw;
}

function rows<T>(raw: RawDb, sql: string, ...params: unknown[]): T[] {
  const st = raw.prepare(sql);
  try {
    return st.all(...params) as T[];
  } finally {
    st.finalize?.();
  }
}

const q = (name: string): string => `"${name.replace(/"/g, '""')}"`;

// ── the vocabularies a row must use (checked on the rebuilt rows) ───────────

const KINDS = ["self", "person", "entity", "skill", "place", "fact"] as const satisfies readonly Kind[];
const BANDS = ["episodic", "semantic", "identity"] as const satisfies readonly Band[];
// Every member of each union is listed: a Kind or Band added in core fails to compile here until it is.
const kindsComplete: Exclude<Kind, (typeof KINDS)[number]> extends never ? true : never = true;
const bandsComplete: Exclude<Band, (typeof BANDS)[number]> extends never ? true : never = true;
void kindsComplete;
void bandsComplete;

/** A memory's id, as the engine accepts one (`mem|epi|sch`, then one plain segment). */
const MEMORY_REF = /^(?:mem|epi|sch)_[A-Za-z0-9_-]{1,64}$/;
/** Any other engine id (`drm_`, `rfl_`, `fel_`, `trt_`, `ctr_`, …). */
const ENGINE_ID = /^[a-z]{3}_[A-Za-z0-9_-]{1,64}$/;

/**
 * Columns that hold a memory's id, by table (null allowed). Only the ones whose
 * writers put nothing else there: a looser column would refuse a real store,
 * and what a path is built from (a memory's id and kind, a night's id) is
 * checked either way.
 */
const MEMORY_REFS: readonly (readonly [string, string])[] = [
  ["memories", "superseded_by"],
  ["versions", "memory_id"],
  ["edges", "src"],
  ["edges", "dst"],
  ["feelings", "memory_id"],
  ["traits", "memory_id"],
  ["prospective", "memory_id"],
  ["memory_tags", "memory_id"],
  ["memory_subjects", "memory_id"],
  ["cue_edges", "memory_id"],
];
/** Columns that hold another engine id: a night's (a file is named by it), a feeling's, a trait's. */
const ENGINE_IDS: readonly (readonly [string, string])[] = [
  ["dreams", "id"],
  ["reflections", "id"],
  ["feelings", "id"],
  ["traits", "id"],
];

/** The first rule a rebuilt row breaks, as `table.column`, or null. Never the value. */
function badRow(raw: RawDb, tables: ReadonlySet<string>, columns: ReadonlyMap<string, ReadonlySet<string>>): string | null {
  const inList = (list: readonly string[], v: unknown): boolean => typeof v === "string" && list.includes(v);
  const memories = rows<{ id: unknown; type: unknown; kind: unknown; band: unknown; source: unknown; subject_kind: unknown; birth_route: unknown }>(
    raw,
    "SELECT id, type, kind, band, source, subject_kind, birth_route FROM main.memories",
  );
  for (const m of memories) {
    if (typeof m.id !== "string" || !MEMORY_REF.test(m.id)) return "memories.id";
    if (!inList(PROSE_TYPES, m.type)) return "memories.type";
    if (!inList(KINDS, m.kind)) return "memories.kind";
    if (!inList(BANDS, m.band)) return "memories.band";
    if (m.source !== null && !inList(MEMORY_SOURCES, m.source)) return "memories.source";
    if (m.subject_kind !== null && !inList(SUBJECT_KINDS, m.subject_kind)) return "memories.subject_kind";
    if (m.birth_route !== null && !inList(BIRTH_ROUTES, m.birth_route)) return "memories.birth_route";
  }
  const check = (pairs: readonly (readonly [string, string])[], shape: RegExp): string | null => {
    for (const [t, c] of pairs) {
      if (!tables.has(t) || columns.get(t)?.has(c) !== true) continue;
      for (const r of rows<{ v: unknown }>(raw, `SELECT ${q(c)} AS v FROM main.${q(t)} WHERE ${q(c)} IS NOT NULL`)) {
        if (typeof r.v !== "string" || !shape.test(r.v)) return `${t}.${c}`;
      }
    }
    return null;
  };
  return check(MEMORY_REFS, MEMORY_REF) ?? check(ENGINE_IDS, ENGINE_ID);
}

// ── staging ──────────────────────────────────────────────────────────────────

/**
 * The `meta` keys that never travel: the fresh store's own stamp, the night setting hosted owns, and person cards'
 * two switches with the night's note of what it last asked about them (hosted's are its own: absent, which is off).
 */
export const META_KEPT_HERE: readonly string[] = ["schemaVersion", DREAMING_SETTING_KEY, AUTO_RESET_KEY, AUTO_RESET_NOTICE_KEY, CARDS_WRITING_KEY, CARDS_SHOW_KEY, CARDS_ASK_KEY, CARDS_TRIED_KEY];

/** `meta` rows that never travel, by how their key starts: each person's card record, and each night's record of its card run (an undo would write records from it). */
export const META_PREFIXES_LEFT: readonly string[] = [PERSON_CARD_PREFIX, CARDS_NIGHT_PREFIX];

/**
 * The oldest store format a file may have. 16 added only sync's own tables, which never travel, so a 15's rows go into
 * this build's tables as they are: brought up to date by being copied. Everyone's computer is on 15 for a while after
 * this service is on 16. A later format that rewrites rows has to raise this.
 */
export const OLDEST_TAKEN = 15;

/**
 * Tables whose rows never travel: per-session recall state, and sync's own (format 16). Those say which computer a
 * store is, what it has sent and how far it has read: an account that took them over would pass for that computer.
 */
export const NOT_COPIED: ReadonlySet<string> = new Set(["gate_session", ...SYNC_TABLES]);

/**
 * A ROW THAT GOES WITH ITS MEMORY: the columns that say whose it is, by table. When a memory isn't carried (a
 * person card's fact), neither is a row here that names it. `move-in-cards.test.ts` holds every table with a
 * `memory_id` column to this list, so a table added later can't be forgotten.
 */
export const ROWS_OF_A_MEMORY: Readonly<Record<string, readonly string[]>> = {
  memories: ["id"],
  belief_support: ["memory_id"],
  contradictions: ["a", "b"],
  core_events: ["memory_id"],
  cue_edges: ["memory_id"],
  derivations: ["child", "parent"],
  dream_changes: ["ref", "ref2"],
  edges: ["src", "dst"],
  events: ["ref"],
  feelings: ["memory_id"],
  memory_subjects: ["memory_id"],
  memory_tags: ["memory_id"],
  prospective: ["memory_id"],
  removal_record: ["memory_id"],
  removal_tombstone: ["memory_id"],
  returns: ["memory_id"],
  // Sync's two are not copied at all (`NOT_COPIED`); listed so this stays every table that names a memory.
  sync_local: ["memory_id"],
  sync_uses: ["memory_id"],
  traits: ["memory_id"],
  versions: ["memory_id"],
  wake_display: ["memory_id"],
};
/** A kept row's pointer at another memory: emptied when that memory isn't carried. */
const POINTERS_AT_A_MEMORY: Readonly<Record<string, readonly string[]>> = { memories: ["superseded_by"], versions: ["successor_id"] };
/**
 * And the one such pointer kept in a row's `meta`: the memory a correction says it corrects (`mint.ts`'s `updates`,
 * with how it was resolved). A memory said over a night's fact is carried, as a memory of its own; what it points
 * at is not, so the pointer goes. Only a row that names a memory left behind is rewritten, and only those two keys.
 */
const META_OF_A_MEMORY: readonly string[] = ["memories", "versions"];
const withoutUpdatesLeft = (col: string): string =>
  `CASE WHEN json_valid(${q(col)}) THEN CASE WHEN json_extract(${q(col)}, '$.updates') IN (SELECT id FROM ${LEFT}) THEN json_remove(${q(col)}, '$.updates', '$.updatesMethod') ELSE ${q(col)} END ELSE ${q(col)} END`;
/** The ids left behind, for the length of the copy. */
const LEFT = "temp.move_in_left";
const isLeft = (col: string): string => `${q(col)} IN (SELECT id FROM ${LEFT})`;

/** What one table's copy selects and leaves out, once some memories aren't carried. */
function copyWithout(t: string, cols: readonly string[]): { readonly select: string; readonly where: string } {
  const points = POINTERS_AT_A_MEMORY[t] ?? [];
  const select = cols
    .map((c) => (points.includes(c) ? `CASE WHEN ${isLeft(c)} THEN NULL ELSE ${q(c)} END` : c === "meta" && META_OF_A_MEMORY.includes(t) ? withoutUpdatesLeft(c) : q(c)))
    .join(", ");
  const whose = (ROWS_OF_A_MEMORY[t] ?? []).filter((c) => cols.includes(c)).map((c) => `(${q(c)} IS NULL OR NOT ${isLeft(c)})`);
  // The log's line of a card shown names the facts on it in its payload, by id: it goes with them.
  if (t === "events" && cols.includes("payload")) whose.push(`NOT EXISTS (SELECT 1 FROM ${LEFT} AS l WHERE instr(COALESCE(payload, ''), l.id) > 0)`);
  // A settle goes with its pair, and a pair with either of its memories.
  if (t === "contradiction_settles" && cols.includes("pair_id")) whose.push(`pair_id NOT IN (SELECT id FROM up.contradictions NOT INDEXED WHERE ${isLeft("a")} OR ${isLeft("b")})`);
  return { select, where: whose.length === 0 ? "" : ` WHERE ${whose.join(" AND ")}` };
}

/**
 * THE PERSON CARDS IN THE FILE: the ids of the facts a night wrote for a card (the engine's own test of a row,
 * `cardFactOf`, never its words), and how many people have a card. A card is a record that lists something, or a
 * person a fact is for. Read off the file's rows; a value that won't read counts for nothing.
 */
function cardsIn(raw: RawDb, meta: ReadonlyMap<string, string | null>, memoryCols: readonly string[], removalCols: readonly string[]): { readonly facts: string[]; readonly people: number; readonly live: number } {
  const people = new Set<string>();
  for (const [key, value] of meta) {
    if (!key.startsWith(PERSON_CARD_PREFIX) || value === null) continue;
    try {
      const r = JSON.parse(value) as { facts?: unknown; said?: unknown; best?: unknown } | null;
      if ([r?.facts, r?.said, r?.best].some((list) => Array.isArray(list) && list.length > 0)) people.add(key.slice(PERSON_CARD_PREFIX.length));
    } catch {
      /* unreadable: no card */
    }
  }
  const facts: string[] = [];
  let live = 0;
  if (memoryCols.includes("id") && memoryCols.includes("meta")) {
    // Both of the engine's tests of a row (`cardFactOf`, and `NOT_CARD_FACT`'s source): a row only one of them
    // would call a card's fact is carried, so nobody's own memory is left behind for a mark it happens to have.
    const dreamed = memoryCols.includes("source") ? " AND COALESCE(source, '') = 'dreamed'" : " AND 0";
    // Which of them the computer's count took (`today.ts#homeCount`): not retired, and not deleted or waiting to be
    // (`Store#deniedIds`'s rule, on the file's own rows).
    const retired = memoryCols.includes("archived") ? "archived" : "0";
    const denied = ["memory_id", "stage", "seq"].every((c) => removalCols.includes(c))
      ? ` OR id IN (SELECT memory_id FROM up.removal_record NOT INDEXED GROUP BY memory_id HAVING COALESCE(MAX(CASE WHEN stage IN ('dark', 'chased', 'complete') THEN seq END), 0) > COALESCE(MAX(CASE WHEN stage = 'restored' THEN seq END), 0) OR COALESCE(MAX(CASE WHEN stage = 'held' THEN seq END), 0) > COALESCE(MAX(CASE WHEN stage IN ('released', 'restored') THEN seq END), 0))`
      : "";
    for (const r of rows<{ id: unknown; meta: unknown; retired: unknown }>(raw, `SELECT id, meta, (${retired} IS NOT 0${denied}) AS retired FROM up.memories NOT INDEXED WHERE instr(COALESCE(meta, ''), '"card"') > 0${dreamed}`)) {
      const card = typeof r.id === "string" && typeof r.meta === "string" ? cardFactOf({ meta: r.meta }) : null;
      if (card === null) continue;
      facts.push(r.id as string);
      if (r.retired === 0) live += 1;
      people.add(card.person);
    }
  }
  return { facts, people: people.size, live };
}

function firstBytes(path: string, n: number): Buffer {
  const fd = openSync(path, "r");
  try {
    const buf = Buffer.alloc(n);
    return buf.subarray(0, readSync(fd, buf, 0, n, 0));
  } finally {
    closeSync(fd);
  }
}

/** A pass-through that fails once more than `cap` bytes have gone through it. */
function capped(cap: number): Transform {
  let n = 0;
  return new Transform({
    transform(chunk: Buffer, _enc, done) {
      n += chunk.length;
      if (n > cap) done(new Error("over the cap"));
      else done(null, chunk);
    },
  });
}

export interface StageOptions {
  /** Build vectors with the static table (the server's own embedder), as its tenants do. */
  readonly embed: boolean;
  /** Set SQLite's heap limit (process-wide: only ever in the child). */
  readonly heapLimitBytes?: number;
}

/**
 * FROM AN UPLOADED FILE TO A STAGED STORE in `<scratch>/stage` (database and
 * `cache/`), all inside `scratch`. Never throws; nothing outside `scratch` is
 * touched.
 */
export async function stageFile(scratch: string, upload: string, cap: number, opts: StageOptions): Promise<StageAnswer> {
  try {
    return await stage(scratch, upload, cap, opts);
  } catch {
    return no(422, "damaged", "threw");
  }
}

async function stage(scratch: string, upload: string, cap: number, opts: StageOptions): Promise<StageAnswer> {
  const head = firstBytes(upload, Math.max(SQLITE_MAGIC.length, ENCRYPTED_EXPORT_HEAD.length));
  const file = join(scratch, "upload.sqlite");
  if (head.subarray(0, 2).equals(GZIP_MAGIC)) {
    try {
      await pipeline(createReadStream(upload), createGunzip(), capped(cap), createWriteStream(file, { mode: 0o600 }));
    } catch (err) {
      return (err as Error).message === "over the cap" ? no(413, "tooBig") : no(422, "damaged", "gzip");
    }
    rmSync(upload, { force: true });
  } else if (head.toString("latin1").startsWith(ENCRYPTED_EXPORT_HEAD)) {
    return no(422, "encrypted");
  } else {
    renameSync(upload, file);
  }
  if (!firstBytes(file, SQLITE_MAGIC.length).toString("latin1").startsWith(SQLITE_MAGIC)) return no(422, "notMemory");

  // A fresh store, from this server's own DDL: the tables and columns that may be copied are ITS.
  const stageDir = join(scratch, "stage");
  mkdirSync(stageDir, { mode: 0o700 });
  Store.open({ dir: stageDir, snapshotsDir: join(scratch, "snapshots") }).close();
  const db = join(stageDir, DATABASE_FILE);

  const raw = openRaw(db);
  let attached = false;
  let cardsLeft = 0;
  let cardFactsLeft = 0;
  try {
    raw.exec("PRAGMA trusted_schema = OFF");
    raw.exec("PRAGMA cell_size_check = ON");
    raw.exec("PRAGMA foreign_keys = OFF");
    if (opts.heapLimitBytes !== undefined) raw.exec(`PRAGMA hard_heap_limit = ${String(Math.floor(opts.heapLimitBytes))}`);
    const known = new Set(rows<{ name: string }>(raw, "SELECT name FROM main.sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").map((r) => r.name));
    const mainCols = new Map<string, string[]>();
    for (const t of known) mainCols.set(t, rows<{ name: string }>(raw, `PRAGMA main.table_info(${q(t)})`).map((r) => r.name));

    const uri = `file:${encodeURI(file).replace(/\?/g, "%3F").replace(/#/g, "%23")}?mode=ro&immutable=1`;
    raw.exec(`ATTACH '${uri.replace(/'/g, "''")}' AS up`);
    attached = true;

    // THE FIRST STATEMENT ON THE FILE (M1): what it holds, before anything in it is read.
    let master: { type: unknown; name: unknown; tbl_name: unknown; sql: unknown }[];
    try {
      master = rows(raw, "SELECT type, name, tbl_name, sql FROM up.sqlite_master");
    } catch {
      return no(422, "damaged", "schema");
    }
    const upTables = new Set<string>();
    for (const r of master) {
      const sql = typeof r.sql === "string" ? r.sql : "";
      if (/^\s*CREATE\s+VIRTUAL\s+TABLE/i.test(sql)) return no(422, "damaged", "virtual-table");
      if (typeof r.name !== "string" || !known.has(r.name)) continue;
      // A known name must be a plain table: a view named `memories` would run its own query on every read.
      if (r.type !== "table" || !/^\s*CREATE\s+TABLE\s/i.test(sql)) return no(422, "damaged", `not-a-table:${r.name}`);
      upTables.add(r.name);
    }
    if (!upTables.has("meta") || !upTables.has("memories")) return no(422, "notMemory");

    // Known columns only, and none of them generated (a generated column computes on every read).
    const copyCols = new Map<string, string[]>();
    for (const t of upTables) {
      const info = rows<{ name: string; hidden: number }>(raw, `PRAGMA up.table_xinfo(${q(t)})`);
      if (info.some((c) => c.hidden === 2 || c.hidden === 3)) return no(422, "damaged", `generated:${t}`);
      const theirs = new Set(info.filter((c) => c.hidden === 0).map((c) => c.name));
      copyCols.set(t, (mainCols.get(t) ?? []).filter((c) => theirs.has(c)));
    }

    // The stamp and the writer, read as rows (no index of the file's is used).
    const meta = new Map(rows<{ key: unknown; value: unknown }>(raw, "SELECT key, value FROM up.meta NOT INDEXED").map((r) => [String(r.key), r.value === null ? null : String(r.value)]));
    const stamp = Number.parseInt(meta.get("schemaVersion") ?? "", 10);
    if (!Number.isFinite(stamp)) return no(422, "notMemory");
    if (stamp > SCHEMA_VERSION) return no(422, "newer");
    if (stamp < OLDEST_TAKEN) return no(422, "older");
    const writer = meta.get(MOVE_UP_VERSION_KEY) ?? null;
    const ours = serverPackageVersion();
    if (writer !== null && ours !== null && newerVersion(writer, ours)) return no(422, "newer");

    // Person cards stay behind: which rows are a card's facts is read before anything is copied.
    let cards: { readonly facts: string[]; readonly people: number; readonly live: number };
    try {
      cards = cardsIn(raw, meta, copyCols.get("memories") ?? [], copyCols.get("removal_record") ?? []);
      if (cards.facts.length > 0) {
        raw.exec(`CREATE TEMP TABLE ${LEFT.slice("temp.".length)} (id TEXT PRIMARY KEY)`);
        const add = raw.prepare(`INSERT OR IGNORE INTO ${LEFT} (id) VALUES (?)`);
        try {
          for (const id of cards.facts) add.run(id);
        } finally {
          add.finalize?.();
        }
      }
    } catch {
      return no(422, "damaged", "cards");
    }
    cardsLeft = cards.people;
    cardFactsLeft = cards.live;

    // THE COPY: rows only, into this server's tables, in one transaction.
    raw.exec("BEGIN");
    try {
      // `memories` LAST: our feelings triggers touch `memories` on insert, and with it still empty they touch
      // nothing, so every row lands exactly as the file had it (foreign keys are off for the copy).
      const order = [...[...upTables].filter((t) => t !== "memories" && t !== "meta").sort(), "memories"];
      for (const t of [...known].filter((t) => t !== "meta")) raw.exec(`DELETE FROM main.${q(t)}`);
      // The fresh store's own meta goes too (a `build.<version>.since` of this server's would outlive the file's).
      raw.exec("DELETE FROM main.meta WHERE key IS NOT 'schemaVersion'");
      for (const t of order) {
        if (NOT_COPIED.has(t)) continue;
        const cols = copyCols.get(t) ?? [];
        if (cols.length === 0) continue;
        const list = cols.map(q).join(", ");
        // With no card's fact in the file, the statement is the one it always was.
        const { select, where } = cards.facts.length === 0 ? { select: list, where: "" } : copyWithout(t, cols);
        raw.exec(`INSERT INTO main.${q(t)} (${list}) SELECT ${select} FROM up.${q(t)} NOT INDEXED${where}`);
      }
      const kept = META_KEPT_HERE.map(() => "?").join(", ");
      const prefixes = META_PREFIXES_LEFT.map(() => " AND substr(key, 1, ?) IS NOT ?").join("");
      const st = raw.prepare(`INSERT OR REPLACE INTO main.meta (key, value) SELECT key, value FROM up.meta NOT INDEXED WHERE key NOT IN (${kept})${prefixes}`);
      try {
        st.run(...META_KEPT_HERE, ...META_PREFIXES_LEFT.flatMap((x) => [x.length, x]));
      } finally {
        st.finalize?.();
      }
      raw.exec("COMMIT");
    } catch {
      try {
        raw.exec("ROLLBACK");
      } catch {
        /* nothing to undo */
      }
      return no(422, "damaged", "copy");
    }
    raw.exec("DETACH up");
    attached = false;

    // The rebuilt rows: ids and vocabularies (a path is built from an id and a kind), then integrity.
    const cols = new Map<string, Set<string>>([...mainCols].map(([t, c]) => [t, new Set(c)]));
    const bad = badRow(raw, known, cols);
    if (bad !== null) return no(422, "damaged", bad);
    const quick = rows<Record<string, unknown>>(raw, "PRAGMA main.quick_check");
    if (quick.length !== 1 || Object.values(quick[0] ?? {})[0] !== "ok") return no(422, "damaged", "quick_check");
  } finally {
    if (attached) {
      try {
        raw.exec("DETACH up");
      } catch {
        /* closing drops it */
      }
    }
    raw.close();
  }
  rmSync(file, { force: true });

  // Opened by this server's core, and its word index and vectors built here, not on the server's loop.
  const embedder = opts.embed ? openEmbedder(withEmbedderDefault({})) : null;
  const store = Store.open({ dir: stageDir, snapshotsDir: join(scratch, "snapshots"), ...(embedder === null ? {} : { embed: embedder.embed }) });
  let memories: number;
  try {
    memories = store.countMemories({ type: "memory", archived: false });
    store.rebuildCache();
  } finally {
    store.close();
  }
  const lived = livedMemories(db);
  for (const side of [`${db}-wal`, `${db}-shm`]) {
    if (side.endsWith("-wal") && existsSync(side) && statSync(side).size > 0) return no(500, "failed", "wal");
    rmSync(side, { force: true });
  }
  const bytes = statSync(db).size;
  if (bytes > cap) return no(413, "tooBig");
  return { ok: true, memories, lived, bytes, ...(cardsLeft > 0 ? { cards: cardsLeft } : {}), ...(cardFactsLeft > 0 ? { cardFacts: cardFactsLeft } : {}) };
}
