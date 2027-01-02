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
import { existsSync } from "node:fs";

import { asWritten } from "../as-written.js";
import { FROM_COMPUTER_META } from "../defaults.js";
import { isRef } from "../kinds.js";
import { aboutOfRow, landAbout } from "./about.js";
import { setStamps, stampsOf, stampsThere } from "./land.js";
import { COPIED } from "../made-from.js";
import { notOfAnUndoneNight } from "./night-undone.js";
import { ownTagsAfter } from "./order.js";
import { REDACTED_REFLECTION } from "../../store/reflection-words.js";
import type { PutInput, Store } from "../../store/index.js";
import type { ApplyContext, Outcome } from "../apply.js";
import type { SyncTables } from "../tables.js";
import type { AboutSaid, ActionKind, ArchivedThere, ChangedThere, FeelingAsWritten, MemoryAsWritten, ProjectAddress, Ref, StrengthCarried, TagAsWritten, TraitAsWritten, VersionAsWritten } from "../types.js";

/** Where an arriving memory keeps its project, as a git address: this computer may have no folder for it. */
export const PROJECT_META = "projectAddress";

export interface Carried {
  readonly earlier?: readonly VersionAsWritten[] | undefined;
  readonly strength?: StrengthCarried | undefined;
  readonly changed?: ChangedThere | undefined;
  /** Leave it out of recall from birth (a handoff's earlier words; one the librarian archived where it comes from). */
  readonly archived?: ArchivedThere | undefined;
}

export function bear<K extends ActionKind>(ctx: ApplyContext<K>, m: MemoryAsWritten, carried: Carried = {}): Outcome {
  const { store, tables, action } = ctx;
  const id = ctx.here(m.id);
  if (store.row(id) !== undefined) return { is: "already" };
  // Its id is taken while a delete waits out its 24 hours: an undo brings it back, an erase makes this moot.
  if (store.holdState(id) !== null) return { is: "waiting", reason: "on-a-delete" };

  store.put(input(ctx, m));
  const earlier = (carried.earlier ?? []).filter((v) => v.body.trim().length > 0).map((v) => ({ ...v, meta: metaHere(v.meta, ctx.here) }));
  if (earlier.length > 0 || carried.strength !== undefined) {
    store.adoptHistory(id, { earlier, ...(carried.strength === undefined ? {} : { strength: carried.strength }) });
    // Those changes were made there, not here.
    const stamps = carried.changed === undefined ? stampsOf(store, tables, id) : stampsThere(carried.changed, action.computer, ctx.receivedAt);
    setStamps(store, tables, id, Object.fromEntries(Object.entries(stamps).map(([f, s]) => [f, carried.changed === undefined ? ([s[0], action.computer] as const) : s])));
  }
  if (m.confidence !== null) store.setBeliefFields(id, { confidence: m.confidence });
  addMarks(store, tables, id, m);
  const marks = (ctx.payload as { readonly marks?: AboutSaid } | null)?.marks;
  if (marks !== undefined || id !== m.id) landAbout(store, tables, id, aboutOfRow(m, marks, action.at), ctx.receivedAt);
  if (m.type === "schema") linksWaitingFor(store, tables, id, [id]);
  if (carried.archived !== undefined) store.archive(id, carried.archived.reason, { authoredAt: carried.archived.at });
  return { is: "applied" };
}

/** What a memory may say nothing of, and is filled in from another telling of it under another id (`../merge/meet.ts`). */
const MAY_BE_EMPTY = ["happenedOn", "eventDate", "occurredOn", "saidBy", "status"] as const;

/**
 * Without what was taken off it since: a tag this computer took off later in
 * the log, a feeling of a night that is undone here, a date that was cleared
 * here after it was last set there, a place in the core it was let go from. Rows sent again (`../merge/rows.ts`) tell
 * them as they were.
 */
