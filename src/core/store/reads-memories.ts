/** `Store`'s reads of memories — a row, its copies and versions, the candidates and lists its readers ask for, the nearest neighbours, the claims era (bodies moved out of `store/index.ts`, 2026-10-11; the class keeps a delegate, and its doc comment, for each). */
import { addDays, aheadKey, calendarOverlaps, compareCalendarDates, isDay, parseCalendarDate } from "../time.js";
import { LATER_FEELING_SOURCES } from "./feelings.js";
import { TUNABLES as PHYSICS_TUNABLES } from "../physics/index.js";
import { StoreError } from "./errors.js";
import { READER_SELF_META_KEY, READER_US_META_KEY } from "../reader-note.js";
import { SETTLES_WHEN_META_KEY } from "../types.js";
import {
  CLAIMS_ERA_CUTOFF_KEY,
  rowToPhysics,
  OCCURRENCE_OF_META,
  RECURRING_META,
  EARLIER_OF_META,
  earlierHandoffOf,
  CLAIMS_ERA_RECORDED_KEY,
  ERA_WRITTEN_AT_META,
  reachExempt,
  readIndexesMissing,
} from "./operational.js";
import type { MemoryRow, FeelingPeak, VersionRow, TombstoneRow, RemovalRow } from "./operational.js";
import type { ProseDoc } from "./prose.js";
import { readNeighbours, allVectors, rankAgainst, NEIGHBOURS_KEPT, writeNeighbours } from "./cache.js";
import { memoryWhere, recurrenceOfRow } from "./shapes.js";
import type {
  StoredMemory,
  DatedMemory,
  RecurringMemory,
  RecallRow,
  Tombstone,
  RemovalNote,
  MemoryFilter,
} from "./shapes.js";
import { aboutMarkOf, CORE_ABOUT_MARKS, STATUSES } from "./marks.js";
import type { MemoryStatus } from "./marks.js";
import type { Store } from "./index.js";
import { NOT_CARD_FACT } from "./card-fact.js";
import { BELIEF_SUPPORT_META_PREFIX } from "./wave2.js";

/** `LATER_FEELING_SOURCES` as a SQL list — the sources `feeling_peak_lived` leaves out. Constants only, never input. */
const LATER_SQL = LATER_FEELING_SOURCES.map((x) => `'${x}'`).join(", ");

/** The sources of a feeling recorded after the memory was written — what `feeling_peak` reads as how it sits now (2026-10-11). Constants only. */
const RECORDED_LATER_SQL = ["dream", ...LATER_FEELING_SOURCES].map((x) => `'${x}'`).join(", ");

const MAX_CHAIN = 32;

/** A memory row the NIGHTLY RUN wrote — a dream's gist or merge, a reflection's
 *  entry — as SQL (temporal contiguity's reads, review of #281 finding 1). */
const NIGHTLY_SQL = `(COALESCE(source, '') IN ('dreamed', 'reflection')
  OR COALESCE(origin_ref, '') LIKE 'dream:%' OR COALESCE(origin_ref, '') LIKE 'reflection:%')`;

/**
 * Does this store have `memories.birth_route` (v14)? Asked at most until the
 * answer is yes, then never again for that store: `row()` is the hottest read
 * in the code, and an uncached `PRAGMA table_info` there cost a 40k-row sleep
 * scan about a second (review of #575; `test/beliefs-support.test.ts` counts
 * the PRAGMAs). Only a yes is kept — a v13 file read before its upgrade asks
 * again, and gets its yes once the upgrade has run. Nothing removes the column.
 */
const birthRouteSeen = new WeakSet<Store>();
function hasBirthRoute(store: Store): boolean {
  if (birthRouteSeen.has(store)) return true;
  if (!store.hasColumn("memories", "birth_route")) return false;
  birthRouteSeen.add(store);
  return true;
}

export function row(store: Store, id: string): (MemoryRow & FeelingPeak) | undefined {
  // v9: `feeling_peak_lived` is the same peak WITHOUT the feelings a
  // reflection recorded later — the one the core's fast lane reads unless
  // `CORE_FAST_ACCEPTS_REFLECTED_FEELING` is set (physics §5.3). Since
  // 2026-10-02 an awake feeling-now (`awake`) is left out the same way
  // (`LATER_FEELING_SOURCES`).
  // v13 (2026-10-10): `today_date`, the store's calendar today, so the
  // dated hold (`operational.ts#datedHold`) reads off this one statement.
  // The old-claims era's cutoff rides the same way (`eraClaimOf`).
  // 2026-10-11 (Group 2, Mike): `feeling_peak` is the LATEST recording's —
  // the strongest feeling of the newest moment a feeling was recorded
  // LATER at (a feeling-now, a dream's or a reflection's: `RECORDED_LATER_SQL`;
  // a recording's feelings share one moment, so a lone strong one is not
  // averaged down by quieter ones beside it). That is how the memory sits
  // now: an apology, new information, the sting turned to clarity lowers
  // its weight. With none recorded later, the strongest felt at the time —
  // so a merge, which carries each original's feelings at their own
  // moments, reads its strongest, not its newest original's (review of
  // #420). The first is never rewritten; recall by feeling still reads every
  // one. The fast lane's `feeling_peak_lived` stays the strongest felt at
  // the time. MW1 (2026-12-15): `feeling_later` says a later recording
  // exists, so physics reads `feeling_peak` alone, not beside `emotional`.
  return store["ops"].get<MemoryRow & FeelingPeak>(
    `SELECT m.*,
              (SELECT value FROM meta WHERE key = 'lastActiveDate') AS today_date,
              (SELECT value FROM meta WHERE key = '${CLAIMS_ERA_CUTOFF_KEY}') AS claims_era_cutoff,
              COALESCE(
                (SELECT MAX(f.strength) FROM feelings f
                  WHERE f.memory_id = m.id AND f.source IN (${RECORDED_LATER_SQL})
                    AND f.created_at = (SELECT MAX(g.created_at) FROM feelings g WHERE g.memory_id = m.id AND g.source IN (${RECORDED_LATER_SQL}))),
                (SELECT MAX(f.strength) FROM feelings f WHERE f.memory_id = m.id)) AS feeling_peak,
              EXISTS (SELECT 1 FROM feelings g WHERE g.memory_id = m.id AND g.source IN (${RECORDED_LATER_SQL})) AS feeling_later,
              (SELECT MAX(f.strength) FROM feelings f
                WHERE f.memory_id = m.id AND (f.source IS NULL OR f.source NOT IN (${LATER_SQL}))) AS feeling_peak_lived,
              ${
                // A belief's counted support (lane C), on a store with the v14
                // column; a v13 file read before its upgrade has none.
                hasBirthRoute(store)
                  ? `CASE WHEN m.birth_route IS NOT NULL THEN (SELECT value FROM meta WHERE key = '${BELIEF_SUPPORT_META_PREFIX}' || m.id) END`
                  : "NULL"
              } AS belief_support
         FROM memories m WHERE m.id = ?`,
    id,
  );
}

export function read(store: Store, id: string): StoredMemory {
  const row = store["nights"]().memory(store["requireRow"](id));
  const doc = store["docOf"](row);
  if (row.archived === 1) {
    // §5 G13: a read-back of archived content is an event, so "did the archival
    // mechanisms ever pay for themselves" is an answerable question in v2.
    store["emit"]("store.archived.read", id, { reason: row.archived_reason });
  }
  return {
    doc,
    physics: rowToPhysics(row),
    band: row.band,
    bandDay: row.band_day,
    archived: row.archived === 1,
    archivedReason: row.archived_reason,
    supersededBy: row.superseded_by,
    revision: row.revision,
    contentHash: row.content_hash,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    model: row.model,
    about: aboutMarkOf(row.about),
    aboutBy: row.about_by ?? null,
  };
}

export function resolve(store: Store, id: string): string {
  let current = id;
  const seen = new Set<string>();
  for (let depth = 0; depth <= MAX_CHAIN; depth++) {
    if (seen.has(current)) throw new StoreError("ID_CYCLE", { id, at: current });
    seen.add(current);
    if (store["isDenied"](current)) return current;
    const row = store.row(current);
    if (row === undefined) {
      throw new StoreError(current === id ? "ID_UNKNOWN" : "ID_DANGLING", { id, at: current });
    }
    if (row.superseded_by === null) return current;
    current = row.superseded_by;
  }
  throw new StoreError("ID_CHAIN_TOO_DEEP", { id, max: MAX_CHAIN });
}

