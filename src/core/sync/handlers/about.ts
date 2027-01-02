/**
 * WHOSE A MEMORY IS, said on two computers while neither heard the other, ends
 * the same everywhere. Each marking says which ones it replaced, as far as it
 * knew them: those are gone, whoever said them. Of two that didn't know each
 * other the person's stands before a session's, a session's before a night's,
 * and between equals the one given later. In the same moment: the mark, then
 * the name, that comes last.
 *
 * Every store keeps the marks nothing has replaced and the names of the
 * replaced ones (`sync_state`, `about.<memory>`). Two such are joined by
 * putting them together, so the order they come in, and how often, makes no
 * difference. What was said here since is read off the store's own lines.
 */
import { bornOf } from "./land.js";
import type { AboutMark, AboutSetter } from "../../store/marks.js";
import type { MemoryRow, Store } from "../../store/index.js";
import type { SyncTables } from "../tables.js";
import type { AboutSaid, Instant, MemoryAsWritten, Ref } from "../types.js";

type Word = AboutSaid["heads"][number];
type Noted = AboutSaid & { /** The last of the store's own lines that is in it. */ readonly seq: number };

/** More than anybody marks one memory; beyond it the first named go. */
const MOST = 100;
const key = (id: Ref): string => `about.${id}`;
const rank = (by: string): number => (by === "owner" ? 2 : by === "writer" || by === "self" ? 1 : 0);
/** No later than the account had it: a clock may run ahead. */
const noLater = (at: Instant, came: Instant | null | undefined): Instant => Math.min(at, came ?? Infinity);
const over = (x: Word, y: Word): number => rank(x.by) - rank(y.by) || x.at - y.at || (x.about < y.about ? -1 : x.about > y.about ? 1 : x.name < y.name ? -1 : 1);

/** A mark that came with the memory goes by the memory's id. */
const withIt = (id: Ref, about: string | null, by: string | null, at: Instant): AboutSaid => ({ heads: about === null || by === null ? [] : [{ name: id, at, about: about as AboutMark, by: by as AboutSetter }], gone: [] });

/** All that is known here. */
export function aboutHere(t: SyncTables, row: MemoryRow): AboutSaid {
  const { heads, gone } = read(t, row);
  return { heads, gone };
}
function read(t: SyncTables, row: MemoryRow): Noted {
  const raw = t.get(key(row.id));
  const noted = raw === undefined ? null : (JSON.parse(raw) as Noted);
  const lines = t.db.all<{ seq: number; at: Instant; actor: string | null; reason: string | null }>("SELECT seq, at, actor, reason FROM core_events WHERE memory_id = ? AND action = 'about' AND seq > ? ORDER BY seq", row.id, noted?.seq ?? 0);
  let is: Noted = noted ?? { seq: 0, ...(lines.length === 0 ? withIt(row.id, row.about ?? null, row.about_by ?? null, bornOf(t, row)) : { heads: [], gone: [row.id] }) };
  for (const l of lines) {
    // `<mark> (was …)`, as `Store#setAbout` writes it.
    const about = (l.reason ?? "").split(" ")[0] as AboutMark;
    is = { seq: l.seq, heads: [{ name: `${String(l.at)}.${t.computer() ?? ""}`, at: l.at, about, by: (l.actor ?? "writer") as AboutSetter }], gone: [...is.gone, ...is.heads.map((w) => w.name)] };
  }
  return is;
}

/** What goes with a row or a marking. Nothing for a mark that came with the memory: that is in the memory. */
export function aboutTold(t: SyncTables, row: MemoryRow): { marks?: AboutSaid } {
  const marks = aboutHere(t, row);
  return marks.gone.length === 0 && marks.heads.every((w) => w.name === row.id) ? {} : { marks };
}
/** What a row says: its own account, or the mark its memory came with. */
export const aboutOfRow = (m: MemoryAsWritten, marks: AboutSaid | undefined, born: Instant): AboutSaid => marks ?? withIt(m.id, m.about, m.aboutBy, born);

/** Put together with what is here, and the one that stands is set. True: that changed what the store says. */
export function landAbout(store: Store, t: SyncTables, id: Ref, said: AboutSaid, came: Instant | null, why: string | null = null): boolean {
  const row = store.row(id);
  if (row === undefined || row.type !== "memory" || (said.heads.length === 0 && said.gone.length === 0)) return false;
  const here = read(t, row);
  const gone = [...new Set([...here.gone, ...said.gone])].slice(-MOST);
  const heads = new Map<string, Word>(here.heads.map((w) => [w.name, w]));
  for (const w of said.heads) heads.set(w.name, { ...w, at: Math.min(noLater(w.at, came), heads.get(w.name)?.at ?? Infinity) });
  for (const name of gone) heads.delete(name);
  const left = [...heads.values()].sort(over).slice(-MOST);
  const stands = left.at(-1);
  const sets = stands !== undefined && (row.about !== stands.about || row.about_by !== stands.by);
  if (sets) store.setAbout(id, stands.about, { by: stands.by, why });
  const seq = t.db.get<{ seq: number | null }>("SELECT MAX(seq) AS seq FROM core_events WHERE memory_id = ? AND action = 'about'", id)?.seq ?? 0;
  t.set(key(id), JSON.stringify({ seq, heads: left, gone } satisfies Noted));
  return sets;
}

/** Does this account have all that is known here? */
export function aboutAllIn(t: SyncTables, row: MemoryRow, said: AboutSaid): boolean {
  const here = aboutHere(t, row);
  const [heads, gone] = [new Set(said.heads.map((w) => w.name)), new Set(said.gone)];
  return here.heads.every((w) => heads.has(w.name)) && here.gone.every((x) => gone.has(x));
}
