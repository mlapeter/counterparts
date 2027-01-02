/**
 * EXACT COPIES JOINED TO A MEMORY (2026-12-23). When the same sentence was saved twice, the night joins the two
 * (`sleep/dedup.ts`): the later one is archived `merged`, with its words, because a join is not a deletion. An erase
 * is one: what a person erases is the sentence, so its joined exact copies go with it, on the same hold and in the
 * same transaction (`owner-op-seam.ts#chaseRemoved`).
 *
 * WHAT COUNTS. The join's record in meta (`sleep.merged.<id>`), written for every join since the first build and never
 * pruned, names the copy, the memory it went into, and why. Only `identical-content-hash` was exact: a join by
 * likeness is not. A copy put back on its feet, or changed since, is a memory of its own: named, never taken.
 * Where the store can't show that nothing changed, it is named as well.
 *
 * The record stays after both are erased: two ids, a day and a reason, no word and no hash.
 *
 * Reads only. `store/` sits below `sleep/`, so the two names are spelled here; a test pins them equal.
 */
import { sentencesOf } from "../time.js";
import { indexTerms } from "./cache.js";
import { quotesOf } from "./night-words.js";
import { NOT_CARD_FACT, isCardFact } from "./card-fact.js";
import type { Store } from "./index.js";
import type { MemoryRow } from "./operational.js";

/** `sleep/tunables.ts#MERGE_RECORD_PREFIX`. */
export const JOIN_RECORD_PREFIX = "sleep.merged.";
/** `physics#DedupReason`'s one exact reason. */
export const EXACT_JOIN = "identical-content-hash";
/** `owner-op-seam.ts#MERGED_ARCHIVE_REASON`, not imported: that file may be named by few (§16 G2). */
export const JOINED_REASON = "merged";
/** The join records its event, then archives: a row touched later than this after it was touched again. */
const JOIN_SETTLES_MS = 5_000;

interface Join {
  readonly id: string;
  readonly into: string;
  readonly exact: boolean;
}

function joinsOf(rows: readonly { key: string; value: string }[]): Join[] {
  return rows.flatMap((r) => {
    try {
      const v = JSON.parse(r.value) as Record<string, unknown>;
      return typeof v["originalId"] === "string" ? [{ id: r.key.slice(JOIN_RECORD_PREFIX.length), into: v["originalId"], exact: v["reason"] === EXACT_JOIN }] : [];
    } catch {
      return [];
    }
  });
}

const RECORDS = `SELECT key, value FROM meta WHERE key >= '${JOIN_RECORD_PREFIX}' AND key < '${JOIN_RECORD_PREFIX.slice(0, -1)}/'`;

/** The joins that went straight into `id`. */
function joinedInto(store: Store, id: string): Join[] {
  return joinsOf(store["ops"].all<{ key: string; value: string }>(`${RECORDS} AND instr(value, ?) > 0 ORDER BY key`, id)).filter((j) => j.into === id && j.id !== id);
}

/** Its words are still there, and nothing hides it. */
const stands = (row: MemoryRow | undefined, denied: ReadonlySet<string>): row is MemoryRow => row !== undefined && row.body !== "" && !denied.has(row.id);

/** Still joined: archived by the join, and nothing newer in its place. */
const stillJoined = (row: MemoryRow): boolean => row.type === "memory" && row.archived === 1 && row.archived_reason === JOINED_REASON && row.superseded_by === null;

/** Can the store show that `row` was not changed after the join `j`? A missing record of the moment is a no. */
function unchangedSince(store: Store, row: MemoryRow, j: Join): boolean {
  const ev = store["ops"].get<{ at: number; payload: string | null }>("SELECT at, payload FROM events WHERE name = 'memory.merged' AND ref = ? ORDER BY seq DESC LIMIT 1", row.id);
  if (ev === undefined || row.updated_at === null) return false;
  try {
    if ((JSON.parse(ev.payload ?? "{}") as Record<string, unknown>)["originalId"] !== j.into) return false;
  } catch {
    return false;
  }
  if (row.updated_at < ev.at || row.updated_at - ev.at > JOIN_SETTLES_MS) return false;
  const versions = store.versions(row.id);
  // An older version already pruned could have been from after the join: not shown, so a no.
  return versions.length >= row.revision && !versions.some((v) => v.archived_at >= ev.at);
}

