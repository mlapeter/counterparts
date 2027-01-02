/**
 * THE REASONS SOMEBODY WROTE ON ROWS (2027-01-02): why a pair was settled, a memory corrected, put away, marked or given
 * its place in the core, an open item closed, my page rewritten. Each can quote ANOTHER memory, which nothing links it
 * to. When that one is erased the reason goes, whole, and what was decided stands: the answer, the pair, who and when.
 *
 * Whole and not cut, as a night is (`night-words.ts`): a computer the memory never reached can't tell which words were
 * its, and two computers would keep different reasons for good.
 *
 * Apart from `owner-op-seam.ts`, which few files may import: this only says what there is, and how one is taken out.
 */
import type { Db } from "./db.js";
import type { CoreEventRow, EventRow, MemoryRow, SettleRow, VersionRow } from "./index.js";

/** What the code writes as a reason: `merged`, `thread-closed`. Never somebody's words, and undoing goes by it. */
export const REASON_CODE = /^[a-z][a-z0-9_.:-]{0,60}$/;
/** What a reason says that went with another memory's erase. */
export const TAKEN_OUT = "(taken out with a deleted memory)";
/** What a reason says that went with an erase of one of the memories it is about. */
export const NO_LONGER_KEPT = "(no longer kept)";

/** A mark's front, `me (was work): `, which the doctor counts by (`Store#setAbout`). It stays. */
const MARK_FRONT = /^\w+ \(was \w+\): /;
const frontOf = (action: string, reason: string): string => (action === "about" ? (MARK_FRONT.exec(reason)?.[0] ?? "") : "");

/** In a memory's `meta`, or an earlier wording's: why my page or a chapter was rewritten or cleared, why an open item was closed. */
const IN_META = [["reason"], ["cleared", "reason"], ["threadClosedBy", "why"]] as const;
/** Cheap, asked before the JSON is read. */
const MAY_SAY = /"(?:reason|threadClosedBy)"/;
/** The one line of the log that repeats somebody's reason: my page rewritten or cleared (`core/self/index.ts`). */
const PAGE_EVENT = "self.page.revised";
/**
 * And the one that keeps a page with its reason: sent back as too long, for the night it was sent, or written without what
 * says a deleted memory, for an undo (`self/index.ts#keepHeldPage`, `#pageWholeAgain`).
 */
const HELD_EVENT = "self.page.refused";
/** Meta: what the night thought looks done, with why (`core/open-close.ts`). */
const MAY_BE_DONE = "open.mayBeDone";

const written = (reason: unknown): reason is string => typeof reason === "string" && reason !== "" && reason !== TAKEN_OUT && reason !== NO_LONGER_KEPT && !REASON_CODE.test(reason);

type Bag = Record<string, unknown>;
const bagOf = (v: unknown): Bag | null => (v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Bag) : null);
const parsed = (json: string): Bag | null => {
  try {
    return bagOf(JSON.parse(json));
  } catch {
    return null;
  }
};

/** A bag with the reasons `goes` is true of taken out; the same object when there is none. */
function bagWithout(bag: Bag, goes: (why: string) => boolean): Bag {
  let now = bag;
  for (const [first, second] of IN_META) {
    const inner = second === undefined ? null : bagOf(now[first]);
    const why = second === undefined ? now[first] : inner?.[second];
    if (written(why) && goes(why)) now = { ...now, [first]: second === undefined ? TAKEN_OUT : { ...inner, [second]: TAKEN_OUT } };
  }
  return now;
}

/** A `meta` column with them taken out; the same text when there is none. */
function metaWithout(json: string, goes: (why: string) => boolean): string {
  const bag = MAY_SAY.test(json) ? parsed(json) : null;
  const now = bag === null ? null : bagWithout(bag, goes);
  return now === null || now === bag ? json : JSON.stringify(now);
}

