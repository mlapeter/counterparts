/**
 * A MEMORY FROM ANOTHER COMPUTER MEETS WHAT IS HERE. Asked by `save` and
 * `card.save` before they make a new row. Null: nothing here is it.
 *
 *   the same id       both stores had it before they parted (or a log was filled
 *                     again). Each field's later change stands, and every earlier
 *                     wording of either side is kept as a version.
 *   the same words    saved on both, under two ids: one memory, and the other id
 *                     is another name for it (`sync_same`).
 *   words on a delete what a delete here covers doesn't return under another id.
 *
 * ONLY WHAT IS PLAINLY THE SAME IS JOINED: the whole body, letter for letter,
 * and no date, speaker or status that disagrees. One thing told in other words
 * stays two memories, for a night to join. Two that ONE computer kept apart
 * stay apart here.
 *
 * ITS WORDS ON ONE SIDE MAY HAVE BEEN CORRECTED SINCE: they are still the same
 * memory if both were written before that correction, and the correction stands.
 *
 * OR GIVEN WAY TO ANOTHER MEMORY HERE: still the same one, unless it was said
 * where that was known (`said-again.ts`).
 *
 * NOTHING IS LOST WHEN TWO BECOME ONE: a second title, a card's other words and
 * every earlier version are kept in its history; tags, feelings and traits are
 * added; its strength is the higher of the two (`Store#adoptHistory`).
 */
import { saidElsewhere } from "../../removal-hold.js";
import { IDENTITY_CORE_ROLE, findIdentityCore } from "../../self/identity.js";
import { TOLD_SOURCE } from "../../told.js";
import { isCardFact } from "../../store/card-fact.js";
import { runningBuild } from "../../store/operational.js";
import { hashText } from "../../store/prose.js";
import { REDACTED_REFLECTION } from "../../store/reflection-words.js";
import { FROM_COMPUTER_META } from "../defaults.js";
import { PROJECT_META, addMarks, bear, metaHere } from "../handlers/birth.js";
import { aboutOfRow, landAbout } from "../handlers/about.js";
import { landFields, later, setStamps, stampsOf, stampsThere } from "../handlers/land.js";
import { mergeActionId } from "../record.js";
import { NOT_HERE, isReworded, nameOf, ownStarter, reworded } from "../starters.js";
import { envelope } from "./queue.js";
import { carryNotes } from "../named.js";
import { gaveWay } from "../said-again.js";
import { bagOf, isLaterPart, textsOf } from "./rows.js";
import type { ApplyContext, Outcome } from "../apply.js";
import type { FieldPatch, Stamp } from "../handlers/land.js";
import type { MemoryRow } from "../../store/operational.js";
import type { Store } from "../../store/index.js";
import type { ActionId, ChangedThere, Instant, MemoryAsWritten, Ref, StrengthCarried, VersionAsWritten } from "../types.js";

/** A belief's successor says its challenger's words by design (`sleep/dedup.ts#revisionSuccessorOf`). */
const ACCOMMODATION_SOURCE = "accommodation";

type Ctx = ApplyContext<"save"> | ApplyContext<"card.save">;
interface Carried {
  readonly earlier: readonly VersionAsWritten[];
  readonly strength: StrengthCarried | undefined;
  readonly changed: ChangedThere | undefined;
}

// The line an erase leaves of a reflection is no wording: words that came after it there are the ones that were taken out here.
const carriedBy = (p: Ctx["payload"]): Carried => ({ earlier: (p.earlier ?? []).filter((v) => v.body.trim() !== "" && v.body !== REDACTED_REFLECTION), strength: p.strength, changed: p.changed });

/** What an entry brought for a memory on a delete, kept under an id of its own. */
export const heldPart = (id: ActionId): ActionId => `held_${id}`;
const ON_A_DELETE = "on-a-delete";
/** On its 24 hours here: what comes of it waits. An undo lets it land, in the log's order; an erase takes it along. */
const onHold = (ctx: Ctx, id: Ref): Outcome | null => (ctx.store.holdState(id) === null ? null : { is: "waiting", reason: ON_A_DELETE, on: [id] });

