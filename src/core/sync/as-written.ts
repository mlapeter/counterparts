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
import { copiedFrom, isOnlyHere, withoutOnlyHere } from "./made-from.js";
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
    meta: travelMeta(withoutOnlyHere(store, doc.meta)),
    tags: store.tagsOf(id).map((t) => ({ tag: t.tag, via: t.via })),
    feelings: store.feelingsFor(id).map((f) => feelingAsWritten(store, f)),
    traits: store.traitsFor(id).map(traitAsWritten),
    subjects: store.subjectLinksOf(id).filter((l) => l.via === "named").map((l) => l.subjectId),
  };
}

/** What the memories naming a card say, in two parts: those that stay on this computer, and those that travel. */
export interface SaidOfCard {
  readonly kept: readonly string[];
  readonly going: readonly string[];
}
export function saidOfCard(store: Store, id: Ref): SaidOfCard {
  const kept: string[] = [];
  const going: string[] = [];
  for (const by of store.memoriesNaming(id, { archived: true })) {
    const m = store.row(by);
    if (m === undefined) continue;
    (store.heldBack(by) !== null ? kept : going).push(`${m.title ?? ""}\n${m.body}`.toLowerCase());
  }
  return { kept, going };
}

/** Is this name in the text as a word, and not inside another ("Zan" in "zantedeschia")? Where a script puts no space between words, anywhere in it. */
function saysName(text: string, name: string): boolean {
  const n = name.toLowerCase();
  if (/\p{Lo}/u.test(n)) return text.includes(n);
  return new RegExp(`(?<![\\p{L}\\p{N}])${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "u").test(text);
}

const ALSO = /(\n\n|\n|^)Also called: ([^\n]*)/g;
const strings = (x: unknown): string[] => (Array.isArray(x) ? x.filter((a): a is string => typeof a === "string") : []);

/**
 * A CARD WITHOUT THE NAMES that only a memory staying on this computer says (a folder that keeps them): the card travels
 * for what travels, and says nothing else. The card here keeps them all. In doubt a name stays.
 *
 * `body` null: its text says one somewhere other than in its "Also called" line, and no sentence of somebody's is
 * rewritten or cut here. The text stays on this computer, and its plain name still goes.
 */
export function cardToSend(store: Store, id: Ref, doc: { readonly body: string; readonly meta: Readonly<Record<string, unknown>> }, said: SaidOfCard = saidOfCard(store, id)): { readonly aliases: string[]; readonly body: string | null } {
  const listed = strings(doc.meta["aliases"]);
  const as = { aliases: listed, body: doc.body };
  if (said.kept.length === 0) return as;
  const standing = store.readProse(id).meta;
  const own = new Set([doc.meta["name"], standing["name"]].flatMap((n) => (typeof n === "string" ? [n.toLowerCase()] : [])));
  // "Ott" isn't said by "Ottoline", the card's own name.
  const unnamed = (text: string): string => [...own].reduce((t, n) => (n === "" ? t : t.replaceAll(n, " ")), text.toLowerCase());
  const kept = said.kept.map(unnamed);
  // The line may be older than the list.
  const lines = [...doc.body.matchAll(ALSO)].flatMap((m) => (m[2] as string).split(", "));
  const out = new Set([...listed, ...strings(standing["aliases"]), ...lines].filter((n) => n !== "" && !own.has(n.toLowerCase()) && kept.some((t) => t.includes(n.toLowerCase())) && !said.going.some((t) => saysName(t, n))));
  if (out.size === 0) return as;
  const body = doc.body.replace(ALSO, (_, lead: string, names: string) => {
    // The line a card is born with (`schemas/`, `stubBody`). A name may have a comma in it.
    const left = (names === listed.join(", ") ? listed : names.split(", ")).filter((n) => !out.has(n));
    return left.length === 0 ? "" : `${lead}Also called: ${left.join(", ")}`;
  });
  const text = unnamed(body);
  return { aliases: listed.filter((n) => !out.has(n)), body: [...out].some((n) => saysName(text, n)) ? null : body };
}

/** The same for a whole card or an earlier wording of one: where its text stays, its name is its text. */
export function withoutKeptNames<T extends { readonly title?: string | null; readonly body: string; readonly meta: Readonly<Record<string, unknown>> }>(store: Store, id: Ref, doc: T, said?: SaidOfCard): T {
  if (doc.meta["role"] !== "entity") return doc;
  const { aliases, body } = cardToSend(store, id, doc, said);
  if (body === doc.body && aliases.length === strings(doc.meta["aliases"]).length) return doc;
  const name = typeof doc.meta["name"] === "string" && doc.meta["name"] !== "" ? doc.meta["name"] : (doc.title ?? "");
  return { ...doc, body: body ?? `# ${name}\n`, meta: { ...doc.meta, aliases } };
}

export function feelingAsWritten(store: Store, f: FeelingRow): FeelingAsWritten {
  const from = copiedFrom(store, f);
  // Theirs are erased everywhere but here, and don't come back to the others with this one.
  if (from.some((x) => isOnlyHere(store, x))) return feelingAsWritten(store, { ...f, carried_by: "", other_word: f.other_word === null ? null : f.core });
  return {
    id: f.id, whose: f.whose, core: f.core, emotion: f.emotion, otherWord: f.other_word, strength: f.strength, valence: f.valence, beneath: f.beneath_id,
    carriedBy: f.carried_by, source: f.source, model: f.model, at: f.created_at, recordedLater: f.recorded_later,
    ...(from.length === 0 ? {} : { from }),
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