/** What a page held there says, its reason among it; null when none is. It goes as one: the page that stands is another. */
function heldWords(payload: string | null): string | null {
  const held = payload?.includes('"held"') === true ? bagOf(parsed(payload)?.["held"]) : null;
  const words: string[] = [];
  const read = (v: unknown): void => (typeof v === "string" ? void words.push(v) : v !== null && typeof v === "object" ? Object.values(v).forEach(read) : undefined);
  if (held !== null) for (const key of ["body", "reason", "short", "setDown", "cut"]) read(held[key]);
  return words.length === 0 ? null : words.join("\n");
}
const withoutHeld = (payload: string): string => JSON.stringify({ ...parsed(payload), held: null });

/** What the night thought looks done, the same way. */
function mayBeDoneWithout(json: string, goes: (why: string) => boolean, of?: string): string {
  const bag = parsed(json);
  if (bag === null || !Array.isArray(bag["items"])) return json;
  const items = bag["items"].map((x: unknown) => {
    const i = bagOf(x);
    return i !== null && (of === undefined || i["id"] === of) && written(i["why"]) && goes(i["why"]) ? { ...i, why: TAKEN_OUT } : x;
  });
  return items.every((x, i) => x === (bag["items"] as unknown[])[i]) ? json : JSON.stringify({ ...bag, items });
}

/** One reason as it stands on a row. */
export interface Reason {
  /** Whose row it is: a memory's id, or a pair's; empty for a page that was held, which is nobody's. */
  readonly of: string;
  readonly why: string;
  /** Inside the caller's transaction. */
  takeOut(): void;
}

/** Where a column may say more than a code, in SQL, so that the codes of a large store aren't read one by one. */
const MORE_THAN_A_CODE = (c: string): string => `${c} IS NOT NULL AND (${c} GLOB '*[^-a-z0-9_.:]*' OR ${c} GLOB '[^a-z]*' OR length(${c}) > 61)`;

/** EVERY REASON SOMEBODY WROTE ON A ROW, and not taken out already. The one list of them: the erase and sync go by it. */
export function reasonsOnRows(db: Db): Reason[] {
  const out: Reason[] = [];
  const there = (table: string): boolean => db.get("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", table) !== undefined;
  for (const [table, of, column, action] of [
    ["contradiction_settles", "pair_id", "why", "''"],
    ["memories", "id", "archived_reason", "''"],
    ["versions", "memory_id", "reason", "''"],
    ["core_events", "memory_id", "reason", "action"],
  ] as const) {
    if (!there(table)) continue;
    for (const r of db.all<{ k: number; of: string; said: string; action: string }>(`SELECT rowid AS k, ${of} AS "of", ${column} AS said, ${action} AS action FROM ${table} WHERE ${MORE_THAN_A_CODE(column)}`)) {
      const front = frontOf(r.action, r.said);
      const why = r.said.slice(front.length);
      if (written(why)) out.push({ of: r.of, why, takeOut: () => void db.run(`UPDATE ${table} SET ${column} = ? WHERE rowid = ?`, front + TAKEN_OUT, r.k) });
    }
  }
  for (const [table, of] of [["memories", "id"], ["versions", "memory_id"]] as const) {
    for (const r of db.all<{ k: number; of: string; meta: string }>(`SELECT rowid AS k, ${of} AS "of", meta FROM ${table} WHERE instr(meta, '"reason"') > 0 OR instr(meta, '"threadClosedBy"') > 0`)) {
      const whys = new Set<string>();
      metaWithout(r.meta, (why) => (whys.add(why), false));
      // Read again at each: another of the same row may have gone meanwhile.
      const now = (): string => db.get<{ meta: string }>(`SELECT meta FROM ${table} WHERE rowid = ?`, r.k)?.meta ?? "{}";
      for (const why of whys) out.push({ of: r.of, why, takeOut: () => void db.run(`UPDATE ${table} SET meta = ? WHERE rowid = ?`, metaWithout(now(), (x) => x === why), r.k) });
    }
  }
  for (const r of db.all<{ k: number; of: string; payload: string }>(`SELECT seq AS k, ref AS "of", payload FROM events WHERE name = ? AND payload IS NOT NULL`, PAGE_EVENT)) {
    const why = parsed(r.payload)?.["reason"];
    if (written(why)) out.push({ of: r.of, why, takeOut: () => void db.run("UPDATE events SET payload = ? WHERE seq = ?", metaWithout(r.payload, (x) => x === why), r.k) });
  }
  for (const r of db.all<{ k: number; payload: string }>(`SELECT seq AS k, payload FROM events WHERE name = ? AND instr(payload, '"held"') > 0`, HELD_EVENT)) {
    const why = heldWords(r.payload);
    if (why !== null) out.push({ of: "", why, takeOut: () => void db.run("UPDATE events SET payload = ? WHERE seq = ?", withoutHeld(r.payload), r.k) });
  }
  const done = (): string => db.get<{ value: string }>("SELECT value FROM meta WHERE key = ?", MAY_BE_DONE)?.value ?? "{}";
  for (const x of ((): unknown[] => ((v) => (Array.isArray(v) ? v : []))(parsed(done())?.["items"]))()) {
    const [of, why] = [bagOf(x)?.["id"], bagOf(x)?.["why"]];
    if (typeof of === "string" && written(why)) out.push({ of, why, takeOut: () => void db.run("UPDATE meta SET value = ? WHERE key = ?", mayBeDoneWithout(done(), (w) => w === why, of), MAY_BE_DONE) });
  }
  return out;
}