// ── a memory ────────────────────────────────────────────────────────────────

export function meet(ctx: ApplyContext<"save">): Outcome | null {
  const { store, tables, action, payload } = ctx;
  const m = payload.memory;
  const carried = carriedBy(payload);
  const id = ctx.here(m.id);
  if (store.row(id) !== undefined) return onHold(ctx, id) ?? sameOne(ctx, id, m, carried);
  if (m.type !== "memory" || isCardFactBag(m) || m.meta["updates"] !== undefined || m.source === ACCOMMODATION_SOURCE) return null;

  const words = wordIndex(store);
  const twin = words.saying(hashText(m.body)).find((x) => isTwin(ctx, x, m, carried));
  if (twin !== undefined) {
    tables.join(m.id, twin, "same-words", store.now());
    carryNotes(tables, m.id, twin);
    return sameOne(ctx, twin, m, carried);
  }
  const held = heldSaying(store, m.body, action.at);
  if (held !== null) {
    // Another name for the one on its 24 hours: an undo brings that one back, and an erase takes this name with it.
    tables.join(m.id, held.id, "same-words-deleted", store.now());
    // Where it was written it still stands, so its hold goes there.
    const own = tables.computer();
    if (own !== null) {
      const draft = { kind: "hold", payload: { id: m.id, heldAt: held.at, with: held.id, unnamed: held.unnamed } } as const;
      tables.enqueue(envelope({ ...draft, id: mergeActionId(own, `twin_${m.id}_${String(held.at)}`) }, own, store.now()), store.now());
    }
    // What it says beside those words (a tag, a feeling, an earlier wording) waits for an undo, as a row of its own: this one is done.
    tables.keep({
      id: heldPart(action.id), action: { ...action, needs: [held.id, ...action.needs] }, state: "waiting", reason: ON_A_DELETE, retry: false,
      seq: ctx.seq, receivedAt: ctx.receivedAt, at: store.now(), build: runningBuild(),
    });
    return { is: "already" };
  }
  // Corrected since from words that a delete here covers: the correction is its own memory, and comes without them.
  const clean = carried.earlier.filter((v) => heldSaying(store, v.body, action.at) === null);
  return clean.length === carried.earlier.length ? null : bear(ctx, m, { earlier: clean, strength: carried.strength, changed: carried.changed });
}

/** A starter arrives. Null: it is a memory like any other here (`meet`). */
export function meetStarter(ctx: ApplyContext<"save">): Outcome | null {
  const { store, tables, action, payload } = ctx;
  const m = payload.memory;
  if (m.source !== TOLD_SOURCE) return null;
  const earlier = payload.earlier ?? [];
  const name = nameOf([m.title, ...earlier.map((v) => v.title)]);
  const asPlanted = !reworded(m, earlier);
  const known = store.row(ctx.here(m.id));
  const called = (payload.names ?? []).map(ctx.here).find((n) => store.row(n) !== undefined);
  const own = known?.id ?? called ?? (name === null ? undefined : ownStarter(store, tables, name));
  const row = own === undefined ? undefined : store.row(own);
  const hold = own === undefined ? null : store.holdState(own);
  // Its erase was heard of already, and the sweep that does it comes after this.
  const gone = own !== undefined && (row === undefined || store.isErased(own) || saidElsewhere(store, hold) !== null);
  const held = hold !== null && !gone;
  const mine = !gone && own !== undefined && !held && isReworded(store, own);
  // None of that name here, or one in our person's own words, which theirs says nothing of. Or the other way round: ours was
  // erased, which says nothing of words a person gave theirs, unheard. Those stay there, so they come here, as a memory of their own.
  if (own === undefined || (known === undefined && called === undefined && (asPlanted ? mine : gone))) {
    tables.set(`${NOT_HERE}${m.id}`, asPlanted ? "1" : null);
    return asPlanted ? { is: "already" } : null;
  }
  tables.set(`${NOT_HERE}${m.id}`, null);
  if (known === undefined) tables.join(m.id, own, "same-starter", store.now());
  // Gone here, or on its 24 hours: so is the other.
  if (gone || row === undefined) return { is: "already" };
  if (held) return payload.strength === undefined ? { is: "already" } : null;
  // What was put on it comes, and our build's words stay.
  if (asPlanted) return sameOne(ctx, own, { ...m, title: row.title, body: row.body }, { earlier: [], strength: payload.strength, changed: undefined });
  if (known !== undefined) return null;
  // Nobody changed ours, so theirs takes its place, however late an update wrote ours anew.
  if (!mine) {
    setStamps(store, tables, own, { ...stampsOf(store, tables, own), title: [0, ""], body: [0, ""] });
    landFields(ctx, own, { title: m.title, body: m.body }, { stamp: [action.at, action.computer], saw: row.content_hash, model: m.model, reason: "changed-elsewhere" });
  }
  return null;
}

