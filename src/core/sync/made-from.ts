/**
 * WHAT A MEMORY WAS MADE FROM, by what its row says of itself, and for what a
 * night made, by its words too (`unnamed-sources.ts`). What is made from
 * a memory that stays on this computer stays too, in whatever words, and so does
 * what was made from that in turn. ONE LIST for everyone who asks: the store
 * (`Store#heldBack`, so the recorder and the sender) and the reader of whole
 * stores (`merge/rows.ts`).
 */
import { parseMeta } from "../store/prose.js";
import { linesRestOn, nightHadAt } from "./page-cut.js";
import { handedAtNight, nightDays } from "./handed.js";
import { unnamedSources } from "./unnamed-sources.js";
import type { Db } from "../store/db.js";
import type { FeelingRow } from "../store/feelings.js";
import type { MemoryRow } from "../store/operational.js";
import type { Store } from "../store/index.js";
import type { Ref } from "./types.js";

/** `sync_local.why` of one that stays for what it was made from. */
export const MADE_OF_KEPT = "made-from-what-stays";
/**
 * `sync_local.why` of one whose undo was answered here while sync was off, after the others had erased it. The person was
 * told it is back, so it stays; the others were told it is gone, so nothing sends it by itself.
 */
export const ONLY_HERE = "erased-elsewhere-and-back-here";

/**
 * A merge's, a gist's or a fold's, a reflection's, a belief's new wording's, a
 * new belief's; the memory an update says it is the later state of, whose
 * title, tags and feelings it takes over; what a session's chapter says it drew
 * on (`self/episodes.ts#DREW_ON_META`), and for a chapter's summary the chapter.
 */
const FROM = ["mergedFrom", "sources", "cites", "revisedFrom", "groundedIn", "updates", "drewOn", "episodeId"] as const;

export function madeFrom(store: Store, row: Pick<MemoryRow, "id" | "meta"> | undefined): Ref[] {
  if (row === undefined) return [];
  const said = saidFrom(store, row);
  const whole = store.row(row.id);
  // And what a night took words from without saying so.
  return whole === undefined ? said : [...new Set([...said, ...unnamedSources(store, whole, said, (r) => saidFrom(store, r))])];
}

/** The memories its own row names as what it was made from, and nothing a night was only shown. */
export function namesAsSource(row: Pick<MemoryRow, "id" | "meta"> | undefined): Ref[] {
  if (row === undefined) return [];
  const bag = parseMeta(row.meta, row.id);
  return FROM.flatMap((k) => (Array.isArray(bag[k]) ? (bag[k] as unknown[]) : [bag[k]])).filter((x): x is string => typeof x === "string" && x !== row.id);
}

/**
 * Did this memory come from that one, in any number of steps? The links by which feelings are copied: an update's own
 * word for what it updates, the pair settled over the earlier one, the row it took the place of, and what a dream merged
 * (`mcp/server.ts#carryFeelings`, `dream/`; `FROM`). All of them travel between a person's computers.
 */
export function cameFrom(db: Db, memory: string, ancestor: string): boolean {
  const row = (x: string) => db.get<MemoryRow>("SELECT * FROM memories WHERE id = ?", x);
  const pairs = (db.get<{ n: number }>("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = 'contradictions'")?.n ?? 0) > 0;
  const seen = new Set([memory]);
  for (const at of seen) {
    if (at === ancestor) return true;
    const before = [
      ...db.all<{ id: string }>("SELECT id FROM memories WHERE superseded_by = ?", at),
      ...(pairs ? db.all<{ id: string }>("SELECT over AS id FROM contradictions WHERE (a = ? OR b = ?) AND holds = ? AND state = 'settled' AND over IS NOT NULL", at, at, at) : []),
    ];
    for (const x of [...namesAsSource(row(at)), ...before.map((b) => b.id)]) seen.add(x);
  }
  return false;
}

