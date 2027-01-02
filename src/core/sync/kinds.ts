/**
 * EVERY KIND THAT TRAVELS, in one table: what its payload holds (checked when
 * an entry arrives, since a type guards nothing that came over a wire), what it
 * needs here first, and whose words it carries.
 *
 * A kind in `Payloads` and not here, or a payload field with no check, does not
 * compile. A field an entry has and this table doesn't is kept and ignored: a
 * newer build may add one without raising `ENTRY_FORMAT`.
 */
import type { ActionKind, AnyAction, Instant, Payloads, Ref } from "./types.js";

// ── the checks ──────────────────────────────────────────────────────────────

type Check = (v: unknown) => boolean;

const text: Check = (v) => typeof v === "string";
const num: Check = (v) => typeof v === "number" && Number.isFinite(v);
const count: Check = (v) => num(v) && Number.isInteger(v) && (v as number) >= 0;
const flag: Check = (v) => typeof v === "boolean";
const plain = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const bag: Check = plain;
/** An engine id: a path is built from some of them, so one plain segment only. */
export const isRef = (v: unknown): v is Ref => typeof v === "string" && /^[a-z]{3}_[A-Za-z0-9_-]{1,64}$/.test(v);
const ref: Check = isRef;
const memoryRef: Check = (v) => isRef(v) && /^(?:mem|epi|sch)_/.test(v);
const day: Check = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const nul = (c: Check): Check => (v) => v === null || c(v);
const opt = (c: Check): Check => (v) => v === undefined || c(v);
const list = (c: Check): Check => (v) => Array.isArray(v) && v.every(c);
const one = (...of: readonly string[]): Check => (v) => typeof v === "string" && of.includes(v);
const shape = (fields: Readonly<Record<string, Check>>): Check => (v) => plain(v) && Object.entries(fields).every(([k, c]) => c(v[k]));

const feeling = shape({ id: ref, whose: text, core: text, emotion: text, otherWord: nul(text), strength: num, valence: nul(num), beneath: nul(ref), carriedBy: text, source: nul(text), model: nul(text), at: num, recordedLater: nul(day), from: opt(list(ref)) });
const trait = shape({ id: ref, axis: text, toward: text, strength: num, carriedBy: text, source: nul(text), model: nul(text), at: num });
const tag = shape({ tag: text, via: text });
const version = shape({ reason: text, title: nul(text), body: text, meta: bag, learnedOn: text, happenedOn: nul(text), eventDate: nul(text), occurredOn: nul(text), saidBy: nul(text), status: nul(text), model: nul(text), writtenAt: nul(num), archivedAt: num });
const strength = shape({ uses: num, reinforcedDays: count, consolidated: flag, promotedIdentity: flag, protected: flag, legacy: flag, fade: num, lastUsedOn: nul(day), returned: opt(list(shape({ on: day, source: text, weight: num, session: nul(text) }))) });
const salience = shape({ novelty: nul(num), relevance: num, emotional: num, predictive: num, claimed: opt(nul(num)) });
const archived = shape({ reason: text, at: num });
const changed = shape({ born: num, fields: list(shape({ field: text, at: num, computer: nul(ref), said: opt(num) })) });
const marks = shape({ heads: list(shape({ name: text, at: num, about: text, by: text })), gone: list(text) });
/** Which settle or replacement (`named.ts`). */
const name = shape({ at: num, computer: nul(ref) });
const first = shape({ at: num, computer: nul(ref), came: opt(num) });
const origin = shape({ session: nul(text), ref: nul(text), spanHash: nul(text) });
/** The store's own vocabularies (kinds, statuses, sources) are checked by the store's own doors, which say what was wrong. */
const memory = shape({
  id: memoryRef, type: one("memory", "episode", "schema"), kind: text, title: nul(text), body: text, learnedOn: text, happenedOn: nul(text),
  eventDate: nul(text), occurredOn: nul(text), saidBy: nul(text), status: nul(text), model: nul(text), source: nul(text), about: nul(text),
  aboutBy: nul(text), salience, subjectKind: nul(text), birthRoute: nul(text), confidence: nul(num), origin, project: nul(text), meta: bag,
  tags: list(tag), feelings: list(feeling), traits: list(trait), subjects: list(memoryRef),
});