/** Is the memory `x` here, by its words then or now, the one arriving? */
function isTwin(ctx: ApplyContext<"save">, x: Ref, m: MemoryAsWritten, { earlier }: Carried): boolean {
  const { store, action } = ctx;
  // What an erase leaves of a reflection is one line, the same for all of them (`sleep/dedup.ts` too).
  if (m.body === REDACTED_REFLECTION) return false;
  const row = store.row(x);
  if (row === undefined || row.type !== "memory" || row.body === "" || store.holdState(x) !== null || isCardFact(row)) return false;
  // Faded, or put away by a person: what comes is told anew. Gone to another one: it is that memory still, and what took its
  // place stands, unless whoever said it again had seen that (`said-again.ts`).
  if (row.archived === 1 && (!gaveWay(store, ctx.tables, x) || (ctx.payload.again ?? []).some((y) => ctx.here(y) === x))) return false;
  const bag = bagOf(row.meta);
  if (bag["updates"] !== undefined || row.source === ACCOMMODATION_SOURCE) return false;
  // Two memories one computer kept apart are two here.
  if ((bag[FROM_COMPUTER_META] ?? null) === (m.meta[FROM_COMPUTER_META] ?? action.computer)) return false;
  const agree = (a: unknown, b: unknown): boolean => a === null || a === undefined || b === null || b === undefined || a === b;
  if (!agree(row.event_date, m.eventDate) || !agree(row.occurred_on, m.occurredOn) || !agree(row.happened_on, m.happenedOn) || !agree(row.said_by, m.saidBy) || !agree(row.status, m.status)) return false;
  if (row.body === m.body) return true;
  const was = (body: string, until: Instant, of: string, born: Instant | null): boolean => body === of && born !== null && born <= until;
  return store.versions(x).some((v) => was(v.body, v.archived_at, m.body, action.at)) || earlier.some((v) => was(v.body, v.archivedAt, row.body, row.created_at));
}

/** The memory on its 24 hours here that says exactly this, when this was written before the delete. Told again since, it is a new memory. */
function heldSaying(store: Store, body: string, at: Instant): { id: Ref; at: Instant; unnamed: boolean } | null {
  for (const h of store.holds()) if (at <= h.at && store.heldProse(h.id)?.body === body) return { id: h.id, at: h.at, unnamed: store.removalRecord(h.id).some((r) => r.stage === "held" && r.at === h.at && (r.reason ?? "").endsWith("title not given")) };
  return null;
}

const isCardFactBag = (m: MemoryAsWritten): boolean => isCardFact({ source: m.source, meta: JSON.stringify(m.meta), type: m.type } as MemoryRow);

// ── a card there is one of ──────────────────────────────────────────────────

/**
 * THE CARDS A STORE HAS ONE OF, each side having made its own: the person's
 * (the identity core), mine, and one of a name. They become one card. The
 * later-written words stand; the other side's are a version of it, and where
 * they differ the pair is noted for the next night, as the page's are.
 */
export function meetCard(ctx: ApplyContext<"card.save">): Outcome | null {
  const { store, tables, payload } = ctx;
  const m = payload.memory;
  const carried = carriedBy(payload);
  const id = ctx.here(m.id);
  if (store.row(id) !== undefined) return onHold(ctx, id) ?? sameOne(ctx, id, m, carried);
  const twin = cardHere(ctx);
  if (twin === null) return null;
  tables.join(m.id, twin, "one-card", store.now());
  return sameOne(ctx, twin, m, carried, [payload.name, ...payload.aliases]);
}