export function copiesOf(store: Store, refs: readonly string[]): Map<string, { id: string; about: string | null }[]> {
  const out = new Map<string, { id: string; about: string | null }[]>();
  const unique = [...new Set(refs)];
  const CHUNK = 500;
  for (let i = 0; i < unique.length; i += CHUNK) {
    const part = unique.slice(i, i + CHUNK);
    const rows = store["ops"].all<{ id: string; origin_ref: string; about: string | null }>(
      `SELECT id, origin_ref, about FROM memories
          WHERE type = 'memory' AND archived = 0 AND origin_ref IN (${part.map(() => "?").join(", ")})
          ORDER BY id`,
      ...part,
    );
    for (const r of rows) {
      const held = out.get(r.origin_ref) ?? [];
      held.push({ id: r.id, about: r.about });
      out.set(r.origin_ref, held);
    }
  }
  return out;
}

export function workCandidates(store: Store, scope: string, limit: number): string[] {
  // NOT A CHAPTER'S SUMMARY (2026-10-25, review of Y1): one carries its
  // chapter's folder since Y1, and one marked `work` would take a slot here
  // only for `workHere` to drop it as a journal copy (`meta.episodeId`).
  return store["ops"]
    .all<{ id: string }>(
      `SELECT id FROM memories
          WHERE type = 'memory' AND archived = 0 AND origin_scope = ?
            AND band != 'identity' AND event_date IS NULL AND body != ''
            AND COALESCE(source, '') != 'episode'
            AND (about = 'work' OR (about IS NULL AND kind IN ('skill', 'fact', 'entity', 'place')))
          ORDER BY MAX(birth_day, last_used_day) DESC, id
          LIMIT ?`,
      scope,
      Math.max(0, Math.floor(limit)),
    )
    .map((r) => r.id);
}

/**
 * Every standing skill memory's id and words, earliest born first (ties by
 * id): what a nightly write's set-down reads so a practice moved to a skill
 * twice names the one that stands rather than minting its twin (2026-11-20).
 * Archived, replaced and tombstoned rows are not here; the caller drops the
 * deny-list.
 */
export function standingSkills(store: Store): { id: string; body: string }[] {
  return store["ops"].all<{ id: string; body: string }>(
    `SELECT id, body FROM memories
        WHERE type = 'memory' AND kind = 'skill' AND archived = 0 AND superseded_by IS NULL AND body != ''
        ORDER BY birth_day, id`,
  );
}

export function craftCandidates(store: Store, limit: number, sinceDay: number): string[] {
  if (!Number.isFinite(sinceDay)) return [];
  return store["ops"]
    .all<{ id: string }>(
      `SELECT id FROM memories
          WHERE type = 'memory' AND archived = 0 AND kind = 'skill'
            AND (about IS NULL OR about = 'world') AND birth_day >= ?
            AND band != 'identity' AND event_date IS NULL AND body != ''
          ORDER BY MAX(birth_day, last_used_day) DESC, id
          LIMIT ?`,
      Math.floor(sinceDay),
      Math.max(0, Math.floor(limit)),
    )
    .map((r) => r.id);
}

/**
 * CO-USE, for the night's project proposal (2026-10-21, lane G): for each
 * memory born on or after lived day `sinceDay` in a directory, its folder,
 * its lived birth day, and each subject it names (`memory_subjects`; null
 * when none). Archived rows count: what was written there that day is the
 * evidence, not whether it is still held. Columns only.
 */
export function folderCoUse(store: Store, sinceDay: number): { id: string; scope: string; day: number; subject: string | null }[] {
  return store["ops"].all<{ id: string; scope: string; day: number; subject: string | null }>(
    `SELECT m.id AS id, m.origin_scope AS scope, m.birth_day AS day, s.subject_id AS subject
       FROM memories m LEFT JOIN memory_subjects s ON s.memory_id = m.id
      WHERE m.type = 'memory' AND m.origin_scope LIKE '/%' AND m.birth_day >= ? AND m.body != ''`,
    Math.floor(sinceDay),
  );
}

export function planCandidates(store: Store, input: {
  readonly scopes: readonly string[];
  readonly after: number;
  readonly statuses: readonly MemoryStatus[];
  readonly limit: number;
}): string[] {
  const scopes = input.scopes.filter((s) => s.length > 0);
  const statuses = input.statuses.filter((s) => (STATUSES as readonly string[]).includes(s));
  if (scopes.length === 0 || input.limit <= 0) return [];
  const marks = (n: number): string => Array.from({ length: n }, () => "?").join(", ");
  const status = statuses.length === 0 ? "" : `status IN (${marks(statuses.length)}) OR `;
  return store["ops"]
    .all<{ id: string }>(
      `SELECT id FROM memories
          WHERE type = 'memory' AND archived = 0 AND superseded_by IS NULL AND body != ''
            AND source = 'authored' AND origin_scope IN (${marks(scopes.length)}) AND created_at > ?
            AND (${status}meta LIKE '%"unresolved":true%')
          ORDER BY created_at DESC, id
          LIMIT ?`,
      ...scopes,
      input.after,
      ...statuses,
      Math.max(0, Math.floor(input.limit)),
    )
    .map((r) => r.id);
}

/**
 * The SQL `schemaIds` runs (exported so a test can EXPLAIN exactly it). The
 * type is a LITERAL, so the partial `memories_schema` (`WHERE type = 'schema'`)
 * matches it whatever the planner does with a bound value; never `INDEXED BY`,
 * which throws on a store without the index.
 */
export const SCHEMA_IDS_SQL = `SELECT id FROM memories WHERE type = 'schema' ORDER BY id`;

/**
 * Every schema row's id, in id order (L1 step 2, 2026-12-01): the ids
 * `Schemas` walks at every open, which since the cold-open change it reads
 * with their columns in one select (`walk-seam.ts#schemaRowsWalking`, the same
 * ids in this order). The same rows and order as `list({ type: "schema" })`,
 * through `memories_schema` (~1,200 index entries) rather than the primary
 * key's walk of every row. A store without the index walks as before.
 */
export function schemaIds(store: Store): string[] {
  return store["ops"].all<{ id: string }>(SCHEMA_IDS_SQL).map((r) => r.id);
}

/**
 * Does this store's file have `memories_schema` (L1 cold open, 2026-12-01)?
 * Read off `sqlite_master` once per `Store` (one open) and kept: an index is
 * only ever added, by the worker, and a stale answer either way is slower,
 * never wrong — the hinted SQL and today's give the same rows on any store.
 * `Store#buildReadIndexes` forgets the answer, so a handle that built it uses it.
 */
const schemaIndexOf = new WeakMap<Store, boolean>();
export function hasSchemaIndex(store: Store): boolean {
  const known = schemaIndexOf.get(store);
  if (known !== undefined) return known;
  const has = !readIndexesMissing(store["ops"]).includes(SCHEMA_INDEX);
  schemaIndexOf.set(store, has);
  return has;
}
/** After the worker built the read indexes on this handle: ask the file again. */
export function forgetSchemaIndex(store: Store): void {
  schemaIndexOf.delete(store);
}
const SCHEMA_INDEX = "memories_schema";

/**
 * THE SQL `Store#list` RUNS (exported so a test can EXPLAIN exactly it; L1
 * cold open, 2026-12-01). `memoryWhere`'s, except for a list of schema rows
 * filtered on nothing but `kind` and `archived` on a store that has
 * `memories_schema`: then `type = 'schema'` is a LITERAL (so the partial index
 * is provably usable) and `kind` and `archived` carry a unary `+`, which keeps
 * the planner off `memories_kind` and `memories_birth`. Bound, `list({ type:
 * "schema", kind: "self", archived: false })` walked every `kind = 'self'` row
 * (~2,600, most of them memories) through `memories_kind` — 110 ms on a cold
 * open of a 14k-row store — for 6 ids. Hinted it reads the ~1,200 schema index
 * entries in id order, no sort. Same rows, same order.
 *
 * WITHOUT the index the hinted form is a primary-key walk of every row (297
 * ms cold against 121 today), so it is gated on the index, and any other
 * filter key keeps today's SQL (only these shapes were measured). Never
 * `INDEXED BY`, which throws on a store without the index.
 */
export function listSql(filter: MemoryFilter, schemaIndexed: boolean): { sql: string; args: (string | number)[] } {
  const { type, kind, archived, ...rest } = filter;
  if (type === "schema" && schemaIndexed && memoryWhere(rest).clause === "") {
    const where = ["type = 'schema'"];
    const args: (string | number)[] = [];
    if (kind) {
      where.push("+kind = ?");
      args.push(kind);
    }
    if (archived !== undefined) {
      where.push("+archived = ?");
      args.push(archived ? 1 : 0);
    }
    return { sql: `SELECT id FROM memories WHERE ${where.join(" AND ")} ORDER BY id`, args };
  }
  const { clause, args } = memoryWhere(filter);
  return { sql: `SELECT id FROM memories ${clause} ORDER BY id`, args };
}

