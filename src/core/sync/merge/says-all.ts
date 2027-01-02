/**
 * DOES A ROW FROM ANOTHER COMPUTER SAY EVERYTHING there is about this memory
 * here, once it has landed? What an entry can add without the memory's own
 * number counting it: a tag, a feeling, a nudge, who it is about, another name,
 * and the returns it was strengthened by. Its words are told apart by the row's
 * id (`rows.ts#keyOf`). When in doubt, no: then it is told once more, which
 * adds nothing anywhere.
 */
import { strengthAsWritten } from "../as-written.js";
import type { Store } from "../../store/index.js";
import type { SyncTables } from "../tables.js";
import { aboutAllIn } from "../handlers/about.js";
import type { AboutSaid, MemoryAsWritten, Ref, StrengthCarried } from "../types.js";

export function saysAllOf(store: Store, t: SyncTables, m: MemoryAsWritten, names: readonly Ref[], strength: StrengthCarried | undefined, marks: AboutSaid): boolean {
  const id = t.here(m.id);
  const row = store.row(id);
  if (row === undefined) return false;
  const all = (here: readonly string[], said: readonly string[]): boolean => {
    const has = new Set(said);
    return here.every((x) => has.has(x));
  };
  return (
    (row.about ?? null) === (m.about ?? null) && (row.about_by ?? null) === (m.aboutBy ?? null) && aboutAllIn(t, row, marks) &&
    all(store.tagsOf(id).map((x) => x.tag), m.tags.map((x) => x.tag)) &&
    all(store.feelingsFor(id).map((x) => x.id), m.feelings.map((x) => x.id)) &&
    all(store.traitsFor(id).map((x) => x.id), m.traits.map((x) => x.id)) &&
    all(store.subjectLinksOf(id).filter((l) => l.via === "named").map((l) => l.subjectId), m.subjects.map((s) => t.here(s))) &&
    all(t.otherNames(id), [m.id, ...names]) &&
    stronger(strengthAsWritten(store, id), strength)
  );
}

/** Nothing gathered here that it doesn't know of. Said without any: a memory as it was born. */
function stronger(here: StrengthCarried | null, said: StrengthCarried | undefined): boolean {
  if (here === null) return true;
  const key = (r: { readonly on: string; readonly source: string }): string => `${r.on} ${r.source}`;
  const known = new Set((said?.returned ?? []).map(key));
  return here.uses <= (said?.uses ?? 0) && (here.returned ?? []).every((r) => known.has(key(r)));
}