function cardHere(ctx: ApplyContext<"card.save">): Ref | null {
  const { store, payload, action } = ctx;
  const m = payload.memory;
  // Out of recall where it comes from: its words aren't the card's there, and don't become it here.
  if (payload.archived !== undefined) return null;
  const open = (id: Ref | null): Ref | null => (id === null || store.holdState(id) !== null ? null : id);
  if (m.subjectKind === "self") return open(store.selfSubject());
  if (m.kind === "self" && m.meta["role"] === IDENTITY_CORE_ROLE) return open(findIdentityCore(store));
  const name = folded(payload.name);
  if (name === "") return null;
  const same = store.list({ type: "schema", archived: false }).filter((id) => {
    const row = store.row(id);
    if (row === undefined || row.kind !== m.kind || (row.subject_kind ?? null) !== m.subjectKind || store.holdState(id) !== null) return false;
    const bag = bagOf(row.meta);
    return bag["role"] === "entity" && typeof bag["name"] === "string" && folded(bag["name"]) === name && (bag[FROM_COMPUTER_META] ?? null) !== (m.meta[FROM_COMPUTER_META] ?? action.computer);
  });
  // Two of one name here: nothing says which, so it is a third.
  return same.length === 1 ? (same[0] as Ref) : null;
}
const folded = (s: string): string => s.normalize("NFC").trim().toLowerCase();

// ── two that are one ────────────────────────────────────────────────────────

const FIELDS = ["title", "body", "learnedOn", "happenedOn", "eventDate", "occurredOn", "saidBy", "status"] as const;
type Words = Pick<VersionAsWritten, (typeof FIELDS)[number] | "meta">;

function sameOne(ctx: Ctx, id: Ref, m: MemoryAsWritten, carried: Carried, names: readonly string[] = []): Outcome {
  const { store, tables, action } = ctx;
  const before = imprint(store, id);
  let clash: { what: string; stands: Ref; other?: Ref } | null = null;
  // A later part of one long history (`rows.ts`): the first brought the words that stand.
  if (!isLaterPart(action.id)) clash = id === m.id ? landed(ctx, id, firstBirth(ctx, id, m), carried) : joined(ctx, id, m, carried, names);

  const stamps = stampsOf(store, tables, id);
  const earlier = store.row(id)?.body === REDACTED_REFLECTION ? [] : carried.earlier;
  store.adoptHistory(id, { earlier, ...(carried.strength === undefined ? {} : { strength: carried.strength }), bornAt: action.at, learnedOn: m.learnedOn });
  // Versions that came from there are not changes made here.
  setStamps(store, tables, id, stamps);
  addMarks(store, tables, id, m);
  const row = store.row(id) as MemoryRow;
  landAbout(store, tables, id, aboutOfRow(m, "marks" in ctx.payload ? ctx.payload.marks : undefined, action.at), ctx.receivedAt);
  const is = imprint(store, id) === before ? "already" : "applied";
  return clash === null ? { is } : { is, clash };
}

/** Of two births of one card the first stands, under its own id too: another store may have taken an earlier one for it. What was born later there isn't a change somebody made. */
function firstBirth({ store, tables, action }: Ctx, id: Ref, m: MemoryAsWritten): MemoryAsWritten {
  const row = store.row(id) as MemoryRow;
  if (row.type !== "schema" || row.body === m.body || !isPlaceholder(row.body, row.title) || !isPlaceholder(m.body, m.title)) return m;
  if (!isEarlierBirth(action.at, m, row)) return { ...m, body: row.body };
  const stamps = stampsOf(store, tables, id);
  store.revise(id, { body: m.body, reason: "sync-joined", authoredAt: Math.max(action.at, row.created_at ?? 0) });
  setStamps(store, tables, id, { ...stamps, body: [action.at, action.computer] });
  return m;
}
const isEarlierBirth = (at: Instant, m: MemoryAsWritten, row: MemoryRow): boolean => at < (row.created_at ?? 0) || (at === row.created_at && m.body < row.body);