/** The ids that ever went on a hold for exactly this reason, oldest hold first. Whether one is on it still is the caller's to ask. */
export function heldSaying(store: Store, reason: string): string[] {
  return store["ops"].all<{ id: string }>("SELECT memory_id AS id FROM removal_record WHERE stage = 'held' AND reason = ? GROUP BY memory_id ORDER BY MAX(at), memory_id", reason).map((r) => r.id);
}

/** The last word on its removal is an undo, later than `since` (a `seq`): someone brought this one back. */
const broughtBack = (store: Store, id: string, since = 0): boolean => {
  const last = store.removalRecord(id).at(-1);
  return last?.stage === "released" && last.seq > since;
};

/** The last line of every removal's record together: what comes after it is new. */
export const lastRecorded = (store: Store): number => store["ops"].get<{ seq: number | null }>("SELECT MAX(seq) AS seq FROM removal_record")?.seq ?? 0;

/**
 * The exact copies that go when `id` is erased, through a chain of joins too (a copy of a copy). One on a
 * hold still counts: the erase that ends the hold takes it. One brought back while `id` is on its hold stays.
 *
 * `planned`: asked again in the erase's own write. Of these, one corrected or brought back since (`since`, `lastRecorded`)
 * stays, and a copy joined to IT goes all the same: nobody changed that one, and it says what is being erased.
 */
export function exactCopiesOf(store: Store, id: string, opts: { finish?: boolean; planned?: { readonly ids: readonly string[]; readonly since: number } } = {}): string[] {
  const root = store.row(id);
  if (root === undefined || root.type !== "memory" || root.body === "") return [];
  // Nothing was joined to it, as for most: no need to ask about every id ever erased.
  if (joinedInto(store, id).length === 0) return [];
  const gone = new Set(store.deniedIds().filter((x) => store.holdState(x) === null));
  // An erase being finished has left its hold, and an undo made while it was on one still stands.
  const onHold = opts.finish === true || store.holdState(id) !== null;
  const words = new Set([root.body, ...store.versions(id).map((v) => v.body)]);
  const out: string[] = [];
  const seen = new Set([id]);
  for (const at of seen) {
    for (const j of joinedInto(store, at)) {
      if (seen.has(j.id) || !j.exact) continue;
      const row = store.row(j.id);
      const goes =
        stands(row, gone) &&
        stillJoined(row) &&
        !broughtBack(store, j.id, onHold ? 0 : (opts.planned?.since ?? Infinity)) &&
        (words.has(row.body) || unchangedSince(store, row, j));
      if (goes) out.push(j.id);
      if (goes || opts.planned?.ids.includes(j.id) === true) seen.add(j.id);
    }
  }
  return out;
}

/**
 * `same`: the same sentence, standing on its own (or the memory this one was joined to). `joined`: joined to it, and
 * not shown to be an exact, unchanged copy. `made-from`: a dream wrote it from this one. `source`: this one was
 * written by a dream from it. `earlier`: one that this one
 * updated, which stays as an earlier version. `corrected`: one it corrected, kept out of recall. `replaced`: a row
 * whose place it took, kept the same way. `says`: nothing links them, and it says it in its own words or title, as
 * a belief taken up from a dream can, or a memory that took an earlier one's title along (2027-01-02).
 */
export type OtherWords = { readonly id: string; readonly how: "same" | "joined" | "made-from" | "source" | "earlier" | "corrected" | "replaced" | "says" };

/** The sources of a pair in which one says the same as the other, and corrects nothing (`recall/standing.ts#SAME_SAID_SOURCES`; a test pins them equal). */
export const SAME_SAID: ReadonlySet<string> = new Set(["fold", "dream-merge", "retell"]);

/** The memories that `id` updated or corrected, by a settle that still stands. An erase of `id` leaves them so (`owner-op-seam.ts`). */
function standsOver(store: Store, id: string): { id: string; how: "earlier" | "corrected" }[] {
  return (store.contradictionsOf([id]).get(id) ?? []).flatMap((p) =>
    p.state === "settled" && p.via === null && (p.how === "changed" || p.how === "corrected") && p.holds === id && p.over !== null && !SAME_SAID.has(p.source ?? "")
      ? [{ id: p.over, how: p.how === "corrected" ? ("corrected" as const) : ("earlier" as const) }]
      : [],
  );
}

/** The rows whose place `id` took. */
function replacedBy(store: Store, id: string): string[] {
  return store["ops"].all<{ id: string }>("SELECT id FROM memories WHERE type = 'memory' AND superseded_by = ? ORDER BY id", id).map((r) => r.id);
}