export function asItStands<K extends "save" | "card.save">(ctx: ApplyContext<K>): ApplyContext<K> {
  const { memory } = ctx.payload;
  const id = ctx.here(memory.id);
  const mine = memory.tags.length === 0 ? null : ownTagsAfter(ctx.tables, id, ctx.seq ?? 0);
  const tags = mine === null ? memory.tags : memory.tags.filter((t) => mine(t.tag) !== "off");
  const feelings = notOfAnUndoneNight(ctx.store, id, memory.feelings);
  // Let go from the core here: what it had gathered elsewhere doesn't put it back. A keep since is an entry of its own.
  const strength = ctx.payload.strength?.promotedIdentity === true && ctx.store.row(id)?.promoted_identity === 0 && ctx.store.coreDemoted(id) ? { strength: { ...ctx.payload.strength, promotedIdentity: false } } : {};
  const cleared = id === memory.id ? {} : clearedSince(ctx, id);
  if (tags.length === memory.tags.length && feelings.length === memory.feelings.length && Object.keys(cleared).length === 0 && strength.strength === undefined) return ctx;
  return { ...ctx, payload: { ...ctx.payload, ...strength, memory: { ...memory, tags, feelings, ...cleared } } };
}

/** Under its own id each field's later change stands (`land.ts`). Under another, what is empty here is filled in, so what was emptied here is told apart. */
function clearedSince<K extends "save" | "card.save">({ store, tables, action, payload }: ApplyContext<K>, id: Ref): Partial<Pick<MemoryAsWritten, (typeof MAY_BE_EMPTY)[number]>> {
  const now = asWritten(store, id);
  if (now === null) return {};
  const stamps = stampsOf(store, tables, id);
  const states = [...(payload.earlier ?? []), payload.memory];
  const setAt = (f: (typeof MAY_BE_EMPTY)[number]): number => {
    for (let i = states.length - 1; i > 0; i -= 1) if (states[i - 1]?.[f] !== states[i]?.[f]) return (payload.earlier ?? [])[i - 1]?.archivedAt ?? action.at;
    return action.at;
  };
  return Object.fromEntries(MAY_BE_EMPTY.filter((f) => now[f] === null && payload.memory[f] !== null && (stamps[f]?.[0] ?? -1) > setAt(f)).map((f) => [f, null]));
}

/**
 * A memory that goes by other ids too, two computers having each had it: its
 * row here is found by any of them, and all of them mean it from then on, so
 * that what was done to it under another id reaches it, a delete first of all.
 * An id that is a memory of its own here stays one. One of them erased here
 * never gets this far (`kinds.ts`, `words`).
 */
export function byAnyName<K extends "save" | "card.save">(ctx: ApplyContext<K>, take: () => Outcome): Outcome {
  const { store, tables, here } = ctx;
  const { memory, names = [] } = ctx.payload;
  if (names.some((n) => store.holdState(here(n)) !== null)) return { is: "waiting", reason: "on-a-delete" };
  const known = store.row(here(memory.id)) !== undefined ? undefined : names.map(here).find((n) => store.row(n) !== undefined);
  if (known !== undefined) tables.join(memory.id, known, "told-same", store.now());
  const out = take();
  const id = here(memory.id);
  if ((out.is === "applied" || out.is === "already") && store.row(id) !== undefined) {
    if (out.is === "already") tables.toldOf(id, store.now());
    for (const n of names) if (here(n) !== id && store.row(here(n)) === undefined) tables.join(n, id, "told-same", store.now());
  }
  return out;
}