/** The ids a filter names, in id order (`Store#list`). */
export function list(store: Store, filter: MemoryFilter): string[] {
  const { sql, args } = listSql(filter, filter.type === "schema" && hasSchemaIndex(store));
  return store["ops"].all<{ id: string }>(sql, ...args).map((r) => r.id);
}

/** The SQL `bornSchemaIds` runs (exported so a test can EXPLAIN exactly it). No ORDER BY: one by id would pick the primary key's full scan. */
export const BORN_SCHEMA_SQL = `SELECT id FROM memories WHERE birth_route IS NOT NULL AND type = 'schema'`;

/**
 * The schema rows that carry a `birth_route` (beliefs), by id (L1 step 1,
 * 2026-12-01): what `Schemas#catchUp` can learn from, through the partial
 * `memories_birth_route` index (a few dozen rows) rather than a scan of every
 * row for `type = 'schema'`. Sorted in code, in the order `list` gives. A store
 * without the column (before v14) has no belief rows: none.
 */
export function bornSchemaIds(store: Store): string[] {
  if (!hasBirthRoute(store)) return [];
  return store["ops"]
    .all<{ id: string }>(BORN_SCHEMA_SQL)
    .map((r) => r.id)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * A live row, asked so that `archived` cannot pick the index: the dated reads
 * below lead with `event_date` and the partial `memories_event_date` serves
 * them (see `datedMemories`). `recurringMemories` also orders by `+id`, or the
 * primary key's order would win and the planner would scan every row.
 */
const LIVE_BY_DATE = "+archived = 0";

/** The SQL `datedMemories` runs (exported so a test can EXPLAIN exactly it). Binds `to~`, then `since` when given. */
export function datedMemoriesSql(opts: { archived?: boolean; since?: string } = {}): string {
  return `SELECT id, event_date FROM memories
        WHERE event_date IS NOT NULL AND event_date <= ?${opts.since === undefined ? "" : " AND event_date >= ?"}${opts.archived === true ? "" : ` AND ${LIVE_BY_DATE}`}`;
}

/** The SQL `recurringMemories` runs (exported so a test can EXPLAIN exactly it). */
export function recurringMemoriesSql(opts: { archived?: boolean } = {}): string {
  return `SELECT id, event_date, meta FROM memories
        WHERE event_date IS NOT NULL AND meta LIKE '%"${RECURRING_META}":"%'${opts.archived === true ? "" : ` AND ${LIVE_BY_DATE}`}
        ORDER BY +id`;
}

export function datedMemories(store: Store, from: string, to: string, opts: { archived?: boolean; since?: string } = {}): DatedMemory[] {
  // `since` (round 3 of #780): a lexical floor on the stored date, for a caller
  // that knows nothing older can overlap its window. Absent: every dated row.
  // `+archived` (L1 step 1, 2026-12-01): the unary plus keeps `archived` from
  // choosing the index, so the planner walks the partial `memories_event_date`
  // (the ~150 dated rows) rather than `memories_birth` (every live row). Same
  // predicate, same rows; the calendar filter and the order below are the
  // code's, untouched. A plus, not `INDEXED BY`: that one throws on a store
  // without the index. Pinned by an EXPLAIN in store-dated-index.test.ts.
  const rows = store["ops"].all<{ id: string; event_date: string }>(
    datedMemoriesSql(opts),
    `${to}~`,
    ...(opts.since === undefined ? [] : [opts.since]),
  );
  return rows
    .filter((r) => calendarOverlaps(r.event_date, from, to))
    .sort((a, b) => compareCalendarDates(a.event_date, b.event_date) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((r) => ({ id: r.id, eventDate: r.event_date }));
}

/** The SQL `datedAhead` runs (exported so a test can EXPLAIN exactly it). Binds the date, the skipped ids as JSON, the limit. */
export function datedAheadSql(where: "after" | "on"): string {
  return `SELECT id, event_date FROM memories
        WHERE event_date IS NOT NULL AND event_date ${where === "after" ? `> ? AND event_date <= '9999-12-31~'` : "= ?"} AND ${LIVE_BY_DATE} AND superseded_by IS NULL
          AND meta NOT LIKE '%"${RECURRING_META}":"%' AND id NOT IN (SELECT value FROM json_each(?))
        ORDER BY event_date, id LIMIT ?`;
}

/**
 * THE NEAREST LIVE ONE-OFFS DATED AFTER `at`, ids and dates alone (2026-12-22, `Prospective#ahead`): at most `limit`,
 * soonest first, off the date index, so the cost is the limit's and not the store's. The month `at` is in comes by its
 * last day (`time.ts#aheadKey`). A repeat is `recurringMemories`'. Less `skip`, and what is held or removed.
 */
export function datedAhead(store: Store, at: string, limit: number, skip: Iterable<string> = []): DatedMemory[] {
  const out = JSON.stringify([...new Set([...store.deniedIds(), ...skip])]);
  const read = (where: "after" | "on", date: string) => store["ops"].all<{ id: string; event_date: string }>(datedAheadSql(where), date, out, limit);
  return [...read("on", at.slice(0, "YYYY-MM".length)), ...read("after", at)]
    .map((r) => ({ id: r.id, eventDate: r.event_date, key: aheadKey(r.event_date, at) }))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : a.id < b.id ? -1 : 1))
    .slice(0, limit)
    .map(({ id, eventDate }) => ({ id, eventDate }));
}

/**
 * The LIVE dated one-offs a move wrote for `reminder`'s occurrences
 * (`OCCURRENCE_OF_META`), by the occurrence each stands in for. A loose text
 * match on the meta over the dated rows (a few hundred), the parsed meta decides.
 */
export function occurrenceMoves(store: Store, reminder: string): { id: string; eventDate: string; occurrence: string }[] {
  const rows = store["ops"].all<{ id: string; event_date: string; meta: string }>(
    `SELECT id, event_date, meta FROM memories
      WHERE event_date IS NOT NULL AND meta LIKE '%"${OCCURRENCE_OF_META}":%' AND ${LIVE_BY_DATE} AND superseded_by IS NULL
      ORDER BY +id`,
  );
  const out: { id: string; eventDate: string; occurrence: string }[] = [];
  for (const r of rows) {
    try {
      const v = (JSON.parse(r.meta) as Record<string, unknown>)[OCCURRENCE_OF_META] as { reminder?: unknown; occurrence?: unknown } | undefined;
      if (v !== undefined && v !== null && v.reminder === reminder && typeof v.occurrence === "string") out.push({ id: r.id, eventDate: r.event_date, occurrence: v.occurrence });
    } catch {
      // Unreadable meta: not one of these.
    }
  }
  return out;
}

/** The earlier versions handoffs left (`EARLIER_OF_META`), newest first: one handoff's, or every one. */
export function earlierHandoffs(store: Store, of?: string): { id: string; of: string }[] {
  const rows = store["ops"].all<Pick<MemoryRow, "id" | "type" | "kind" | "archived" | "meta">>(
    `SELECT id, type, kind, archived, meta FROM memories
      WHERE type = 'schema' AND kind = 'place' AND archived = 1 AND meta LIKE '%"${EARLIER_OF_META}":"%'
      ORDER BY rowid DESC`,
  );
  return rows.flatMap((r) => {
    const live = earlierHandoffOf(r);
    return live === null || (of !== undefined && live !== of) ? [] : [{ id: r.id, of: live }];
  });
}

export function recurringMemories(store: Store, opts: { archived?: boolean } = {}): RecurringMemory[] {
  const rows = store["ops"].all<{ id: string; event_date: string; meta: string }>(recurringMemoriesSql(opts));
  const out: RecurringMemory[] = [];
  for (const r of rows) {
    const rule = recurrenceOfRow(r);
    if (rule !== null) out.push({ id: r.id, eventDate: r.event_date, recurring: rule });
  }
  return out;
}

export function recallRows(store: Store): RecallRow[] {
  const v12 = store.hasColumn("memories", "occurred_on");
  const v7 = store.hasColumn("memories", "event_date");
  return store["ops"].all<RecallRow>(
    `SELECT id, type, kind, title, learned_on, created_at, updated_at,
              ${v12 ? "occurred_on, said_by, status" : "NULL AS occurred_on, NULL AS said_by, NULL AS status"},
              ${v7 ? "event_date" : "NULL AS event_date"},
              source, origin_session, origin_scope, origin_ref,
              CASE WHEN type = 'memory' THEN NULL ELSE meta END AS meta
         FROM memories
        WHERE archived = 0 AND superseded_by IS NULL AND NOT (body = '' AND content_hash = '')
        ORDER BY id`,
  );
}

