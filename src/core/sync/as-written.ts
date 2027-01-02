/**
 * A MEMORY AS ITS DOOR WROTE IT, read back off its row: what a `save` carries.
 * Both who records (a door, right after its write) and who reads a whole store
 * (the first merge) make it here, so the two cannot send different things.
 *
 * It holds what is on the row when it is read. What a door adds after the save
 * has gone (`remember`'s feelings, nudges and about mark come after its deposit
 * returns) is an action of its own: `mark.feelings`, `mark.traits`, `mark.about`.
 */
import { rowToSalience } from "../store/operational.js";
import { travelMeta } from "./travel.js";
import type { AboutMark, AboutSetter, MemoryStatus, SaidBy } from "../store/marks.js";
import type { FeelingRow } from "../store/feelings.js";
import type { BirthRoute, SubjectKind } from "../store/operational.js";
import type { Store } from "../store/index.js";
import type { MemorySource } from "../types.js";
import type { TraitRead } from "../store/traits.js";
import type { FeelingAsWritten, MemoryAsWritten, Ref, StrengthCarried, TraitAsWritten } from "./types.js";

/**
 * EVERY COLUMN OF `memories` THAT DOES NOT TRAVEL IN A SAVE, and why. A test
 * holds this and `SENT_COLUMNS` to the table, so a column added later has to be
 * put in one of them.
 */
export const COLUMNS_THAT_STAY: Readonly<Record<string, string>> = {
  band: "physics, worked out here", band_day: "a lived day", birth_day: "a lived day", last_used_day: "a lived day", last_challenged_day: "a lived day",
  first_return_day: "a lived day", last_return_day: "a lived day", last_dream_day: "a lived day", next_change_day: "a lived day", dream_shown_day: "a lived day",
  returns: "physics, worked out from use marks", return_days: "physics, worked out from use marks", pressure: "physics, worked out here",
  archived: "an action of its own", archived_reason: "an action of its own", superseded_by: "an action of its own",
  revision: "each store counts its own", content_hash: "made from the body", birth_salience: "made from the salience at birth",
  origin_scope: "a folder's path; `project` goes in its place",
  created_at: "the envelope's `at`", updated_at: "the envelope's `at`, or a revise's",
  // The first merge alone sends these, as `StrengthCarried`.
  uses: "a use mark", reinforced_days: "a use mark", consolidated: "physics, worked out here", promoted_identity: "physics, worked out here",
  protected: "physics, worked out here", legacy: "physics, worked out here", fade: "a settle's",
};

export const SENT_COLUMNS: readonly string[] = [
  "id", "type", "kind", "title", "body", "learned_on", "happened_on", "event_date", "occurred_on", "said_by", "status", "model", "source", "about", "about_by",
  "novelty", "relevance", "emotional", "predictive", "claimed", "subject_kind", "birth_route", "confidence", "origin_session", "origin_ref", "meta",
];

/** Null for an id with no readable row: never here, deleted, or waiting to be. */
export function asWritten(store: Store, id: Ref): MemoryAsWritten | null {
  const row = store.row(id);
  if (row === undefined || row.body === "" || store.holdState(id) !== null) return null;
  const doc = withoutKeptNames(store, id, store.readProse(id));
  const spanHash = (doc.meta["origin"] as { spanHash?: unknown } | undefined)?.spanHash;
  return {
    id: row.id,
    type: row.type,
    kind: row.kind,
    title: row.title,
    body: doc.body,
    learnedOn: row.learned_on,
    happenedOn: row.happened_on,
    eventDate: row.event_date,
    occurredOn: row.occurred_on ?? null,
    saidBy: (row.said_by ?? null) as SaidBy | null,
    status: (row.status ?? null) as MemoryStatus | null,
    model: row.model,
    source: row.source as MemorySource | null,
    about: row.about as AboutMark | null,
    aboutBy: row.about_by as AboutSetter | null,
    salience: rowToSalience(row),
    subjectKind: (row.subject_kind ?? null) as SubjectKind | null,
    birthRoute: (row.birth_route ?? null) as BirthRoute | null,
    confidence: row.confidence ?? null,
    origin: { session: row.origin_session, ref: row.origin_ref, spanHash: typeof spanHash === "string" ? spanHash : null },
    project: row.origin_scope === null ? null : (store.syncRead((t) => t.addressOf(row.origin_scope as string)) ?? null),
    meta: travelMeta(doc.meta),
    tags: store.tagsOf(id).map((t) => ({ tag: t.tag, via: t.via })),
    feelings: store.feelingsFor(id).map(feelingAsWritten),
    traits: store.traitsFor(id).map(traitAsWritten),
    subjects: store.subjectLinksOf(id).filter((l) => l.via === "named").map((l) => l.subjectId),
  };
}

