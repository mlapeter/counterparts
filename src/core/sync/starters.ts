/**
 * THE STARTER NOTES (`core/told.ts`), on computers that sync. Every computer planted its own, so one starter has an id
 * on each, and they stay there while nobody does anything with them. What this keeps:
 *
 *   KNOWN BY WHICH STARTER IT IS, not by its id or its words, which differ by build and by surface. So before the
 *   first entry that names one of ours, the starter itself goes (`introduce`): the others then know which of theirs is
 *   meant, and the two are one from there on (`sync_same`). What is done to it lands on theirs: a correction takes its
 *   place, a let-go and a delete reach it, and two corrections made apart are two wordings of one memory as ever.
 *
 *   NOTHING WAITS FOR ONE THAT CAN'T COME. A store may not have it (an account gets fewer), or have words of its
 *   person's in its place. Then it is written down as not here (`isNotHere`), and what names it is done with.
 *
 * What becomes of one that arrives is `merge/meet.ts#meetStarter`: the store asks this file, and may not reach the handlers.
 */
import { TOLD_CLAIM, TOLD_KIND, TOLD_SOURCE, isSetRevision, toldSet } from "../told.js";
import { asWritten } from "./as-written.js";
import { needsOf, wordsOf } from "./kinds.js";
import { STATE } from "./tables.js";
import type { Store } from "../store/index.js";
import type { SyncTables } from "./tables.js";
import type { ActionDraft, AnyAction, MemoryAsWritten, Payloads, Ref, VersionAsWritten } from "./types.js";

export const NOT_HERE = "starter.nothere.";
const MINE = "starter.mine.";

/** One name for a starter on every surface: local's and hosted's sets pair row by row (`reviseTold`). */
const NAMES: ReadonlyMap<string, string> = (() => {
  const hosted = toldSet("hosted");
  const pairs = toldSet("local").flatMap((m, i) => [[m.title, m.title], [hosted[i]?.title ?? m.title, m.title]] as const);
  return new Map([...toldSet("demo").map((m) => [m.title, m.title] as const), ...pairs]);
})();
export const nameOf = (titles: readonly (string | null)[]): string | null => titles.map((t) => NAMES.get(t ?? "")).find((n) => n !== undefined) ?? null;

/**
 * AN ENTRY THAT ONLY SAYS WHICH STARTER AN ID IS: our own words and nobody's. It stays in the log whole, as the delete or
 * the let-go after it does, when the starter is erased too: a computer that was away or joins late can't place those
 * without it, and no row of the account's says it again.
 */
export const onlyIntroduces = (a: AnyAction): boolean => a.kind === "save" && a.payload !== null && a.words.length === 0 && (a.payload as Payloads["save"]).memory?.source === TOLD_SOURCE;

type Worded = { readonly title: string | null; readonly body: string; readonly reason: string };
/** Did somebody give it other words, here? An update's own words for it, a let-go and a replacement are not that. */
export const reworded = (now: Pick<Worded, "title" | "body">, earlier: readonly Worded[]): boolean =>
  earlier.some((v, i) => !isSetRevision(v.reason) && (["title", "body"] as const).some((k) => v[k] !== (earlier[i + 1] ?? now)[k]));

function historyOf(store: Store, id: Ref): readonly Worded[] {
  return [...store.versions(id)].sort((a, b) => a.seq - b.seq);
}
export const isReworded = (store: Store, id: Ref): boolean => reworded(store.row(id) ?? { title: null, body: "" }, historyOf(store, id));

const OF_A_DELETE: ReadonlySet<string> = new Set(["hold", "release", "erase", "delete.found"]);