export function input<K extends ActionKind>(ctx: ApplyContext<K>, m: MemoryAsWritten): PutInput {
  const { store, tables, action } = ctx;
  const scope = m.project === null ? null : folderOf(tables, m.project);
  const { origin: _o, source: _s, ...bag } = metaHere(m.meta, ctx.here);
  return {
    // By the name it has here: one brought back after its erase has other names already.
    id: ctx.here(m.id),
    type: m.type,
    kind: m.kind,
    body: m.body,
    ...some("title", m.title),
    learnedOn: m.learnedOn,
    ...some("happenedOn", m.happenedOn),
    ...some("eventDate", m.eventDate),
    ...some("occurredOn", m.occurredOn),
    ...some("saidBy", m.saidBy),
    ...some("status", m.status),
    ...some("model", m.model),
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

/** This computer's folder for a project: when there are two, the one worked in last (`adapters/sync/folders.ts#noteFolder`) of those still there. */
export function folderOf(tables: SyncTables, address: ProjectAddress): string | null {
  const all = tables.db.all<{ folder: string }>("SELECT folder FROM sync_folders WHERE address = ? ORDER BY at DESC, folder", address).map((r) => r.folder);
  return (all.length > 1 ? all.find((f) => existsSync(f)) : undefined) ?? all[0] ?? null;
}

// ── what it gathered ────────────────────────────────────────────────────────

export function addMarks(store: Store, tables: SyncTables, id: Ref, m: Pick<MemoryAsWritten, "tags" | "feelings" | "traits" | "subjects">): void {
  addTags(store, id, m.tags);
  addFeelings(store, tables, id, m.feelings);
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
/** A card has arrived, a new one or one that is here already: link the memories that came before it and named it, by any of its ids. */
export function linksWaitingFor(store: Store, tables: SyncTables, card: Ref, names: readonly Ref[]): void {
  for (const name of new Set(names)) {
    const ids = linkList(tables, name);
    if (ids.length === 0) continue;
    const here = ids.map((id) => tables.here(id)).filter((id) => store.row(id) !== undefined);
    if (here.length > 0) store.linkSubjects(here.map((memoryId) => ({ memoryId, subjectId: card })), "named");
    tables.set(`${LINK}${name}`, null);
  }
}

/**
 * An erase emptied this reflection: what somebody who hadn't heard says of it comes in without words, as what was there
 * lost them (`store/owner-op-seam.ts#redactEntryMemory`). They may be the erased ones, and nobody here can ask.
 */
const isEmptied = (store: Store, id: Ref): boolean => store.row(id)?.body === REDACTED_REFLECTION;

/** Returns how many were new. A tag keeps how it was given. */
export function addTags(store: Store, id: Ref, tags: readonly TagAsWritten[]): number {
  let n = 0;
  if (isEmptied(store, id)) return n;
  for (const t of tags) n += store.tagMemory(id, [t.tag], t.via);
  return n;
}

/**
 * Each under the id it was given, so the same one twice is one. Returns how many were new. One copied from another
 * memory (`made-from.ts#copiedFrom`): that is kept, for the erase of that one, and where it is erased already the words
 * don't come in.
 */
export function addFeelings(store: Store, tables: SyncTables, id: Ref, feelings: readonly FeelingAsWritten[]): number {
  const have = new Set(store.feelingsFor(id).map((f) => f.id));
  const emptied = isEmptied(store, id);
  let left = feelings.filter((f) => !have.has(f.id)).map((f) => (emptied || (f.from ?? []).some((x) => store.isErased(tables.here(x))) ? { ...f, carriedBy: "", otherWord: f.otherWord === null ? null : f.core, from: [] } : f));
  for (const f of left) if ((f.from ?? []).length > 0) tables.set(`${COPIED}${f.id}`, [...new Set((f.from ?? []).map((x) => tables.here(x)))].join(" "));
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
  const emptied = isEmptied(store, id);
  const fresh = traits.filter((t) => !have.has(t.id)).map((t) => (emptied ? { ...t, carriedBy: "" } : t));
  if (fresh.length === 0) return 0;
  store.addTraits(
    id,
    fresh.map((t) => ({ axis: t.axis, toward: t.toward, strength: t.strength, carriedBy: t.carriedBy })),
    { provenance: fresh.map((t) => ({ id: t.id, source: t.source, model: t.model, createdAt: t.at })) },
  );
  return fresh.length;
}