// ── the table ───────────────────────────────────────────────────────────────

interface KindSpec<P> {
  /** One check per field of the payload. */
  readonly fields: { readonly [F in keyof P]-?: Check };
  /** Ids that must be here first. The deletes name none: one for a memory not here yet must still bar it. */
  readonly needs: (p: P) => readonly (Ref | null)[];
  /** Whose words it carries. */
  readonly words: (p: P) => readonly (Ref | null)[];
}

const none = (): readonly Ref[] => [];

export const KINDS: { readonly [K in ActionKind]: KindSpec<Payloads[K]> } = {
  save: { fields: { memory, names: opt(list(memoryRef)), earlier: opt(list(version)), strength: opt(strength), archived: opt(archived), changed: opt(changed), marks: opt(marks) }, needs: none, words: (p) => [p.memory.id, ...(p.names ?? [])] },
  "journal.append": { fields: { id: memoryRef, added: text, before: text, meta: bag, model: nul(text) }, needs: (p) => [p.id], words: (p) => [p.id] },
  same: { fields: { later: memoryRef, earlier: memoryRef, via: one("relay", "night") }, needs: (p) => [p.later, p.earlier], words: none },

  revise: {
    fields: { id: memoryRef, saw: text, after: opt(num), title: opt(nul(text)), body: opt(text), meta: opt(bag), learnedOn: opt(text), happenedOn: opt(text), eventDate: opt(nul(text)), occurredOn: opt(nul(text)), saidBy: opt(nul(text)), status: opt(nul(text)), model: nul(text), reason: text },
    needs: (p) => [p.id],
    words: (p) => [p.id],
  },
  // `saw` is the fingerprint of the old one's words: gone with them.
  supersede: { fields: { old: memoryRef, by: memoryRef, saw: text, reason: text, first: opt(first) }, needs: (p) => [p.old, p.by], words: (p) => [p.old] },
  "supersede.undo": { fields: { old: memoryRef, by: nul(memoryRef), reason: text, of: opt(name) }, needs: (p) => [p.old], words: none },
  archive: { fields: { id: memoryRef, reason: text, first: opt(first) }, needs: (p) => [p.id], words: none },

  flag: { fields: { pair: ref, a: memoryRef, b: memoryRef, source: text }, needs: (p) => [p.a, p.b], words: none },
  settle: {
    fields: { pair: ref, a: memoryRef, b: memoryRef, how: text, holds: nul(memoryRef), over: nul(memoryRef), actor: text, why: nul(text), archived: flag, first: opt(first) },
    needs: (p) => [p.a, p.b],
    // Its reason is all it has of anybody's words.
    words: (p) => (p.why === null ? [] : [p.a, p.b]),
  },
  "settle.undo": { fields: { pair: ref, a: memoryRef, b: memoryRef, actor: text, why: nul(text), withdrawn: opt(flag), of: opt(name) }, needs: (p) => [p.a, p.b], words: (p) => (p.why === null ? [] : [p.a, p.b]) },

  hold: { fields: { id: memoryRef, heldAt: num, with: nul(memoryRef), unnamed: flag }, needs: none, words: none },
  release: { fields: { id: memoryRef, heldAt: num }, needs: none, words: none },
  erase: { fields: { id: memoryRef, heldAt: nul(num) }, needs: none, words: none },
  "delete.found": { fields: { id: memoryRef, also: list(shape({ id: ref, how: one("copy", "gist", "version", "card", "journal") })) }, needs: none, words: none },

  "handoff.write": {
    fields: { memory, project: text, session: nul(text), rewrite: nul(shape({ saw: text, earlier: nul(memory) })) },
    // None: a later computer may find the one it was written over gone from the log, and this is the handoff now.
    needs: none,
    words: (p) => [p.memory.id, p.rewrite?.earlier?.id ?? null],
  },
  "handoff.retire": { fields: { id: memoryRef, project: text, reason: text }, needs: none, words: none },

  "remind.move": { fields: { id: memoryRef, from: nul(text), to: nul(text), successor: nul(memoryRef), meta: bag }, needs: (p) => [p.id, p.successor], words: (p) => [p.id, p.successor] },
  "remind.done": { fields: { id: memoryRef, meta: bag }, needs: (p) => [p.id], words: (p) => [p.id] },
  "remind.told": { fields: { id: memoryRef, window: text, on: day, state: one("fired", "suppressed", "expired"), beat: opt(text) }, needs: (p) => [p.id], words: none },

  // The page's words are its own. A writer that knows it quotes a memory names it in the draft's `words`.
  "page.write": { fields: { title: nul(text), body: text, saw: nul(text), by: text, reason: text, cleared: flag, meta: bag, model: nul(text) }, needs: none, words: none },

  "card.save": { fields: { memory, names: opt(list(memoryRef)), name: text, aliases: list(text), earlier: opt(list(version)), strength: opt(strength), archived: opt(archived), changed: opt(changed) }, needs: none, words: (p) => [p.memory.id, ...(p.names ?? [])] },
  "card.revise": { fields: { id: memoryRef, saw: text, after: opt(num), title: opt(nul(text)), body: opt(text), aliases: opt(list(text)), subjectKind: opt(nul(text)), model: nul(text), reason: text }, needs: (p) => [p.id], words: (p) => [p.id] },
  support: { fields: { belief: memoryRef, memory: memoryRef, stance: one("support", "contrary"), route: text, filed: flag }, needs: (p) => [p.belief, p.memory], words: none },

  "mark.about": { fields: { id: memoryRef, about: text, by: text, why: nul(text), marks: opt(marks) }, needs: (p) => [p.id], words: (p) => [p.id] },
  "mark.tags": { fields: { id: memoryRef, added: list(tag), removed: list(text) }, needs: (p) => [p.id], words: (p) => [p.id] },
  "mark.feelings": { fields: { id: memoryRef, feelings: list(feeling) }, needs: (p) => [p.id], words: (p) => [p.id] },
  "mark.traits": { fields: { id: memoryRef, traits: list(trait) }, needs: (p) => [p.id], words: (p) => [p.id] },
  "mark.core": { fields: { id: memoryRef, action: one("promoted", "demoted", "reaffirmed"), reason: nul(text), actor: text }, needs: (p) => [p.id], words: (p) => [p.id] },
  "tag.merge": { fields: { alias: text, tag: text, via: text, undone: flag }, needs: none, words: none },

  use: { fields: { id: memoryRef, on: day, tier: one("referenced", "engaged", "surfaced", "footnoted", "shown", "ontopic", "useful"), session: nul(text), cued: flag, onDisplay: opt(flag) }, needs: (p) => [p.id], words: none },

  "project.join": { fields: { address: text, project: memoryRef, via: text, joined: flag }, needs: (p) => [p.project], words: none },

  // A journal may tell of anything the night was shown, as the erase already assumes here (`redactDreamJournals`).
  night: { fields: { id: ref, date: day, startedAt: num, finishedAt: nul(num), title: nul(text), journal: nul(text), shown: list(ref), model: nul(text), steps: count }, needs: none, words: (p) => p.shown },
  reflection: {
    fields: { id: ref, dream: nul(ref), date: nul(day), startedAt: num, finishedAt: nul(num), questions: list(text), shown: list(ref), entry: nul(text), entryId: nul(memoryRef), cites: list(ref), share: nul(text), shareCites: list(ref), shareState: one("none", "offered", "carried", "told"), model: nul(text) },
    needs: (p) => [p.dream, p.entryId],
    words: (p) => [...p.shown, ...p.cites, ...p.shareCites, p.entryId],
  },
  // Needs nothing: the night's own entry may have been emptied by the time this is read (`handlers/night-undone.ts` remembers it).
  "night.undone": { fields: { id: ref, date: day }, needs: none, words: none },

  setting: { fields: { key: text, value: nul(text) }, needs: none, words: none },
};