export function memoriesWrittenSince(store: Store, at: number): { id: string; session: string; at: number; bornDay: number; nightly: boolean }[] {
  return store["ops"]
    .all<{ id: string; origin_session: string; created_at: number; birth_day: number; nightly: number }>(
      `SELECT id, origin_session, created_at, birth_day, ${NIGHTLY_SQL} AS nightly FROM memories
          WHERE type = 'memory' AND created_at >= ? AND origin_session IS NOT NULL
            AND archived = 0 AND superseded_by IS NULL
          ORDER BY created_at, rowid`,
      at,
    )
    .map((r) => ({ id: r.id, session: r.origin_session, at: r.created_at, bornDay: r.birth_day, nightly: r.nightly === 1 }));
}

/**
 * THE DAY'S LIVED RETURNS, row by row (2026-10-19, feedback-loop part E): one
 * per memory, day and source, at or after `sinceAt` (epoch ms) on lived days
 * from `sinceDay` — every source but the night's own (`dream`, `reflection`)
 * and the imported history (`legacy`). A denylist, so a source a later build
 * adds for waking use is read without an edit here. Ids, sources and the
 * session that earned it; nothing else.
 */
export function livedReturnsSince(store: Store, filter: { sinceAt?: number; sinceDay?: number } = {}): { memoryId: string; source: string; session: string | null }[] {
  return store["ops"]
    .all<{ memory_id: string; source: string; session: string | null }>(
      `SELECT memory_id, source, session FROM returns
          WHERE at >= ? AND day >= ? AND source NOT IN ('dream', 'reflection', 'legacy')
          ORDER BY at, memory_id`,
      filter.sinceAt ?? 0,
      filter.sinceDay ?? -2_147_483_648,
    )
    .map((r) => ({ memoryId: r.memory_id, source: r.source, session: r.session }));
}

export function memoryCountsByScopeSince(store: Store, at: number): { scope: string; count: number }[] {
  return store["ops"]
    .all<{ origin_scope: string; n: number }>(
      `SELECT origin_scope, COUNT(*) AS n FROM memories
          WHERE type = 'memory' AND created_at IS NOT NULL AND created_at >= ? AND origin_scope IS NOT NULL AND origin_scope != ''
            AND archived = 0 AND superseded_by IS NULL AND NOT ${NIGHTLY_SQL}
          GROUP BY origin_scope
          ORDER BY n DESC, origin_scope`,
      at,
    )
    .map((r) => ({ scope: r.origin_scope, count: r.n }));
}

/**
 * THE LIVE MEMORIES WRITTEN IN ONE FOLDER AFTER A MOMENT, newest first (WK2,
 * 2026-10-30; the wake's "Since, here"): whatever their mark or status, for the
 * caller to judge. Bounded by `limit`.
 */
export function memoriesWrittenHereSince(store: Store, scope: string, since: number, until: number, limit: number): MemoryRow[] {
  return store["ops"]
    .all<{ id: string }>(
      `SELECT id FROM memories
        WHERE type = 'memory' AND archived = 0 AND superseded_by IS NULL
          AND created_at IS NOT NULL AND created_at > ? AND created_at <= ?
          AND origin_scope = ?
        ORDER BY created_at DESC, id LIMIT ?`,
      since,
      until,
      scope,
      Math.max(0, Math.floor(limit)),
    )
    .flatMap((r) => {
      const row = store.row(r.id);
      return row === undefined ? [] : [row];
    });
}

/**
 * THE LIVE MEMORIES MARKED ABOUT THE OWNER OR US WRITTEN AFTER A MOMENT, in any
 * folder, newest first (WF1, 2026-11-03; the wake's "Since the last night"): the
 * caller ranks them, fences them by folder and drops what another line names.
 * Not the nightly run's (`NIGHTLY_SQL`), not a starter memory, not our own plumbing
 * (TC1, `meta.ownPlumbing`, as `memoryTitlesByScopeSince`). Bounded by `limit`.
 *
 * AND A PERSON (B3, 2026-11-26): a `person` memory not marked work travels too,
 * whatever else it is marked (world, me, or nothing): a letter written to us in
 * one folder, saved as the person who wrote it, reaches the next wake in another.
 * The caller says at most one such line. Not another reader's note about itself
 * or about it and the owner (`readerSelf`, `readerUs`: a Codex model's, say),
 * which is never the counterpart's news.
 */
export function aboutUsWrittenSince(store: Store, since: number, until: number, limit: number): MemoryRow[] {
  return store["ops"]
    .all<{ id: string }>(
      `SELECT id FROM memories
        WHERE type = 'memory' AND archived = 0 AND superseded_by IS NULL
          AND created_at IS NOT NULL AND created_at > ? AND created_at <= ?
          AND (about IN ('owner', 'us')
               OR (kind = 'person' AND (about IS NULL OR about != 'work')
                   AND meta NOT LIKE '%"${READER_US_META_KEY}"%' AND meta NOT LIKE '%"${READER_SELF_META_KEY}"%'))
          AND COALESCE(source, '') != 'told' AND NOT ${NIGHTLY_SQL}
          AND meta NOT LIKE '%"${STORE_OWN_PLUMBING_META_KEY}"%'
        ORDER BY created_at DESC, id LIMIT ?`,
      since,
      until,
      Math.max(0, Math.floor(limit)),
    )
    .flatMap((r) => {
      const row = store.row(r.id);
      return row === undefined ? [] : [row];
    });
}

/** The live memories marked done written after a moment, any folder, oldest first: what may show a dated item already happened (WF1). Not the nightly run's. */
/**
 * The SQL `doneWrittenSince` runs (exported so a test can EXPLAIN exactly it).
 * `+archived` (L1 step 1, 2026-12-01): the plain term picked `memories_birth`
 * and walked every live row on each prompt; with the plus the partial
 * `memories_created` serves the `created_at` range and the order. Same rows.
 */
export const DONE_WRITTEN_SINCE_SQL = `SELECT id FROM memories
        WHERE type = 'memory' AND +archived = 0 AND superseded_by IS NULL AND status = 'done'
          AND created_at IS NOT NULL AND created_at > ? AND NOT ${NIGHTLY_SQL}
        ORDER BY created_at, id LIMIT ?`;

export function doneWrittenSince(store: Store, since: number, limit: number): MemoryRow[] {
  return store["ops"]
    .all<{ id: string }>(
      DONE_WRITTEN_SINCE_SQL,
      since,
      Math.max(0, Math.floor(limit)),
    )
    .flatMap((r) => {
      const row = store.row(r.id);
      return row === undefined ? [] : [row];
    });
}

/** How many memories were ever written in one folder after a moment, kept or since archived or replaced: a "nothing since" has to be true of all of them (WK2). */
export function countWrittenHereSince(store: Store, scope: string, since: number, until: number): number {
  return (
    store["ops"].all<{ n: number }>(
      `SELECT COUNT(*) AS n FROM memories WHERE type = 'memory' AND created_at IS NOT NULL AND created_at > ? AND created_at <= ? AND origin_scope = ?
          AND ${NOT_CARD_FACT}`,
      since,
      until,
      scope,
    )[0]?.n ?? 0
  );
}

/** Every memory a later one replaced, with what replaced it (WK2: an age counts from the first of them). One walk of the column. */
export function supersededPairs(store: Store): { id: string; by: string }[] {
  return store["ops"]
    .all<{ id: string; by: string }>(`SELECT id, superseded_by AS by FROM memories WHERE superseded_by IS NOT NULL AND type = 'memory'`)
    .map((r) => ({ id: r.id, by: r.by }));
}

/** One live work memory as the interference sweep reads it (`workEventRows`). Columns only. */
export interface WorkEventRow {
  readonly id: string;
  readonly title: string | null;
  /** The first 121 characters of the words, no more: the headline's room. */
  readonly body: string;
  readonly scope: string;
  readonly kind: string;
  readonly band: string;
  readonly birthDay: number;
  readonly createdAt: number;
  readonly status: string | null;
  readonly saidBy: string | null;
  readonly uses: number;
  readonly protected: boolean;
  readonly promoted: boolean;
  readonly eventDate: string | null;
  readonly meta: string;
  readonly novelty: number | null;
  readonly relevance: number;
  readonly emotional: number;
  readonly predictive: number;
  readonly claimed: number | null;
  readonly belief: boolean;
  /** The fade multiplier a settle (or an earlier night) set; 1 when none. */
  readonly fade: number;
}

/**
 * THE LIVE WORK MEMORIES A SESSION WROTE IN A FOLDER (2026-11-07, FD1 step 3):
 * `about = 'work'`, `source = 'authored'`, a folder, words, not archived or
 * replaced — what the night's interference sweep reads (`interference.ts`),
 * oldest first. One read of columns, and of the words only their first 121
 * characters (the headline's room, `interference.ts#headline`); the sweep's
 * guards judge each row.
 */