/** One memory both stores had: what changed there since lands here, each field's later change standing. */
function landed(ctx: Ctx, id: Ref, m: MemoryAsWritten, { earlier, changed }: Carried): { what: string; stands: Ref } | null {
  const { store, action } = ctx;
  const row = store.row(id) as MemoryRow;
  if (row.type === "episode") {
    journal(store, id, row.body, m.body, action.at);
    return null;
  }
  const now = wordsHere(row);
  const states: Words[] = [...earlier, m];
  const ours = new Set([row.body, ...store.versions(id).map((v) => v.body)]);
  const apart = !isEmptied(row, m) && row.body !== m.body && !ours.has(m.body) && !earlier.some((v) => v.body === row.body);
  if (changed !== undefined) {
    landWhole(ctx, id, m, earlier, stampsThere(changed, action.computer, ctx.receivedAt));
    return apart ? { what: "two-corrections", stands: id } : null;
  }
  // Theirs went on from the words that stand here: each of their corrections in turn, as they made it.
  const from = states.slice(0, -1).findIndex((s) => s.body === now.body && s.title === now.title);
  if (from >= 0) {
    for (let i = from; i < earlier.length; i += 1) {
      const v = earlier[i] as VersionAsWritten;
      const patch = difference(v, states[i + 1] as Words, ctx.here);
      const said = (states[i + 1] as { model?: string | null }).model ?? null;
      if (patch !== null) landFields(ctx, id, patch, { stamp: [v.archivedAt, action.computer], saw: "", model: said, reason: v.reason });
    }
    return null;
  }
  // Both went on: each field with the instant it was last changed there.
  const at = new Map<Instant, { patch: Record<string, unknown>; meta: Record<string, unknown>; reason: string }>();
  const last = lastChanges(states, earlier);
  const rest = difference(now, m, ctx.here);
  for (const [f, v] of Object.entries(flat(rest))) {
    const when = last.get(f) ?? { at: 0, reason: "sync" };
    const group = at.get(when.at) ?? { patch: {}, meta: {}, reason: when.reason };
    if (f.startsWith("meta.")) group.meta[f.slice(5)] = v;
    else group.patch[f] = v;
    at.set(when.at, group);
  }
  const known = heldWording(store, id, m);
  const stands = stampsOf(store, ctx.tables, id);
  for (const [t, g] of [...at].sort((a, b) => a[0] - b[0])) {
    // What already lost here, and was kept, isn't kept twice.
    const wins = [...Object.keys(g.patch), ...Object.keys(g.meta).map((k) => `meta.${k}`)].some((f) => later([t, action.computer], stands[f] ?? [row.created_at ?? 0, ""]));
    if (known && !wins) continue;
    const patch = { ...g.patch, ...(Object.keys(g.meta).length > 0 ? { meta: g.meta } : {}) } as FieldPatch;
    landFields(ctx, id, patch, { stamp: [t, action.computer], saw: "", model: m.model, reason: g.reason });
  }
  return apart ? { what: "two-corrections", stands: id } : null;
}

