/**
 * A MEMORY ARRIVES WHOLE, as its door wrote it (`types.ts#MemoryAsWritten`):
 * its words, dates, marks, tags, feelings and nudges, under the id and the
 * instant it was born with. Used by every kind that brings one (`save`,
 * `card.save`, `handoff.write`). Builder D.
 *
 * ITS STRENGTH STARTS AS A NEW MEMORY'S HERE, counted from this store's own
 * lived day: uses travel as marks, and the first merge sends what was gathered
 * before (`strength`).
 */
import { FROM_COMPUTER_META } from "../defaults.js";
import { isRef } from "../kinds.js";
import { setStamps, stampsOf } from "./land.js";
import type { PutInput, Store } from "../../store/index.js";
import type { ApplyContext, Outcome } from "../apply.js";
import type { SyncTables } from "../tables.js";
import type { ActionKind, FeelingAsWritten, MemoryAsWritten, ProjectAddress, Ref, StrengthCarried, TagAsWritten, TraitAsWritten, VersionAsWritten } from "../types.js";

/** Where an arriving memory keeps its project, as a git address: this computer may have no folder for it. */
export const PROJECT_META = "projectAddress";

export interface Carried {
  readonly earlier?: readonly VersionAsWritten[] | undefined;
  readonly strength?: StrengthCarried | undefined;
  /** Leave it out of recall from birth, for this reason (a handoff's earlier words). */
  readonly archived?: string;
}

export function bear<K extends ActionKind>(ctx: ApplyContext<K>, m: MemoryAsWritten, carried: Carried = {}): Outcome {
  const { store, tables, action } = ctx;
  const id = ctx.here(m.id);
  if (store.row(id) !== undefined) return { is: "already" };

  const earlier = (carried.earlier ?? []).filter((v) => v.body.trim().length > 0);
  store.put(input(ctx, m, earlier[0], carried.strength));
  // Its earlier words, each revised into the next, so the versions read here as they did there.
  earlier.forEach((v, i) => {
    const next = earlier[i + 1] ?? m;
    store.revise(id, {
      body: next.body,
      title: next.title,
      meta: metaHere(metaChange(v.meta, next.meta), ctx.here),
      learnedOn: next.learnedOn,
      ...(next.happenedOn === null ? {} : { happenedOn: next.happenedOn }),
      eventDate: next.eventDate,
      occurredOn: next.occurredOn,
      saidBy: next.saidBy,
      status: next.status,
      ...(next.model === null ? {} : { model: next.model }),
      reason: v.reason,
      authoredAt: v.archivedAt,
    });
  });
  if (earlier.length > 0) {
    // Those changes were made there, not here.
    const stamps = stampsOf(store, tables, id);
    setStamps(store, tables, id, Object.fromEntries(Object.entries(stamps).map(([f, s]) => [f, [s[0], action.computer] as const])));
  }
  if (carried.strength !== undefined && carried.strength.fade !== 1) store.updatePhysics(id, { fade: carried.strength.fade });
  if (m.confidence !== null) store.setBeliefFields(id, { confidence: m.confidence });
  addMarks(store, tables, id, m);
  if (m.type === "schema") linksWaitingFor(store, tables, id);
  if (carried.archived !== undefined) store.archive(id, carried.archived);
  return { is: "applied" };
}

function input<K extends ActionKind>(ctx: ApplyContext<K>, m: MemoryAsWritten, first: VersionAsWritten | undefined, s: StrengthCarried | undefined): PutInput {
  const { store, tables, action } = ctx;
  const words = first ?? m;
  const scope = m.project === null ? null : folderOf(tables, m.project);
  const { origin: _o, source: _s, ...bag } = metaHere(words.meta, ctx.here);
  return {
    id: m.id,
    type: m.type,
    kind: m.kind,
    body: words.body,
    ...some("title", words.title),
    learnedOn: words.learnedOn,
    ...some("happenedOn", words.happenedOn),
    ...some("eventDate", words.eventDate),
    ...some("occurredOn", words.occurredOn),
    ...some("saidBy", words.saidBy),
    ...some("status", words.status),
    ...some("model", words.model),
    authoredAt: action.at,
    meta: {
      ...bag,
      // One sent on by a second computer still says where it was written.
      [FROM_COMPUTER_META]: typeof bag[FROM_COMPUTER_META] === "string" ? bag[FROM_COMPUTER_META] : action.computer,
      ...(m.project === null ? {} : { [PROJECT_META]: m.project }),
    },
    salience: m.salience,
    ...some("source", m.source),
    origin: { ...some("session", m.origin.session), ...some("scope", scope), ...some("ref", m.origin.ref), ...some("spanHash", m.origin.spanHash) },
    ...some("about", m.about),
    ...some("aboutBy", m.aboutBy),
    ...some("subjectKind", m.subjectKind),
    ...some("birthRoute", m.birthRoute),
    ...(s === undefined
      ? {}
      : { physics: { uses: s.uses, reinforcedDays: s.reinforcedDays, consolidated: s.consolidated, promotedIdentity: s.promotedIdentity, protected: s.protected, legacy: s.legacy, lastUsedDay: store.livedDay() } }),
  };
}