export function workEventRows(store: Store): WorkEventRow[] {
  const v14 = store.hasColumn("memories", "birth_route");
  return store["ops"]
    .all<{
      id: string;
      title: string | null;
      body: string;
      origin_scope: string;
      kind: string;
      band: string;
      birth_day: number;
      created_at: number | null;
      status: string | null;
      said_by: string | null;
      uses: number;
      protected: number;
      promoted_identity: number;
      event_date: string | null;
      meta: string;
      novelty: number | null;
      relevance: number;
      emotional: number;
      predictive: number;
      claimed: number | null;
      birth_route: string | null;
      fade: number | null;
    }>(
      `SELECT id, title, substr(body, 1, 121) AS body, origin_scope, kind, band, birth_day, created_at, status, said_by, uses,
              protected, promoted_identity, event_date, meta, novelty, relevance, emotional, predictive, claimed, fade,
              ${v14 ? "birth_route" : "NULL AS birth_route"}
         FROM memories
        WHERE type = 'memory' AND archived = 0 AND superseded_by IS NULL AND about = 'work'
          AND source = 'authored' AND origin_scope IS NOT NULL AND origin_scope != '' AND body != ''
        ORDER BY birth_day, created_at, id`,
    )
    .map((r) => ({
      id: r.id,
      title: r.title,
      body: r.body,
      scope: r.origin_scope,
      kind: r.kind,
      band: r.band,
      birthDay: r.birth_day,
      createdAt: r.created_at ?? 0,
      status: r.status,
      saidBy: r.said_by,
      uses: r.uses,
      protected: r.protected === 1,
      promoted: r.promoted_identity === 1,
      eventDate: r.event_date,
      meta: r.meta,
      novelty: r.novelty,
      relevance: r.relevance,
      emotional: r.emotional,
      predictive: r.predictive,
      claimed: r.claimed,
      belief: r.birth_route !== null,
      fade: typeof r.fade === "number" && r.fade > 0 && r.fade < 1 ? r.fade : 1,
    }));
}

/**
 * `remember/own-plumbing.ts#OWN_PLUMBING_META_KEY` (TC1), spelled here as the
 * store imports no module above it; a test holds the spellings equal.
 */
export const STORE_OWN_PLUMBING_META_KEY = "ownPlumbing";

/**
 * One or two work titles a folder, for another folder's Elsewhere (both shapes)
 * and "Since you started". Never a row about our own plumbing (2026-11-04, TC1:
 * `remember/own-plumbing.ts#OWN_PLUMBING_META_KEY`, spelled here, as the store
 * imports no module above it): kept for recall, never another folder's news.
 * Never a held or removed one (WS2, `Store#deniedIds`).
 */
export function memoryTitlesByScopeSince(
  store: Store,
  at: number,
  opts: { readonly until?: number; readonly perScope?: number; readonly sessions?: readonly string[] } = {},
): { id: string; scope: string; session: string | null; title: string; at: number; tier: number; about: string | null; kind: string }[] {
  const per = Math.max(0, Math.floor(opts.perScope ?? 2));
  if (per === 0) return [];
  // BY SESSION (2026-10-20): the other sessions open in one folder, each its
  // own partition, so a busy one cannot take another's titles.
  const sessions = opts.sessions === undefined ? null : [...new Set(opts.sessions.filter((x) => x.length > 0))];
  if (sessions !== null && sessions.length === 0) return [];
  const by = sessions === null ? "origin_scope" : "origin_session";
  const only = sessions === null ? "" : `AND origin_session IN (${sessions.map(() => "?").join(", ")})`;
  const status = store.hasColumn("memories", "status") ? "status" : "NULL";
  const personal = CORE_ABOUT_MARKS.map((m) => `'${m}'`).join(", ");
  const marked = STATUSES.map((m) => `'${m}'`).join(", ");
  // HELD OR REMOVED (WS2, 2026-12-09): a hold leaves the row as it was, title
  // and all, so the deny-list is asked here, before the rank: a held row is
  // never a title, and never takes a folder's slot from the next one.
  const denied = JSON.stringify(store.deniedIds());
  return store["ops"]
    .all<{ id: string; origin_scope: string; origin_session: string | null; head: string; created_at: number; tier: number; about: string | null; kind: string }>(
      `SELECT id, origin_scope, origin_session, head, created_at, tier, about, kind FROM (
         SELECT *, ROW_NUMBER() OVER (PARTITION BY ${by} ORDER BY tier, created_at DESC, id) AS rank FROM (
           SELECT id, origin_scope, origin_session, created_at, about, kind,
                  COALESCE(NULLIF(TRIM(title), ''), SUBSTR(body, 1, 240)) AS head,
                  CASE WHEN ${status} IN (${marked}) THEN 0
                       WHEN about = 'work' OR (about IS NULL AND kind IN ('skill', 'fact', 'entity', 'place')) THEN 1
                       ELSE 2 END AS tier
             FROM memories
            WHERE type = 'memory' AND created_at IS NOT NULL AND created_at >= ? AND created_at < ?
              AND origin_scope IS NOT NULL AND origin_scope != '' ${only}
              AND archived = 0 AND superseded_by IS NULL AND body != ''
              AND band != 'identity' AND event_date IS NULL AND COALESCE(about, '') NOT IN (${personal})
              AND COALESCE(source, '') != 'episode' AND COALESCE(origin_ref, '') NOT LIKE 'epi\\_%' ESCAPE '\\'
              AND meta NOT LIKE '%"episodeId"%' AND NOT ${NIGHTLY_SQL}
              AND meta NOT LIKE '%"unresolved":true%' AND meta NOT LIKE '%"secondHand":true%'
              AND meta NOT LIKE '%"${STORE_OWN_PLUMBING_META_KEY}"%'
              AND id NOT IN (SELECT value FROM json_each(?))
         ) WHERE tier < 2
       ) WHERE rank <= ?
       ORDER BY origin_scope, rank`,
      at,
      opts.until ?? Number.MAX_SAFE_INTEGER,
      ...(sessions ?? []),
      denied,
      per * 4,
    )
    .map((r) => ({ id: r.id, scope: r.origin_scope, session: r.origin_session, title: r.head, at: r.created_at, tier: r.tier, about: r.about, kind: r.kind }));
}

/**
 * The meta key `Store#reinforce` writes on an OPEN memory at every credited
 * use that is not a glimpse (2026-10-22, the review of #592, G1): the lived
 * day of its last real use — a rating of 1–3, `drewOn`, a quote, a claim, an
 * expansion. Not a column: meta is JSON, so no schema bump (as #591's
 * `build`). Read by `openTouchedSql`.
 */
export const OPEN_USED_DAY_META = "usedDay";

/**
 * WHEN AN OPEN THREAD WAS LAST TOUCHED, as SQL over `memories m` (2026-10-22,
 * open threads mean someone owes an answer; the review of #592, F4 and G1).
 * The latest of:
 *
 *   - its BIRTH;
 *   - its last credited USE that was more than a glimpse: `meta.usedDay`
 *     (`OPEN_USED_DAY_META`, written at the one place a use is credited,
 *     `Store#reinforce`, for every use but the `shown` glimpse). The returns
 *     table alone cannot say it: a real use on a day a reflection's return
 *     already counted is refused a return of its own, so a glimpse the next
 *     day would hide it. For the history before `usedDay` was written, the
 *     returns-based read stands beside it: `last_used_day`, unless that day's
 *     credit was a glimpse (a `shown` return row that day), then the newest
 *     `awake` / `engaged` / `ontopic` return. A rating of 0 credits nothing.
 *     The glimpse still restarts the memory's FADE (Mike, 10-19); only the
 *     carry ignores it (the coordinator's call, 10-22, lightly held). With
 *     `glimpses` (`SELF_TUNABLES.OPEN_CARRY_GLIMPSE_TOUCH`, the revert) every
 *     credited use counts: `last_used_day` as it is;
 *   - its last REVISION (`versions.version_day` — any `revise`: an `updates`
 *     that leaves it open, a reopen; kept 90 lived days, longer than any
 *     carry window).
 *
 * Not a dream's replay and not a reflection's return (a reflection that asks
 * about a stale thread cites it). Being listed under "Still open" or in the
 * reflection's `staleOpen` writes none of these.
 */