/** Each field that changed there, with the moment and the computer of its last change. What nobody changed there is as it was born. */
function landWhole(ctx: Ctx, id: Ref, m: MemoryAsWritten, earlier: readonly VersionAsWritten[], there: Readonly<Record<string, Stamp>>): void {
  const { store, tables } = ctx;
  const row = store.row(id) as MemoryRow;
  const stands = stampsOf(store, tables, id);
  const values: Record<string, unknown> = { ...m, ...Object.fromEntries(Object.entries(metaHere(m.meta, ctx.here)).map(([k, v]) => [`meta.${k}`, v])) };
  const last = lastChanges([...earlier, m], earlier);
  const groups = new Map<string, { stamp: Stamp; reason: string; patch: Record<string, unknown>; meta: Record<string, unknown> }>();
  for (const [f, stamp] of Object.entries(there)) {
    if (!f.startsWith("meta.") && !(FIELDS as readonly string[]).includes(f)) continue;
    if (OF_A_COMPUTER.includes(f.slice(5)) && f.startsWith("meta.")) continue;
    const key = JSON.stringify(stamp);
    const g = groups.get(key) ?? { stamp, reason: last.get(f)?.reason ?? "sync", patch: {}, meta: {} };
    if (f.startsWith("meta.")) g.meta[f.slice(5)] = values[f] ?? null;
    else g.patch[f] = values[f] ?? null;
    groups.set(key, g);
  }
  const known = heldWording(store, id, m);
  for (const g of [...groups.values()].sort((a, b) => (later(a.stamp, b.stamp) ? 1 : -1))) {
    const wins = [...Object.keys(g.patch), ...Object.keys(g.meta).map((k) => `meta.${k}`)].some((f) => later(g.stamp, stands[f] ?? [row.created_at ?? 0, ""]));
    // What already lost here, and was kept, isn't kept twice.
    if (known && !wins) continue;
    const patch = { ...g.patch, ...(Object.keys(g.meta).length > 0 ? { meta: g.meta } : {}) } as FieldPatch;
    landFields(ctx, id, patch, { stamp: g.stamp, counted: true, saw: "", model: m.model, reason: g.reason });
  }
}

/** Two written apart that are one. */
function joined(ctx: Ctx, id: Ref, m: MemoryAsWritten, { earlier, changed }: Carried, names: readonly string[]): { what: string; stands: Ref; other: Ref } | null {
  const { store, tables, action } = ctx;
  const row = store.row(id) as MemoryRow;
  const now = wordsHere(row);
  const stamps = stampsOf(store, tables, id);
  const mine: Stamp = stamps["body"] ?? [row.created_at ?? 0, tables.computer() ?? ""];
  // Words for a row an erase emptied: only those somebody wrote since (`handlers/land.ts`), not the same ones told again.
  const emptied = isEmptied(row, m);
  const again = emptied ? 0 : action.at;
  const theirs: Stamp = (changed === undefined ? undefined : stampsThere(changed, action.computer, ctx.receivedAt)["body"]) ?? [earlier.at(-1)?.archivedAt ?? again, action.computer];
  const bodies = now.body !== m.body && m.body !== REDACTED_REFLECTION;
  // The later correction's words; with the same words, the title of the one written first.
  const [stub, theirStub] = [isPlaceholder(row.body, row.title), isPlaceholder(m.body, m.title)];
  // Words somebody wrote stand over those a card is born with; of two births, the first.
  const wins = stub !== theirStub ? stub : stub ? isEarlierBirth(action.at, m, row) : later(theirs, mine);
  // Two births can read the same, so that one is a version here says nothing.
  const take = (!bodies && m.title === row.title) || (!(stub && theirStub) && heldWording(store, id, m)) || m.body === REDACTED_REFLECTION ? false : bodies ? wins : row.title === null || (m.title !== null && (action.at < (row.created_at ?? 0) || (action.at === row.created_at && m.id < id)));
  const patch: Record<string, unknown> = {};
  for (const f of FIELDS) {
    if (f === "learnedOn" || f === "body" || f === "title") continue;
    // What only one side knows, both do.
    if (now[f] === null && m[f] !== null) patch[f] = m[f];
  }
  if (take) {
    patch["body"] = m.body;
    if (m.title !== null) patch["title"] = m.title;
  }
  const meta: Record<string, unknown> = {};
  const bag = bagOf(row.meta);
  for (const [k, v] of Object.entries(metaHere(m.meta, ctx.here))) if (!(k in bag) && !OWN.includes(k) && !OF_A_COMPUTER.includes(k)) meta[k] = v;
  if (names.length > 0) {
    const has = [typeof bag["name"] === "string" ? bag["name"] : "", ...textsOf(bag["aliases"])];
    const more = names.filter((n, i) => n !== "" && !has.some((h) => folded(h) === folded(n)) && names.findIndex((x) => folded(x) === folded(n)) === i);
    if (more.length > 0) meta["aliases"] = [...textsOf(bag["aliases"]), ...more];
  }
  if (Object.keys(meta).length > 0) patch["meta"] = meta;
  const reason = "sync-joined";
  if (Object.keys(patch).length > 0) {
    store.revise(id, { ...(patch as FieldPatch), ...(take && m.model !== null ? { model: m.model } : {}), reason, authoredAt: Math.max(theirs[0], mine[0]) } as Parameters<Store["revise"]>[1]);
  }
  if (!take && !emptied && (bodies || (m.title !== null && m.title !== row.title)) && !heldWording(store, id, m)) {
    store.keepVersion(id, {
      reason, title: m.title, body: m.body, meta: metaHere(m.meta, ctx.here), learnedOn: m.learnedOn, happenedOn: m.happenedOn, eventDate: m.eventDate, occurredOn: m.occurredOn,
      saidBy: m.saidBy, status: m.status, model: m.model, writtenAt: action.at, archivedAt: Math.max(theirs[0], mine[0]),
    });
  }
  setStamps(store, tables, id, { ...stamps, ...(take ? { body: theirs, title: theirs } : bodies ? { body: mine, title: stamps["title"] ?? mine } : {}) });
  // A memory's words were the same once, so one is the other corrected. Two cards were written apart.
  return bodies && row.type === "schema" && !stub && !theirStub ? { what: "two-cards", stands: id, other: m.id } : null;
}