/**
 * WHICH MEMORIES A FEELING WAS COPIED FROM: an update takes over the feelings of what it updates, word for word and with
 * their moment, under ids of their own. Said with the feeling when it is sent (`FeelingAsWritten.from`): a computer that
 * never had the first one couldn't tell, and the erase of that memory there takes its words off every copy.
 */
export function copiedFrom(store: Store, f: FeelingRow): Ref[] {
  if (!hasWords(f)) return [];
  return store.syncRead((t) => {
    const same = t.db.all<{ id: Ref }>(
      "SELECT DISTINCT memory_id AS id FROM feelings WHERE created_at = ? AND memory_id <> ? AND whose = ? AND emotion = ? AND carried_by = ? AND other_word IS ?",
      f.created_at, f.memory_id, f.whose, f.emotion, f.carried_by, f.other_word,
    );
    const told = (t.get(`${COPIED}${f.id}`) ?? "").split(" ").filter((x) => x !== "");
    return [...new Set([...told, ...same.map((x) => x.id).filter((x) => cameFrom(t.db, f.memory_id, x))])].sort();
  }) ?? [];
}

/** Words of somebody's, which an erase takes off a copy: what it was about, or a word of their own for it. */
export const hasWords = (f: Pick<FeelingRow, "carried_by" | "other_word" | "core">): boolean => f.carried_by !== "" || (f.other_word !== null && f.other_word !== f.core);

/** `sync_state`, by feeling: the memories another computer said it was copied from. Ids, never words. */
export const COPIED = "delete.copied.";

/** By what it says of itself alone. */
function saidFrom(store: Store, row: Pick<MemoryRow, "id" | "meta">): Ref[] {
  const bag = parseMeta(row.meta, row.id);
  const said = namesAsSource(row);
  // A reflection's entry may say what it was shown and didn't cite.
  const r = typeof bag["reflection"] === "string" ? store.reflection(bag["reflection"]) : undefined;
  const shown = r === undefined ? [] : [...[r.shown, r.cites, r.share_cites].flatMap(list), ...handedAtNight(store, nightDays(r.date))];
  // A line my page set down rests on what it rested on there, and a practice moved off the page on the line it was.
  const down = setDownOf(bag);
  const lines = down === null ? [] : [...(down.restedOn ?? []), ...linesRestOn(store, down.lines ?? [down.line])];
  // Why it was set down is in its words, and is the night's own: on what, it doesn't say.
  if (down?.named === true || down?.lines !== undefined) lines.push(...nightHadAt(store, store.row(row.id)?.created_at ?? 0));
  const moved = store.row(row.id)?.kind !== "skill" ? [] : store.idsWithMetaKey(SET_DOWN).filter((id) => setDownOf(parseMeta(store.row(id)?.meta ?? "{}", id))?.skill === row.id);
  return [...new Set([...said, ...shown, ...lines, ...moved].filter((x): x is string => typeof x === "string" && x !== row.id))];
}

/** `self/set-down.ts#SET_DOWN_META`, and what is read of it here. Not imported: that file reads the store. */
const SET_DOWN = "setDown";
function setDownOf(bag: Readonly<Record<string, unknown>>): { readonly line: string; readonly lines?: readonly string[]; readonly named?: boolean; readonly restedOn?: readonly string[]; readonly skill?: string } | null {
  const v = bag[SET_DOWN];
  return v !== null && typeof v === "object" && typeof (v as { line?: unknown }).line === "string" ? (v as { line: string }) : null;
}

/** All it was made from, the nearest first, through what those were made from. Never itself. */
export function* madeFromAll(store: Store, row: Pick<MemoryRow, "id" | "meta">): Generator<Ref> {
  const seen = new Set<Ref>([row.id]);
  for (const at of seen) {
    if (at !== row.id) yield at;
    for (const x of madeFrom(store, at === row.id ? row : store.row(at))) seen.add(x);
  }
}

function list(json: string): unknown[] {
  try {
    const v: unknown = JSON.parse(json);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