export const ACTION_KINDS = Object.keys(KINDS) as readonly ActionKind[];
export const isActionKind = (k: string): k is ActionKind => Object.hasOwn(KINDS, k);

const ids = (of: readonly (Ref | null)[]): Ref[] => [...new Set(of.filter((x): x is Ref => x !== null))];

/** What an action of this kind needs here first, from its payload. */
export function needsOf<K extends ActionKind>(kind: K, payload: Payloads[K]): Ref[] {
  return ids(KINDS[kind].needs(payload));
}
/** Whose words its payload carries. */
export function wordsOf<K extends ActionKind>(kind: K, payload: Payloads[K]): Ref[] {
  return ids(KINDS[kind].words(payload));
}

/** Every id an entry names, in its payload too: a night, a reflection or a disputed pair is in neither list. */
export function idsIn(a: AnyAction): Set<Ref> {
  const ids = new Set<Ref>([...a.needs, ...a.words]);
  const walk = (v: unknown): void => {
    if (typeof v === "string") {
      if (v.length <= 128 && /^[a-z]{2,4}_\S+$/.test(v)) ids.add(v);
    } else if (typeof v === "object" && v !== null) for (const x of Object.values(v)) walk(x);
  };
  walk(a.payload);
  return ids;
}

// ── reading what arrived ────────────────────────────────────────────────────