/** Is one of the two the line an erase leaves of a reflection? Then nobody wrote two wordings, and the other's isn't kept beside it. */
const isEmptied = (row: MemoryRow, m: MemoryAsWritten): boolean => row.body === REDACTED_REFLECTION || m.body === REDACTED_REFLECTION;
/** Is this wording, title and words, a version here already? */
const heldWording = (store: Store, id: Ref, m: MemoryAsWritten): boolean => store.versions(id).some((v) => v.body === m.body && v.title === m.title);

const OWN: readonly string[] = ["aliases", "name"];
/** What a computer notes on a row for itself. */
const OF_A_COMPUTER: readonly string[] = ["origin", "source", "build", FROM_COMPUTER_META, PROJECT_META];
/** A card as it is minted (`schemas/index.ts#stubBody`), or its name for its words: nobody wrote it. */
const isPlaceholder = (body: string, title: string | null): boolean => STUB.test(body) || (title !== null && folded(body) === folded(title));
const STUB = /^# [^\n]*\n\nBorn by mention on lived day \d+\. Asserts nothing yet\.(?:\n\nAlso called: [^\n]*)?\s*$/;

/** A chapter grows at its end. What either side added since they parted is kept, this one's first. */
function journal(store: Store, id: Ref, here: string, there: string, at: Instant): void {
  if (here.startsWith(there)) return;
  let n = 0;
  while (n < here.length && here[n] === there[n]) n += 1;
  // Back to where a line starts: what was added is whole lines.
  const from = n === here.length ? n : here.lastIndexOf("\n", n - 1) + 1;
  const added = there.slice(from).trim();
  if (added === "" || here.includes(added)) return;
  store.appendBody(id, { body: there.startsWith(here) ? there : `${here}\n\n${added}`, authoredAt: at });
}

function wordsHere(row: MemoryRow): Words {
  return {
    title: row.title, body: row.body, learnedOn: row.learned_on, happenedOn: row.happened_on, eventDate: row.event_date, occurredOn: row.occurred_on ?? null,
    saidBy: (row.said_by ?? null) as Words["saidBy"], status: (row.status ?? null) as Words["status"], meta: bagOf(row.meta),
  };
}