/** What goes before `draft`: each starter it names that the log hasn't been told of, or whose words are others since. */
export function introduce(store: Store, tables: SyncTables, draft: ActionDraft): { readonly draft: ActionDraft; readonly sent: () => void }[] {
  // A delete needs no memory to be there, and is about one.
  const on = (draft.payload as { id?: unknown }).id;
  const named = new Set<Ref>([...(typeof on === "string" ? [on] : []), ...(draft.needs ?? needsOf(draft.kind, draft.payload as never)), ...(draft.words ?? wordsOf(draft.kind, draft.payload as never))]);
  return [...named].flatMap((id) => {
    const row = store.row(id);
    if (row === undefined || row.source !== TOLD_SOURCE) return [];
    const name = nameOf([row.title, ...historyOf(store, id).map((v) => v.title)]);
    if (name === null) return [];
    // Of one that is being deleted nobody's words are told: which starter it is does.
    const said = !OF_A_DELETE.has(draft.kind) && isReworded(store, id) ? asWritten(store, id) : null;
    // And which of the others' is this one, where that is known: in other words of a person's, its name alone doesn't say so.
    const names = tables.otherNames(id);
    // How often it was changed, never a print of its words: this row outlives an erase.
    const now = JSON.stringify([id, tables.get(STATE.LOG) ?? "", said === null ? 0 : historyOf(store, id).filter((v) => !isSetRevision(v.reason)).length, names]);
    if (tables.get(`${MINE}${name}`) === now) return [];
    const at = row.created_at ?? store.now();
    // As planted it has nobody's words, only ours: it goes though the starter is on a delete.
    const first: ActionDraft = said === null
      ? { kind: "save", at, words: [], payload: { memory: asPlantedAnywhere(id, name, row.learned_on), names } }
      : { kind: "save", at, words: [id], payload: { names, memory: { ...said, title: said.title ?? name }, earlier: [before(said, name, at, row.updated_at ?? store.now())] } };
    return [{ draft: first, sent: () => tables.set(`${MINE}${name}`, now) }];
  });
}

/** Which starter, and nothing of this store's: the set's own words, whatever surface or build planted it. */
function asPlantedAnywhere(id: Ref, name: string, learnedOn: string): MemoryAsWritten {
  const body = [...toldSet("local"), ...toldSet("demo")].find((m) => m.title === name)?.body ?? name;
  return {
    id, type: "memory", kind: TOLD_KIND, title: name, body, learnedOn, happenedOn: null, eventDate: null, occurredOn: null, saidBy: null, status: null, model: null,
    source: TOLD_SOURCE, about: null, aboutBy: null, salience: { novelty: null, relevance: TOLD_CLAIM, emotional: 0, predictive: TOLD_CLAIM, claimed: TOLD_CLAIM },
    subjectKind: null, birthRoute: null, confidence: null, origin: { session: null, ref: null, spanHash: null }, project: null, meta: {}, tags: [], feelings: [], traits: [], subjects: [],
  };
}

/** The words it was planted with, so that whoever hears of it knows somebody changed them. */
function before(m: MemoryAsWritten, name: string, at: number, until: number): VersionAsWritten {
  const p = asPlantedAnywhere(m.id, name, m.learnedOn);
  return { reason: "as-planted", title: p.title, body: p.body, meta: {}, learnedOn: p.learnedOn, happenedOn: null, eventDate: null, occurredOn: null, saidBy: null, status: null, model: null, writtenAt: at, archivedAt: until };
}

/** Said of one that isn't here and can't come. */
export const isNotHere = (tables: SyncTables, ref: Ref): boolean => tables.get(`${NOT_HERE}${ref}`) !== undefined;

/** Ours of that name: the one still in recall first. One we had and erased is still the one that is meant. */
export function ownStarter(store: Store, tables: SyncTables, name: string): Ref | undefined {
  const all = store.toldIds().filter((id) => nameOf([store.row(id)?.title ?? null, ...historyOf(store, id).map((v) => v.title)]) === name);
  const live = all.find((id) => store.row(id)?.archived === 0) ?? all[0];
  if (live !== undefined) return live;
  const said = tables.get(`${MINE}${name}`);
  const id = said === undefined ? undefined : (JSON.parse(said) as [Ref])[0];
  return id !== undefined && (store.isErased(id) || store.holdState(id) !== null) ? id : undefined;
}

/** Does this row keep to its computer when all rows are read: a starter nobody did anything to? */
export const staysAsPlanted = (store: Store, row: { readonly id: Ref; readonly source: string | null; readonly archived: number; readonly about: string | null }): boolean =>
  row.source === TOLD_SOURCE && row.archived === 0 && row.about === null && store.tagsOf(row.id).length === 0 && store.feelingsFor(row.id).length === 0 && store.versions(row.id).every((v) => isSetRevision(v.reason)) && (store.contradictionsOf([row.id]).get(row.id) ?? []).length === 0;