export function some<K extends string, V>(key: K, value: V | null | undefined): { [P in K]?: V } {
  return (value === null || value === undefined ? {} : { [key]: value }) as { [P in K]?: V };
}

/** A bag with every id in it called what it is called here: a belief's card (`entityId`), what a fold was made from. */
export function metaHere(meta: Readonly<Record<string, unknown>>, here: (id: Ref) => Ref): Record<string, unknown> {
  const at = (v: unknown): unknown => {
    if (isRef(v)) return here(v);
    if (Array.isArray(v)) return v.map(at);
    if (typeof v !== "object" || v === null) return v;
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, at(x)]));
  };
  return at(meta) as Record<string, unknown>;
}

/** A revise merges `meta`, so a key the next words had dropped is set to null rather than left. */
function metaChange(before: Readonly<Record<string, unknown>>, after: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const own = ["origin", "source", "build"];
  const dropped = Object.keys(before).filter((k) => !(k in after) && !own.includes(k));
  return Object.fromEntries([...dropped.map((k) => [k, null]), ...Object.entries(after).filter(([k]) => !own.includes(k))]);
}

/** This computer's folder for a project: the one seen last, when there are two. */
export function folderOf(tables: SyncTables, address: ProjectAddress): string | null {
  return tables.db.get<{ folder: string }>("SELECT folder FROM sync_folders WHERE address = ? ORDER BY at DESC, folder LIMIT 1", address)?.folder ?? null;
}

// ── what it gathered ────────────────────────────────────────────────────────

export function addMarks(store: Store, tables: SyncTables, id: Ref, m: Pick<MemoryAsWritten, "tags" | "feelings" | "traits" | "subjects">): void {
  addTags(store, id, m.tags);
  addFeelings(store, id, m.feelings);
  addTraits(store, id, m.traits);
  for (const s of m.subjects) {
    const card = tables.here(s);
    if (store.row(card) !== undefined) store.linkSubjects([{ memoryId: id, subjectId: card }], "named");
    // The card may be behind it in the log, or never come. The memory doesn't wait: the link does.
    else tables.set(`${LINK}${card}`, JSON.stringify([...new Set([...linkList(tables, card), id])]));
  }
}

const LINK = "link.";
function linkList(tables: SyncTables, card: Ref): string[] {
  const v = tables.get(`${LINK}${card}`);
  return v === undefined ? [] : (JSON.parse(v) as string[]);
}
/** A card has arrived: link the memories that came before it and named it. */
function linksWaitingFor(store: Store, tables: SyncTables, card: Ref): void {
  const ids = linkList(tables, card).filter((id) => store.row(id) !== undefined);
  if (ids.length > 0) store.linkSubjects(ids.map((memoryId) => ({ memoryId, subjectId: card })), "named");
  tables.set(`${LINK}${card}`, null);
}

/** Returns how many were new. A tag keeps how it was given. */
export function addTags(store: Store, id: Ref, tags: readonly TagAsWritten[]): number {
  let n = 0;
  for (const t of tags) n += store.tagMemory(id, [t.tag], t.via);
  return n;
}

/** Each under the id it was given, so the same one twice is one. Returns how many were new. */
export function addFeelings(store: Store, id: Ref, feelings: readonly FeelingAsWritten[]): number {
  const have = new Set(store.feelingsFor(id).map((f) => f.id));
  let left = feelings.filter((f) => !have.has(f.id));
  const n = left.length;
  // The one beneath goes in first; one whose own isn't anywhere stands by itself.
  while (left.length > 0) {
    const coming = new Set(left.map((f) => f.id));
    const ready = left.filter((f) => f.beneath === null || !coming.has(f.beneath));
    for (const f of ready.length > 0 ? ready : left.slice(0, 1)) {
      store.addFeelings(
        id,
        [{
          whose: f.whose, core: f.core, emotion: f.emotion, strength: f.strength, carriedBy: f.carriedBy,
          ...some("otherWord", f.otherWord), ...some("valence", f.valence),
          ...(f.beneath !== null && have.has(f.beneath) ? { beneath: f.beneath } : {}),
        }],
        { ...some("model", f.model), provenance: [{ id: f.id, source: f.source, recordedLater: f.recordedLater, createdAt: f.at }] },
      );
      have.add(f.id);
    }
    left = left.filter((f) => !have.has(f.id));
  }
  return n;
}

export function addTraits(store: Store, id: Ref, traits: readonly TraitAsWritten[]): number {
  const have = new Set(store.traitsFor(id).map((t) => t.id));
  const fresh = traits.filter((t) => !have.has(t.id));
  if (fresh.length === 0) return 0;
  store.addTraits(
    id,
    fresh.map((t) => ({ axis: t.axis, toward: t.toward, strength: t.strength, carriedBy: t.carriedBy })),
    { provenance: fresh.map((t) => ({ id: t.id, source: t.source, model: t.model, createdAt: t.at })) },
  );
  return fresh.length;
}