/** The ids a night's merge, or its gist or fold, says it was written from. */
function nightSources(meta: string | null): string[] {
  try {
    const m = JSON.parse(meta ?? "{}") as Record<string, unknown>;
    return [m["mergedFrom"], m["dreamed"] === true ? m["sources"] : null].flatMap((l) => (Array.isArray(l) ? l.filter((x): x is string => typeof x === "string") : []));
  } catch {
    return [];
  }
}

/** The memories a night wrote these from, and what those were written from in turn. Standing or not; none for one no night wrote. */
export function writtenFrom(store: Store, ids: readonly string[]): string[] {
  const seen = new Set(ids);
  for (const at of seen) for (const x of nightSources(store.row(at)?.meta ?? null)) if (store.row(x)?.type === "memory") seen.add(x);
  return [...seen].slice(new Set(ids).size);
}

/** So many memories at most are read for what one said, those that share the most of its words first. */
const READ_AT_MOST = 100;

/**
 * Memories that may say what this one said, to be asked. By the word index: two words of it that few others have. And
 * by its title as it stands, which an update can carry along; in any writing but plain letters, which the index doesn't
 * have, by its first sentences too.
 */
function maySay(store: Store, memory: { readonly title: string | null; readonly body: string }): string[] {
  const text = `${memory.title ?? ""}\n${memory.body}`;
  const terms = [...new Set(indexTerms(text))];
  const many = Math.max(20, store["cache"].get<{ n: number }>("SELECT COUNT(*) AS n FROM doc_lens")!.n * 0.05);
  const df = store.docFrequency(terms);
  const few = terms.filter((t) => (df.get(t) ?? 0) <= many).sort((a, b) => (df.get(a) ?? 0) - (df.get(b) ?? 0)).slice(0, 60);
  const found = few.length === 0 ? [] : store["cache"].all<{ id: string }>(
    `SELECT memory_id AS id FROM doc_tokens WHERE token IN (${few.map(() => "?").join(", ")}) GROUP BY memory_id HAVING COUNT(*) >= ? ORDER BY COUNT(*) DESC, memory_id LIMIT ?`,
    ...few,
    Math.min(2, few.length),
    READ_AT_MOST,
  );
  const plain = !/[^\p{ASCII}\p{P}\p{S}\s]/u.test(text);
  const said = [memory.title ?? "", ...(plain ? [] : sentencesOf(memory.body).slice(0, 8))].map((t) => t.trim().replace(/[\p{P}\s]+$/u, "")).filter((t) => t.length >= (plain ? 8 : 4));
  const like = said.length === 0 ? [] : store["ops"].all<{ id: string }>(
    `SELECT id FROM memories WHERE type = 'memory' AND archived = 0 AND (${said.map(() => "instr(COALESCE(title, '') || char(10) || body, ?) > 0").join(" OR ")}) LIMIT ?`,
    ...said,
    READ_AT_MOST,
  );
  return [...new Set([...found, ...like].map((r) => r.id))];
}

/**
 * The beliefs and memories held now that say what this memory said, title or words, told as a night's sentence is
 * (`night-words.ts`): nothing links them to it. Left to those who look after them: a night's own entry (it is shown
 * without those sentences already), a chapter and a handoff (`self/mentions.ts`), a person card's fact.
 */
function sayingIt(store: Store, memory: { readonly title: string | null; readonly body: string }, gone: readonly string[]): string[] {
  const may = maySay(store, memory);
  const held = store["ops"].all<{ id: string; title: string | null; body: string }>(
    `SELECT id, title, body FROM memories
      WHERE archived = 0 AND superseded_by IS NULL AND body != ''
        AND ((type = 'schema' AND meta LIKE '%"role":"belief"%')
          OR (type = 'memory' AND id IN (${may.map(() => "?").join(", ")}) AND COALESCE(source, '') NOT IN ('episode', 'told')
            AND id NOT IN (SELECT entry_id FROM reflections WHERE entry_id IS NOT NULL) AND ${NOT_CARD_FACT}))
      ORDER BY id`,
    ...may,
  );
  const quotes = quotesOf(store, store["ops"], memory, gone);
  return held.filter((m) => quotes(`${m.title ?? ""}\n${m.body}`)).map((m) => m.id);
}

