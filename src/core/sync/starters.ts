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
 */
import { TOLD_CLAIM, TOLD_KIND, TOLD_SOURCE, isSetRevision, toldSet } from "../told.js";
import { asWritten } from "./as-written.js";
import { needsOf, wordsOf } from "./kinds.js";
import { landFields, setStamps, stampsOf } from "./handlers/land.js";
import { meet } from "./merge/meet.js";
import { newActionId } from "./record.js";
import { STATE } from "./tables.js";
import type { Store } from "../store/index.js";
import type { ApplyContext, Outcome } from "./apply.js";
import type { SyncTables } from "./tables.js";
import type { ActionDraft, MemoryAsWritten, Ref } from "./types.js";

const NOT_HERE = "starter.nothere.";
const MINE = "starter.mine.";
/** In the id of an entry that only says which starter an id is. */
const INTRODUCES = "act_starter_";

/** One name for a starter on every surface: local's and hosted's sets pair row by row (`reviseTold`). */
const NAMES: ReadonlyMap<string, string> = (() => {
  const hosted = toldSet("hosted");
  const pairs = toldSet("local").flatMap((m, i) => [[m.title, m.title], [hosted[i]?.title ?? m.title, m.title]] as const);
  return new Map([...toldSet("demo").map((m) => [m.title, m.title] as const), ...pairs]);
})();
const nameOf = (titles: readonly (string | null)[]): string | null => titles.map((t) => NAMES.get(t ?? "")).find((n) => n !== undefined) ?? null;

type Worded = { readonly title: string | null; readonly body: string; readonly reason: string };
/** Did somebody give it other words, here? An update's own words for it, a let-go and a replacement are not that. */
const reworded = (now: string, earlier: readonly Worded[]): boolean => earlier.some((v, i) => !isSetRevision(v.reason) && v.body !== (earlier[i + 1]?.body ?? now));

function historyOf(store: Store, id: Ref): readonly Worded[] {
  return [...store.versions(id)].sort((a, b) => a.seq - b.seq);
}
const isReworded = (store: Store, id: Ref): boolean => reworded(store.row(id)?.body ?? "", historyOf(store, id));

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
    // On its 24 hours already, its words are out of reach: which starter it is does.
    const said = isReworded(store, id) ? asWritten(store, id) : null;
    const now = JSON.stringify([id, tables.get(STATE.LOG) ?? "", said === null ? "" : row.content_hash]);
    if (tables.get(`${MINE}${name}`) === now) return [];
    const at = row.created_at ?? store.now();
    const first: ActionDraft = said === null
      ? { kind: "save", at, id: newActionId().replace("act_", INTRODUCES), payload: { memory: asPlantedAnywhere(id, name, row.learned_on) } }
      : { kind: "save", at, payload: { memory: { ...said, title: said.title ?? name } } };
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

/** Said of one that isn't here and can't come. */
export const isNotHere = (tables: SyncTables, ref: Ref): boolean => tables.get(`${NOT_HERE}${ref}`) !== undefined;

/** A starter arrives. Null: it is a memory like any other here (`merge/meet.ts`). */
export function meetStarter(ctx: ApplyContext<"save">): Outcome | null {
  const { store, tables, action, payload } = ctx;
  const m = payload.memory;
  if (m.source !== TOLD_SOURCE) return null;
  const earlier = payload.earlier ?? [];
  const name = nameOf([m.title, ...earlier.map((v) => v.title)]);
  const asPlanted = action.id.startsWith(INTRODUCES) || (earlier.length > 0 && !reworded(m.body, earlier));
  const known = store.row(ctx.here(m.id)) !== undefined;
  if (known) return action.id.startsWith(INTRODUCES) ? { is: "already" } : null;
  const own = name === null ? undefined : ownStarter(store, tables, name);
  const row = own === undefined ? undefined : store.row(own);
  const mine = own !== undefined && row !== undefined && isReworded(store, own);
  if (own === undefined || (asPlanted && mine && row?.body !== m.body)) {
    if (!asPlanted) {
      tables.set(`${NOT_HERE}${m.id}`, null);
      return null;
    }
    tables.set(`${NOT_HERE}${m.id}`, "1");
    return { is: "already" };
  }
  tables.set(`${NOT_HERE}${m.id}`, null);
  tables.join(m.id, own, "same-starter", store.now());
  // Gone here, or on its 24 hours: so is the other.
  if (row === undefined || store.holdState(own) !== null) return { is: "already" };
  if (action.id.startsWith(INTRODUCES)) return { is: "already" };
  // Its rows were read whole: what was put on it comes, and our build's words stay.
  if (asPlanted) return meet({ ...ctx, payload: { ...payload, earlier: [], memory: { ...m, title: row.title, body: row.body } } });
  // Nobody changed ours, so theirs takes its place, however late an update wrote ours anew.
  if (!mine) {
    setStamps(store, tables, own, { ...stampsOf(store, tables, own), title: [0, ""], body: [0, ""] });
    landFields(ctx, own, { title: m.title, body: m.body }, { stamp: [action.at, action.computer], saw: row.content_hash, model: m.model, reason: "changed-elsewhere" });
  }
  return null;
}

/** Ours of that name: the one still in recall first. One we had and erased is still the one that is meant. */
function ownStarter(store: Store, tables: SyncTables, name: string): Ref | undefined {
  const all = store.toldIds().filter((id) => nameOf([store.row(id)?.title ?? null, ...historyOf(store, id).map((v) => v.title)]) === name);
  const live = all.find((id) => store.row(id)?.archived === 0) ?? all[0];
  if (live !== undefined) return live;
  const said = tables.get(`${MINE}${name}`);
  const id = said === undefined ? undefined : (JSON.parse(said) as [Ref])[0];
  return id !== undefined && (store.isErased(id) || store.holdState(id) !== null) ? id : undefined;
}

/** Does this row keep to its computer when all rows are read: a starter nobody did anything to? */
export const staysAsPlanted = (store: Store, row: { readonly id: Ref; readonly source: string | null; readonly archived: number }): boolean =>
  row.source === TOLD_SOURCE && row.archived === 0 && store.versions(row.id).every((v) => isSetRevision(v.reason)) && (store.contradictionsOf([row.id]).get(row.id) ?? []).length === 0;