function openTouchedSql(glimpses: boolean): string {
  const used = glimpses
    ? "m.last_used_day"
    : `CASE WHEN EXISTS (SELECT 1 FROM returns g WHERE g.memory_id = m.id AND g.day = m.last_used_day AND g.source = 'shown')
           THEN COALESCE((SELECT MAX(u.day) FROM returns u WHERE u.memory_id = m.id AND u.source IN ('awake', 'engaged', 'ontopic')), m.birth_day)
           ELSE m.last_used_day END`;
  return `MAX(m.birth_day,
      ${used},
      COALESCE(CASE WHEN json_valid(m.meta) THEN CAST(json_extract(m.meta, '$.${OPEN_USED_DAY_META}') AS INTEGER) END, m.birth_day),
      COALESCE((SELECT MAX(v.version_day) FROM versions v WHERE v.memory_id = m.id), m.birth_day))`;
}

/**
 * THE OPEN THREADS AND WHEN EACH WAS LAST TOUCHED (2026-10-22): every live
 * memory the loose `unresolved` match finds (`openThreadIds`'s match,
 * answered by `memories_open`), with the lived day it was last touched
 * (`openTouchedSql`) and the facts the parking rule reads
 * (`self/identity.ts#openCarry`, which also decides which are threads at all):
 * dated, `asked`, and — since P2 (2026-10-28) — whether it names what would
 * settle it (`meta.settlesWhen` as non-blank text, as `types.ts#settlesWhenOf`
 * reads it). Meta is JSON on the row: no schema change.
 *
 * `at` (review of #674, 2026-10-28): the calendar day asked about. With it,
 * `dated` means a date still to come — ahead of `at`, or inside its grace
 * after (`HOLD_GRACE_DAYS`, the days "Coming up" still says it was due) — or
 * one that repeats. A one-off whose date and grace are behind it is no
 * longer dated here: "Coming up" has let it go, and without this it sat in
 * "Still open" for good, never parked. An unreadable date stays dated.
 * Without `at`, any date is dated, as before.
 */
export function openThreadTouches(
  store: Store,
  opts: { glimpses?: boolean; at?: string; ids?: readonly string[] } = {},
): { id: string; touchedDay: number; dated: boolean; asked: boolean; settles: boolean }[] {
  // Only these ids, when given (SO1 step 1b: a write's few matches, not every open item).
  const only = opts.ids === undefined ? null : [...new Set(opts.ids)];
  if (only !== null && only.length === 0) return [];
  const settles = `CASE WHEN json_valid(m.meta) AND json_type(m.meta, '$.${SETTLES_WHEN_META_KEY}') = 'text'
                         AND TRIM(json_extract(m.meta, '$.${SETTLES_WHEN_META_KEY}')) <> '' THEN 1 ELSE 0 END`;
  const at = opts.at !== undefined && isDay(opts.at) ? opts.at : null;
  const behind = (date: string): boolean => {
    if (at === null) return false;
    const c = parseCalendarDate(date);
    return c !== null && addDays(c.last, PHYSICS_TUNABLES.HOLD_GRACE_DAYS) < at;
  };
  return store["ops"]
    .all<{ id: string; touched: number; event_date: string | null; status: string | null; settles: number; recurring: number }>(
      `SELECT m.id AS id, m.event_date AS event_date, m.status AS status, ${openTouchedSql(opts.glimpses === true)} AS touched,
              ${settles} AS settles, CASE WHEN m.meta LIKE '%"${RECURRING_META}":"%' THEN 1 ELSE 0 END AS recurring
         FROM memories m
        WHERE m.type = 'memory' AND m.archived = 0 AND m.meta LIKE '%"unresolved":true%'${only === null ? "" : ` AND m.id IN (${only.map(() => "?").join(", ")})`}
        ORDER BY m.birth_day, m.id`,
      ...(only ?? []),
    )
    .map((r) => ({
      id: r.id,
      touchedDay: r.touched,
      dated: r.event_date !== null && (r.recurring === 1 || !behind(r.event_date)),
      asked: r.status === "asked",
      settles: r.settles === 1,
    }));
}

/**
 * EVERY OPEN ITEM'S HEAD, IN ONE READ (2026-11-07, SO1 step 1b): what a
 * write's close hint (`core/close-hint.ts`) matches a new memory against —
 * the title, the first `bodyChars` of the words (a headline's worth), the
 * meta (the flag and `settlesWhen`), the folder that wrote it and its
 * status. Live, ordinary memories flagged `unresolved` only (the
 * `memories_open` index's own clause), never the night's own writing, a
 * starter memory, an identity element or a protected row (its close would
 * be refused). Newest first. The caller confirms the flag on the parsed meta.
 */
/**
 * THE OPEN ITEMS MARKED `asked`, ids and revisions only (SO1 step 4, 2026-11-09): what
 * the turn lane's cache is keyed on, so a write that changes one invalidates it. One
 * read on the `memories_open` partial index; no subquery per row.
 */
export function askedOpenStamps(store: Store): { id: string; revision: number }[] {
  return store["ops"].all<{ id: string; revision: number }>(
    `SELECT m.id AS id, m.revision AS revision
       FROM memories m INDEXED BY memories_open
      WHERE m.archived = 0 AND m.meta LIKE '%"unresolved":true%' AND m.type = 'memory' AND m.status = 'asked'
      ORDER BY m.id`,
  );
}

export function openItemHeads(
  store: Store,
  bodyChars: number,
): {
  id: string;
  type: string;
  title: string | null;
  body: string;
  meta: string;
  scope: string | null;
  origin_scope: string | null;
  origin_ref: string | null;
  source: string | null;
  status: string | null;
  createdAt: number;
}[] {
  // `memories_open` by name (review of #783): the planner otherwise took
  // `memories_birth` and walked every live row.
  return store["ops"]
    .all<{
      id: string;
      type: string;
      title: string | null;
      body: string;
      meta: string | null;
      origin_scope: string | null;
      origin_ref: string | null;
      source: string | null;
      status: string | null;
      created_at: number | null;
    }>(
      `SELECT m.id AS id, m.type AS type, m.title AS title, substr(m.body, 1, ?) AS body, m.meta AS meta,
              m.origin_scope AS origin_scope, m.origin_ref AS origin_ref, m.source AS source,
              m.status AS status, m.created_at AS created_at
         FROM memories m INDEXED BY memories_open
        WHERE m.archived = 0 AND m.meta LIKE '%"unresolved":true%'
          AND m.type = 'memory' AND m.superseded_by IS NULL AND m.band <> 'identity' AND m.protected = 0
          AND COALESCE(m.source, '') <> 'told' AND NOT ${NIGHTLY_SQL}
          AND m.id NOT IN (SELECT value FROM json_each(?))
        ORDER BY COALESCE(m.created_at, 0) DESC, m.id DESC`,
      Math.max(1, Math.floor(bodyChars)),
      // HELD OR REMOVED (WS2): never a close hint's candidate, so its title is never named to the model.
      JSON.stringify(store.deniedIds()),
    )
    .map((r) => ({
      id: r.id,
      type: r.type,
      title: r.title,
      body: r.body,
      meta: r.meta ?? "{}",
      scope: r.origin_scope,
      origin_scope: r.origin_scope,
      origin_ref: r.origin_ref,
      source: r.source,
      status: r.status,
      createdAt: r.created_at ?? 0,
    }));
}

/**
 * EVERY RULE OR FACT THAT HOLDS UNTIL SOMETHING, ITS HEAD (FL3, 2026-12-16):
 * what a write's holds hint (`core/close-hint.ts#holdsHints`) matches a new
 * memory against, in the shape `openItemHeads` gives. Live, ordinary, not
 * superseded memories whose meta names a `holdsUntil`, with the same fences
 * (never the night's own writing, a starter memory, an identity element, a
 * protected row, a held or removed one). No index: a scan of the live rows'
 * meta, run only for a write that says a version or a pull request was done.
 * The caller confirms the phrase on the parsed meta.
 */
export function holdsUntilHeads(store: Store, bodyChars: number): ReturnType<typeof openItemHeads> {
  return store["ops"]
    .all<{
      id: string;
      type: string;
      title: string | null;
      body: string;
      meta: string | null;
      origin_scope: string | null;
      origin_ref: string | null;
      source: string | null;
      status: string | null;
      created_at: number | null;
    }>(
      `SELECT m.id AS id, m.type AS type, m.title AS title, substr(m.body, 1, ?) AS body, m.meta AS meta,
              m.origin_scope AS origin_scope, m.origin_ref AS origin_ref, m.source AS source,
              m.status AS status, m.created_at AS created_at
         FROM memories m
        WHERE m.archived = 0 AND m.meta LIKE '%"holdsUntil":%'
          AND m.type = 'memory' AND m.superseded_by IS NULL AND m.band <> 'identity' AND m.protected = 0
          AND COALESCE(m.source, '') <> 'told' AND NOT ${NIGHTLY_SQL}
          AND m.id NOT IN (SELECT value FROM json_each(?))
        ORDER BY COALESCE(m.created_at, 0) DESC, m.id DESC`,
      Math.max(1, Math.floor(bodyChars)),
      JSON.stringify(store.deniedIds()),
    )
    .map((r) => ({
      id: r.id,
      type: r.type,
      title: r.title,
      body: r.body,
      meta: r.meta ?? "{}",
      scope: r.origin_scope,
      origin_scope: r.origin_scope,
      origin_ref: r.origin_ref,
      source: r.source,
      status: r.status,
      createdAt: r.created_at ?? 0,
    }));
}