/**
 * A CARD'S OTHER NAMES, without one that only a memory staying on this computer
 * says (a folder that keeps them): the card travels for what travels, and says
 * nothing else. The card here keeps them all. Its earlier wordings go through here too (`merge/rows.ts`).
 */
export function withoutKeptNames<T extends { readonly body: string; readonly meta: Readonly<Record<string, unknown>> }>(store: Store, id: Ref, doc: T): T {
  const all = doc.meta["role"] === "entity" && Array.isArray(doc.meta["aliases"]) ? (doc.meta["aliases"] as unknown[]) : [];
  if (all.length === 0) return doc;
  const kept: string[] = [];
  const going: string[] = [];
  for (const by of store.memoriesNaming(id, { archived: true })) {
    const m = store.row(by);
    if (m === undefined) continue;
    (store.syncRead((t) => t.staysHere(by)) === true ? kept : going).push(`${m.title ?? ""}\n${m.body}`.toLowerCase());
  }
  const says = (texts: readonly string[], name: string): boolean => texts.some((t) => t.includes(name));
  const aliases = all.filter((a) => typeof a !== "string" || !says(kept, a.toLowerCase()) || says(going, a.toLowerCase()));
  if (aliases.length === all.length) return doc;
  // The line a card is born with (`schemas/`, `stubBody`).
  const body = doc.body.replace(`\n\nAlso called: ${all.join(", ")}`, () => (aliases.length === 0 ? "" : `\n\nAlso called: ${aliases.join(", ")}`));
  return { ...doc, body, meta: { ...doc.meta, aliases } };
}

export function feelingAsWritten(f: FeelingRow): FeelingAsWritten {
  return {
    id: f.id, whose: f.whose, core: f.core, emotion: f.emotion, otherWord: f.other_word, strength: f.strength, valence: f.valence, beneath: f.beneath_id,
    carriedBy: f.carried_by, source: f.source, model: f.model, at: f.created_at, recordedLater: f.recorded_later,
  };
}

export function traitAsWritten(t: TraitRead): TraitAsWritten {
  return { id: t.id, axis: t.axis, toward: t.toward, strength: t.strength, carriedBy: t.carried_by, source: t.source, model: t.model, at: t.created_at };
}

/** What a memory has gathered here, as the first merge sends it. Lived days go as dates; a return whose date nothing says is left out. */
export function strengthAsWritten(store: Store, id: Ref): StrengthCarried | null {
  const row = store.row(id);
  if (row === undefined) return null;
  return {
    uses: row.uses, reinforcedDays: row.reinforced_days, consolidated: row.consolidated === 1, promotedIdentity: row.promoted_identity === 1,
    protected: row.protected === 1, legacy: row.legacy === 1, fade: row.fade, lastUsedOn: store.dateOfLivedDay(row.last_used_day),
    returned: store.returnsOf(id).flatMap((r) => {
      const on = store.dateOfLivedDay(r.day);
      // A dream's replay is undone by its dream's id, which means nothing elsewhere.
      return on === null || r.source === "dream" ? [] : [{ on, source: r.source, weight: r.weight, session: r.session }];
    }),
  };
}