/** What changed from one wording to the next. Null: nothing. A key that `meta` dropped is set to null. */
function difference(a: Words, b: Words, here: (id: Ref) => Ref): FieldPatch | null {
  const out: Record<string, unknown> = {};
  for (const f of FIELDS) if (a[f] !== b[f]) out[f] = b[f];
  const [x, y] = [metaHere(a.meta, here), metaHere(b.meta, here)];
  const meta: Record<string, unknown> = {};
  // A computer's own notes on a row (where it came from, the build) aren't a change somebody made.
  for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) {
    if (OF_A_COMPUTER.includes(k)) continue;
    if (JSON.stringify(x[k] ?? null) !== JSON.stringify(y[k] ?? null)) meta[k] = y[k] ?? null;
  }
  if (Object.keys(meta).length > 0) out["meta"] = meta;
  return Object.keys(out).length === 0 ? null : (out as FieldPatch);
}
function flat(p: FieldPatch | null): Record<string, unknown> {
  if (p === null) return {};
  const { meta, ...rest } = p;
  return { ...rest, ...Object.fromEntries(Object.entries(meta ?? {}).map(([k, v]) => [`meta.${k}`, v])) };
}
function lastChanges(states: readonly Words[], earlier: readonly VersionAsWritten[]): Map<string, { at: Instant; reason: string }> {
  const out = new Map<string, { at: Instant; reason: string }>();
  earlier.forEach((v, i) => {
    for (const f of Object.keys(flat(difference(v, states[i + 1] as Words, (x) => x)))) out.set(f, { at: v.archivedAt, reason: v.reason });
  });
  return out;
}

/** Enough of a row to say whether anything changed. */
function imprint(store: Store, id: Ref): string {
  const { updated_at: _u, ...row } = store.row(id) as MemoryRow;
  return JSON.stringify([row, store.versions(id).length, store.feelingsFor(id).length, store.traitsFor(id).length, store.tagsOf(id).length, store.subjectsOf(id).length]);
}

// ── whose words are these ───────────────────────────────────────────────────

/**
 * THE MEMORIES HERE BY THEIR WORDS, the earlier ones too. Nothing indexes the
 * hash, and a first merge asks it once for each memory, so it is read once and
 * kept up from the rows added since. What it finds is checked against the row;
 * it is rebuilt when the last row it read isn't there (a write undone).
 */
class WordIndex {
  private readonly by = new Map<string, Set<Ref>>();
  private rows = 0;
  private lastRow = "";
  private versions = 0;
  private lastVersion = "";
  private readonly store: Store;
  constructor(store: Store) {
    this.store = store;
  }

  saying(hash: string): readonly Ref[] {
    this.catchUp();
    return [...(this.by.get(hash) ?? [])].sort();
  }

  private catchUp(): void {
    const { db } = this.store.syncRead((t) => t) as { db: { all<T>(sql: string, ...p: unknown[]): T[]; get<T>(sql: string, ...p: unknown[]): T | undefined } };
    const at = (table: string, col: string, row: number): string => (row === 0 ? "" : (db.get<{ x: string }>(`SELECT ${col} AS x FROM ${table} WHERE rowid = ?`, row)?.x ?? ""));
    if (at("memories", "id", this.rows) !== this.lastRow || at("versions", "memory_id || ':' || archived_at || ':' || content_hash", this.versions) !== this.lastVersion) {
      this.by.clear();
      this.rows = this.versions = 0;
    }
    const add = (hash: string, id: Ref): void => void (this.by.get(hash) ?? this.by.set(hash, new Set()).get(hash)!).add(id);
    for (const r of db.all<{ n: number; id: string; h: string }>("SELECT rowid AS n, id, content_hash AS h FROM memories WHERE rowid > ? ORDER BY rowid", this.rows)) {
      add(r.h, r.id);
      [this.rows, this.lastRow] = [r.n, r.id];
    }
    // Words change only by leaving a version behind, so a row's new ones are read when its version is.
    for (const v of db.all<{ n: number; id: string; h: string; at: number; now: string }>(
      "SELECT v.rowid AS n, v.memory_id AS id, v.content_hash AS h, v.archived_at AS at, m.content_hash AS now FROM versions v JOIN memories m ON m.id = v.memory_id WHERE v.rowid > ? ORDER BY v.rowid", this.versions,
    )) {
      add(v.h, v.id);
      add(v.now, v.id);
      [this.versions, this.lastVersion] = [v.n, `${v.id}:${String(v.at)}:${v.h}`];
    }
  }
}
const indexes = new WeakMap<Store, WordIndex>();
function wordIndex(store: Store): WordIndex {
  const had = indexes.get(store);
  if (had !== undefined) return had;
  const made = new WordIndex(store);
  indexes.set(store, made);
  return made;
}