export type EnvelopeRead = { readonly ok: true; readonly action: AnyAction } | { readonly ok: false; readonly why: string };

export const ACTION_ID = /^(?:act|ngt|mrg)_[A-Za-z0-9_.:-]{1,160}$/;
/** More ids than any one action names; past it the entry is not one of ours. */
const MAX_REFS = 2_000;

/** Is this an envelope, whatever its kind? `why` names the field and never its value. */
export function readEnvelope(raw: unknown): EnvelopeRead {
  const no = (why: string): EnvelopeRead => ({ ok: false, why });
  if (!plain(raw)) return no("not-an-object");
  if (typeof raw["id"] !== "string" || !ACTION_ID.test(raw["id"])) return no("id");
  if (typeof raw["computer"] !== "string" || !/^cmp_[A-Za-z0-9_-]{1,64}$/.test(raw["computer"])) return no("computer");
  if (!num(raw["at"])) return no("at");
  if (!count(raw["format"])) return no("format");
  if (typeof raw["kind"] !== "string" || !/^[a-z][a-z.]{0,40}$/.test(raw["kind"])) return no("kind");
  for (const f of ["needs", "words"] as const) {
    const v = raw[f];
    if (!Array.isArray(v) || v.length > MAX_REFS || !v.every(isRef)) return no(f);
  }
  if (raw["night"] !== undefined && typeof raw["night"] !== "string") return no("night");
  if (raw["payload"] === undefined) return no("payload");
  return { ok: true, action: raw as unknown as AnyAction };
}

/** The first field of a known kind's payload that doesn't read, or null when all do. Never its value. */
export function payloadFault(kind: ActionKind, payload: unknown): string | null {
  if (!plain(payload)) return "payload";
  for (const [field, check] of Object.entries(KINDS[kind].fields) as [string, Check][]) if (!check(payload[field])) return field;
  return null;
}

/** The delete a `hold`, `release` or `erase` is about: the only payloads a log reads. Null for any other, and for one that names no memory. */
export function deleteIn(a: AnyAction): { readonly kind: "hold" | "release" | "erase"; readonly id: Ref; readonly heldAt: Instant | null } | null {
  if (a.kind !== "hold" && a.kind !== "release" && a.kind !== "erase") return null;
  const p = a.payload as { id?: unknown; heldAt?: unknown } | null;
  return isRef(p?.id) ? { kind: a.kind, id: p.id, heldAt: typeof p.heldAt === "number" ? p.heldAt : null } : null;
}