/**
 * THIS SESSION'S OWN OPEN THREADS (2026-10-22; the review of #592, F1): the
 * open memories it WROTE (`origin_session`) or USED — a return credited to
 * it of a real use, `awake` (a rating of 2–3, a quote, an open used, a
 * claim) or `engaged` (`drewOn`). Not a glimpse (`shown`, a footnote left
 * unrated) nor a rating of 1 (`ontopic`, "not needed"): another folder's open
 * item only shown here is not this session's to close. The most recently
 * touched first (`openTouchedSql`), at most `limit`. Title, else its first
 * line. The caller decides which are threads (`self/identity.ts#openThread`).
 */
export function openThreadsOfSession(store: Store, session: string, limit: number): { id: string; title: string }[] {
  if (session.length === 0 || !(limit > 0)) return [];
  return store["ops"]
    .all<{ id: string; title: string | null; body: string }>(
      `SELECT m.id AS id, m.title AS title, m.body AS body
         FROM memories m
        WHERE m.type = 'memory' AND m.archived = 0 AND m.superseded_by IS NULL
          AND m.meta LIKE '%"unresolved":true%' AND NOT ${NIGHTLY_SQL}
          AND (m.origin_session = ?
               OR m.id IN (SELECT r.memory_id FROM returns r WHERE r.session = ? AND r.source IN ('awake', 'engaged')))
        ORDER BY ${openTouchedSql(false)} DESC, COALESCE(m.created_at, 0) DESC, m.id
        LIMIT ?`,
      session,
      session,
      Math.floor(limit),
    )
    .map((r) => ({ id: r.id, title: (r.title ?? "").trim() || (r.body.split("\n").find((l) => l.trim().length > 0) ?? "").trim() }));
}

export function sessionBefore(store: Store, at: number, session: string | null, scope?: string): { session: string; at: number } | null {
  const row = store["ops"].get<{ origin_session: string; created_at: number }>(
    `SELECT origin_session, created_at FROM memories
      WHERE type = 'memory' AND origin_session IS NOT NULL AND origin_session != ? AND created_at IS NOT NULL AND created_at < ?
        ${scope === undefined ? "" : "AND origin_scope = ?"} AND COALESCE(source, '') != 'told' AND NOT ${NIGHTLY_SQL}
      ORDER BY created_at DESC, id LIMIT 1`,
    session ?? "",
    at,
    ...(scope === undefined ? [] : [scope]),
  );
  return row === undefined ? null : { session: row.origin_session, at: row.created_at };
}

export function memoriesOfSession(store: Store, session: string): { id: string; session: string; at: number; bornDay: number }[] {
  return store["ops"]
    .all<{ id: string; origin_session: string; created_at: number; birth_day: number }>(
      `SELECT id, origin_session, created_at, birth_day FROM memories
          WHERE type = 'memory' AND origin_session = ? AND created_at IS NOT NULL
            AND archived = 0 AND superseded_by IS NULL AND NOT ${NIGHTLY_SQL}
          ORDER BY created_at, rowid`,
      session,
    )
    .map((r) => ({ id: r.id, session: r.origin_session, at: r.created_at, bornDay: r.birth_day }));
}

/**
 * THE IDS ONE SESSION WROTE, for ambient recall's echo skip (2026-10-19,
 * feedback-loop part C): live memories with this `origin_session`, born at or
 * after `sinceAt` (epoch ms) when given — settled-over or not, since either
 * is in the conversation that wrote it. `fromDay` bounds the read on the
 * birth index (`memories_birth`) — a caller that knows the window's lived
 * days passes it, and the prompt never scans the table. The nightly run's
 * rows are left out (they carry the launching session's id; the session did
 * not write them). Ids only.
 */
export function sessionMemoryIds(store: Store, session: string, opts: { sinceAt?: number; fromDay?: number } = {}): string[] {
  return store["ops"]
    .all<{ id: string }>(
      `SELECT id FROM memories
          WHERE archived = 0 AND birth_day >= ? AND type = 'memory' AND origin_session = ?
            AND created_at IS NOT NULL AND created_at >= ?
            AND NOT ${NIGHTLY_SQL}`,
      opts.fromDay ?? -2_147_483_648,
      session,
      opts.sinceAt ?? 0,
    )
    .map((r) => r.id);
}

export function readVersion(store: Store, id: string, seq: number): ProseDoc {
  // The version row survives a removal as a lineage pointer with its content
  // pointers blanked; reading it is refused by name, never by ENOENT.
  store["refuseIfDenied"](id);
  const row = store["ops"].get<VersionRow>(
    "SELECT * FROM versions WHERE memory_id = ? AND seq = ?",
    id,
    seq,
  );
  if (row === undefined) throw new StoreError("VERSION_UNKNOWN", { id, seq });
  store["emit"]("store.version.read", id, { seq, reason: row.reason });
  return store["versionDoc"](id, row);
}

export function tombstones(store: Store): Tombstone[] {
  const rows = store["ops"].all<
    TombstoneRow & { last_stage: string | null; row_survives: number }
  >(
    `SELECT t.*,
              (SELECT r.stage FROM removal_record r
                WHERE r.memory_id = t.memory_id ORDER BY r.seq DESC LIMIT 1) AS last_stage,
              (SELECT COUNT(*) FROM memories m WHERE m.id = t.memory_id) AS row_survives
         FROM removal_tombstone t
        ORDER BY t.memory_id`,
  );
  return rows.map((r) => ({
    id: r.memory_id,
    type: r.type,
    kind: r.kind,
    band: r.band,
    wasProtected: r.protected === 1,
    wasPromotedIdentity: r.promoted_identity === 1,
    supersededBy: r.superseded_by,
    stage: (r.last_stage ?? "dark") as RemovalNote["stage"],
    at: r.at,
    rowSurvives: r.row_survives > 0,
    chased: {
      versions: r.versions,
      edges: r.edges,
      prospective: r.prospective,
      gateRows: r.gate_rows,
    },
  }));
}

export function removalRecord(store: Store, id?: string): RemovalRow[] {
  const rows =
    id === undefined
      ? store["ops"].all<RemovalRow>("SELECT * FROM removal_record ORDER BY seq")
      : store["ops"].all<RemovalRow>(
          "SELECT * FROM removal_record WHERE memory_id = ? ORDER BY seq",
          id,
        );
  store["emit"]("store.removalRecord.read", id, { rows: rows.length });
  return rows;
}

export function newMemoryIds(store: Store, filter: { sinceAt: number | null; sinceDay: number; limit?: number; beforeDay?: number }): string[] {
  // Nor a dream's own MERGES (origin `dream:<id>`): a merged memory is a
  // rewording of what a dream already saw, and counting it as new would let
  // one dream's output raise the next day's ask by itself (review of #251).
  // Nor a STARTER memory (`source = 'told'`, S1): told at birth, not lived,
  // so never what a night sorts.
  const base = `SELECT id FROM memories
                   WHERE type = 'memory' AND archived = 0 AND superseded_by IS NULL AND protected = 0
                     AND (source IS NULL OR source NOT IN ('dreamed', 'told'))
                     AND (origin_ref IS NULL OR origin_ref NOT LIKE 'dream:%')`;
  const order = "ORDER BY COALESCE(created_at, 0) DESC, birth_day DESC, id LIMIT ?";
  // SQLite reads a negative LIMIT as none.
  const limit = filter.limit ?? -1;
  const rows =
    filter.sinceAt === null
      ? filter.beforeDay === undefined
        ? store["ops"].all<{ id: string }>(`${base} AND birth_day >= ? ${order}`, filter.sinceDay, limit)
        : store["ops"].all<{ id: string }>(`${base} AND birth_day >= ? AND birth_day < ? ${order}`, filter.sinceDay, filter.beforeDay, limit)
      : store["ops"].all<{ id: string }>(
          `${base} AND (created_at > ? OR (created_at IS NULL AND birth_day > ?)) ${order}`,
          filter.sinceAt,
          filter.sinceDay,
          limit,
        );
  return rows.map((r) => r.id);
}