/** Takes out each of these that `quotes` is true of, off the list too. Inside the caller's transaction. Returns how many. */
export function takeReasonsOut(reasons: Reason[], quotes: (why: string) => boolean): number {
  const stay = reasons.filter((r) => !quotes(r.why) || (r.takeOut(), false));
  const n = reasons.length - stay.length;
  reasons.length = 0;
  for (const r of stay) reasons.push(r);
  return n;
}

/** ROWS AS THEY ARE SEEN while the erase can still be undone: without the reasons `goes` is true of, nothing stored changed (`shown.ts`). */
export class SeenReasons {
  private readonly goes: (why: string) => boolean;
  constructor(goes: (why: string) => boolean) {
    this.goes = goes;
  }
  private said(reason: string | null, front = ""): string | null {
    const why = reason?.slice(front.length);
    return written(why) && this.goes(why) ? front + TAKEN_OUT : reason;
  }
  settle = (r: SettleRow): SettleRow => this.changed(r, "why", this.said(r.why));
  coreEvent = <T extends Pick<CoreEventRow, "reason"> & { readonly action?: string }>(r: T): T => this.changed(r, "reason", this.said(r.reason, r.reason === null ? "" : frontOf(r.action ?? "", r.reason)) as T["reason"]);
  memory = <T extends Pick<MemoryRow, "archived_reason" | "meta">>(r: T): T => this.changed(this.changed(r, "archived_reason", this.said(r.archived_reason) as T["archived_reason"]), "meta", metaWithout(r.meta, this.goes) as T["meta"]);
  version = (r: VersionRow): VersionRow => this.changed(this.changed(r, "reason", this.said(r.reason) ?? r.reason), "meta", metaWithout(r.meta, this.goes));
  event = (r: EventRow): EventRow => {
    if (r.payload === null || (r.name !== PAGE_EVENT && r.name !== HELD_EVENT)) return r;
    if (r.name === PAGE_EVENT) return this.changed(r, "payload", metaWithout(r.payload, this.goes));
    const held = heldWords(r.payload);
    return held !== null && this.goes(held) ? { ...r, payload: withoutHeld(r.payload) } : r;
  };
  reason = (r: string | null): string | null => this.said(r);
  bag = (meta: Bag): Bag => bagWithout(meta, this.goes);
  /** A value of the store's `meta` table. */
  value = (key: string, value: string | undefined): string | undefined => (key === MAY_BE_DONE && value !== undefined ? mayBeDoneWithout(value, this.goes) : value);
  private changed<T, K extends keyof T>(row: T, key: K, value: T[K]): T {
    return row[key] === value ? row : { ...row, [key]: value };
  }
}