/** Where else the words of `id` are, or may be, once it and `taken` are erased. They stay, so they are named. Ids only. */
export function otherWordsOf(store: Store, id: string, taken: readonly string[]): OtherWords[] {
  const root = store.row(id);
  if (root === undefined || root.body === "") return [];
  const denied = new Set(store.deniedIds());
  const out = new Map<string, OtherWords["how"]>();
  const skip = new Set([id, ...taken]);
  const add = (x: string, how: OtherWords["how"]): void => {
    if (skip.has(x) || out.has(x)) return;
    const row = store.row(x);
    // A person card's fact goes with the memory it came from (`Store#cardFactsCiting`).
    if (stands(row, denied) && !isCardFact(row)) out.set(x, how);
  };
  for (const r of store["ops"].all<{ id: string }>("SELECT id FROM memories WHERE type IN ('memory', 'schema') AND content_hash = ? AND body = ? ORDER BY id", root.content_hash, root.body)) add(r.id, "same");
  for (const at of [id, ...taken]) for (const j of joinedInto(store, at)) add(j.id, "joined");
  for (const at of [id, ...taken]) {
    for (const x of standsOver(store, at)) add(x.id, x.how);
    for (const x of replacedBy(store, at)) add(x, "replaced");
  }
  // What a night wrote from it, and from that in turn.
  const later = new Set([id, ...taken]);
  for (const at of later) {
    for (const r of store["ops"].all<{ id: string; meta: string | null }>(`SELECT id, meta FROM memories WHERE type = 'memory' AND meta LIKE '%"dream"%' AND instr(meta, ?) > 0 ORDER BY id`, at)) {
      if (!nightSources(r.meta).includes(at)) continue;
      later.add(r.id);
      add(r.id, "made-from");
    }
  }
  for (const x of writtenFrom(store, [id, ...taken])) add(x, "source");
  for (const x of sayingIt(store, root, [id, ...taken])) add(x, "says");
  return [...out].map(([x, how]) => ({ id: x, how }));
}

export interface LeftCopy {
  readonly id: string;
  /** The erased memory it was joined to, through a chain of joins too. */
  readonly of: string;
  /** Exact when joined, still joined, shown unchanged since, and not brought back by an undo. False: it may hold the same words. */
  readonly exact: boolean;
}

/**
 * COPIES AN EARLIER ERASE LEFT: joined to a memory that is erased now, and still here. Named, never removed
 * here.
 */
export function copiesLeftBehind(store: Store): LeftCopy[] {
  const erased = new Set(store.tombstones().map((t) => t.id));
  if (erased.size === 0) return [];
  const denied = new Set(store.deniedIds());
  const joins = joinsOf(store["ops"].all<{ key: string; value: string }>(`${RECORDS} ORDER BY key`));
  const into = new Map<string, Join[]>();
  for (const j of joins) into.set(j.into, [...(into.get(j.into) ?? []), j]);
  const out = new Map<string, LeftCopy>();
  const walk = (at: string, of: string, exact: boolean): void => {
    for (const j of into.get(at) ?? []) {
      if (out.has(j.id) || erased.has(j.id) || j.id === of) continue;
      const row = store.row(j.id);
      if (!stands(row, denied)) continue;
      const same = exact && j.exact && stillJoined(row) && unchangedSince(store, row, j) && !broughtBack(store, j.id);
      out.set(j.id, { id: j.id, of, exact: same });
      walk(j.id, of, same);
    }
  };
  for (const id of erased) walk(id, id, true);
  return [...out.values()];
}

/**
 * A person card's facts written from these (2026-12-23) are their words again: out of sight now, and erased by the sweep
 * as anything deleted in chat is. Returns how many it put away; one that is already is left as it is, and so is one
 * somebody brought back after the erase: a clean-up asks this again.
 */
export function holdCardFacts(store: Store, ids: readonly string[]): number {
  let n = 0;
  for (const id of ids) {
    const erased = store.removalRecord(id).find((r) => r.stage === "chased")?.seq ?? Infinity;
    for (const fact of store.cardFactsCiting(id, true)) {
      const last = store.removalRecord(fact).at(-1);
      if (store.holdState(fact) !== null || (last?.stage === "released" && last.seq > erased)) continue;
      store.appendRemovalRecord({ memoryId: fact, stage: "held", actor: "self", reason: "written from a memory that was removed" });
      n += 1;
    }
  }
  return n;
}