export function writeFieldShare(store: Store, since: number | null): { written: number; occurredOn: number; saidBy: number; status: number; all: number } | null {
  if (!store.hasColumn("memories", "occurred_on")) return null;
  const row = store["ops"].get<{ written: number; occurred_on: number; said_by: number; status: number; all_three: number }>(
    `SELECT COUNT(*) AS written,
              COALESCE(SUM(occurred_on IS NOT NULL), 0) AS occurred_on,
              COALESCE(SUM(said_by IS NOT NULL), 0) AS said_by,
              COALESCE(SUM(status IS NOT NULL), 0) AS status,
              COALESCE(SUM(occurred_on IS NOT NULL AND said_by IS NOT NULL AND status IS NOT NULL), 0) AS all_three
         FROM memories
        WHERE type = 'memory' AND body != ''
          AND (source = 'dreamed' OR (source = 'authored' AND (origin_ref IS NULL OR origin_ref NOT LIKE 'dream:%')))
          AND (? IS NULL OR created_at >= ?)`,
    since,
    since,
  );
  return {
    written: row?.written ?? 0,
    occurredOn: row?.occurred_on ?? 0,
    saidBy: row?.said_by ?? 0,
    status: row?.status ?? 0,
    all: row?.all_three ?? 0,
  };
}

export function neighbourReader(store: Store): (id: string, limit: number) => string[] | null {
  let table: { id: string; vec: Float32Array | number[] }[] | null = null;
  return (id, limit) => {
    const vec = store.vectorOf(id);
    if (vec === null) return null;
    // A vector this handle may not rank against ranks nothing — as
    // `nearestTo` answered here before: an empty list, not the word fallback.
    if (!store["rankable"](vec.length, "neighbourReader")) return [];
    const stored = readNeighbours(store["cache"], id, limit);
    // A stored list shorter than asked is still the whole list when the
    // table was that small; a short list from a store that has grown since
    // is not wrong either — what it lacks is NEWER than the memory, which
    // the dream does not show as a neighbour.
    if (stored !== null) return stored.map((h) => h.id);
    table ??= allVectors(store["cache"]);
    const hits = rankAgainst(table, vec, NEIGHBOURS_KEPT + 1).filter((h) => h.id !== id);
    if (!store.observer) {
      try {
        writeNeighbours(store["cache"], id, hits);
      } catch {
        /* box 3 is best-effort: the list is recomputed next time */
      }
    }
    return hits.slice(0, limit).map((h) => h.id);
  };
}

export function claimsEra(store: Store): { cutoff: number | null; recorded: number | null; affected: number; down: number; up: number } {
  const num = (v: string | undefined): number | null => {
    const n = v === undefined || v === "" ? Number.NaN : Number(v);
    return Number.isFinite(n) ? n : null;
  };
  const cutoff = num(store.getMeta(CLAIMS_ERA_CUTOFF_KEY));
  const recorded = num(store.getMeta(CLAIMS_ERA_RECORDED_KEY));
  let down = 0;
  let up = 0;
  if (cutoff !== null) {
    for (const { id } of store["ops"].all<{ id: string }>(
      `SELECT id FROM memories WHERE archived = 0 AND type = 'memory' AND claimed IS NOT NULL
           AND (created_at IS NULL OR created_at < ? OR meta LIKE '%"${ERA_WRITTEN_AT_META}"%')`,
      cutoff,
    )) {
      const row = store.row(id);
      if (row === undefined || reachExempt(row) || row.claimed === null) continue;
      const era = rowToPhysics(row).eraClaim;
      if (typeof era !== "number") continue;
      if (era < row.claimed) down += 1;
      else up += 1;
    }
  }
  return { cutoff, recorded, affected: down + up, down, up };
}

export function belowReachCount(store: Store): number {
  const ranking = store.rankingAll();
  let n = 0;
  for (const r of store["ops"].all<MemoryRow>("SELECT * FROM memories WHERE archived = 0 AND type != 'episode'")) {
    if (reachExempt(r)) continue;
    const rk = ranking.get(r.id);
    if (rk !== undefined && rk.band !== "identity" && rk.strength < PHYSICS_TUNABLES.REACH) n += 1;
  }
  return n;
}

/**
 * WHERE THE LIVE MEMORIES STAND AGAINST THE CURVE (FD1 step 2, 2026-11-07):
 * the population `belowReachCount` reads (live, not a chapter, not exempt from
 * reach), as the last decay pass ranked it (box 3), split three ways: within
 * reach, below reach, and of those under the prune floor (`PHI_PRUNE`, where
 * the night's prune may take a memory after its wait). The identity band
 * counts as within reach, as it does for `belowReachCount`. A row with no
 * ranking yet (born since the last pass) is `unranked`. One pass; read-only.
 */
export function reachCensus(store: Store): {
  live: number;
  inReach: number;
  belowReach: number;
  underFloor: number;
  unranked: number;
  /** Live rows the prune never examines, by what they are (each has its own exit, or none). */
  exempt: { journal: number; chapterCopies: number; handoffs: number; cards: number; selfPage: number };
} {
  const ranking = store.rankingAll();
  const exempt = { journal: 0, chapterCopies: 0, handoffs: 0, cards: 0, selfPage: 0 };
  const out = { live: 0, inReach: 0, belowReach: 0, underFloor: 0, unranked: 0, exempt };
  for (const r of store["ops"].all<MemoryRow>("SELECT * FROM memories WHERE archived = 0")) {
    if (r.type === "episode") {
      exempt.journal += 1;
      continue;
    }
    if (reachExempt(r)) {
      if (r.type === "memory") {
        exempt.chapterCopies += 1;
      } else {
        let role: unknown = null;
        try {
          role = (JSON.parse(r.meta) as { role?: unknown } | null)?.role ?? null;
        } catch {
          role = null;
        }
        if (role === "handoff") exempt.handoffs += 1;
        else if (role === "entity") exempt.cards += 1;
        else exempt.selfPage += 1;
      }
      continue;
    }
    out.live += 1;
    const rk = ranking.get(r.id);
    if (rk === undefined) out.unranked += 1;
    else if (rk.band === "identity" || rk.strength >= PHYSICS_TUNABLES.REACH) out.inReach += 1;
    else {
      out.belowReach += 1;
      if (rk.strength < PHYSICS_TUNABLES.PHI_PRUNE) out.underFloor += 1;
    }
  }
  return out;
}

/**
 * MEMORIES IN AND OUT OVER A WINDOW (FD1 step 2): of the population
 * `reachCensus` calls live (not a chapter, not exempt from reach: no chapter
 * copy, handoff, card or self page, whose churn is not memories coming and
 * going), rows born on or after lived day `sinceDay`, and rows archived at or
 * after `sinceAt` (the archive sets `updated_at`): a prune, a merge, a
 * revision's old words. Only the window's rows are read. Read-only.
 *
 * A BIAS, said (review of #776): an archived row has no archive moment of its
 * own, so "left" reads `updated_at`, and a later write to an already-archived
 * row (an owner's operation on it) counts it as leaving again. Rare; a column
 * would fix it and waits for the next batched format change.
 */
export function memoryFlow(store: Store, sinceDay: number, sinceAt: number): { born: number; archived: number } {
  const counted = (rows: MemoryRow[]): number => rows.filter((r) => !reachExempt(r)).length;
  const born = counted(store["ops"].all<MemoryRow>("SELECT * FROM memories WHERE birth_day >= ? AND type != 'episode'", sinceDay));
  const archived = counted(
    store["ops"].all<MemoryRow>(
      "SELECT * FROM memories WHERE archived = 1 AND type != 'episode' AND COALESCE(updated_at, 0) >= ?",
      sinceAt,
    ),
  );
  return { born, archived };
}

export function returnCounts(store: Store, filter: { sinceAt?: number; sinceDay?: number } = {}): {
    awake: number;
    dream: number;
    /** v9: returns a reflection counted (also lane returns, beside `awake`). */
    reflection: number;
    /** Memories with any return — not counting a glimpse or a rating of 1
     *  alone (2026-10-19: shown is not "came back"). */
    memories: number;
  } {
  const r = store["ops"].get<{ awake: number | null; dream: number | null; reflection: number | null; memories: number | null }>(
    `SELECT SUM(CASE WHEN source = 'awake' THEN 1 ELSE 0 END) AS awake,
              SUM(CASE WHEN source = 'dream' THEN 1 ELSE 0 END) AS dream,
              SUM(CASE WHEN source = 'reflection' THEN 1 ELSE 0 END) AS reflection,
              COUNT(DISTINCT CASE WHEN source NOT IN ('legacy', 'shown', 'ontopic') THEN memory_id END) AS memories
         FROM returns WHERE at >= ? AND day >= ? AND source != 'legacy'`,
    filter.sinceAt ?? 0,
    filter.sinceDay ?? -2_147_483_648,
  );
  return { awake: r?.awake ?? 0, dream: r?.dream ?? 0, reflection: r?.reflection ?? 0, memories: r?.memories ?? 0 };
}
