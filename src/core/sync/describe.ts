/**
 * WHAT A DOOR DID, TURNED INTO ACTIONS. While a door is open
 * (`Store#withAction`) the store notes each write a person's other computer
 * would miss; when the outermost door closes, the notes become drafts here, in
 * the order things were done, and the recorder queues them in the same
 * transaction.
 *
 * So the forty small steps under a `remember` need no recording code of their
 * own and none can be forgotten, and the librarian, which opens no door,
 * records nothing.
 *
 *   A MEMORY BORN IN THE DOOR is read once, at the end: its `save` holds all
 *   the door did to it, and no later change to it is told apart.
 *   ONE WRITE INSIDE ANOTHER is the outer one's: a settle tells of the archive
 *   and the moved reminder it makes (`Store#quietly`).
 *   A DOOR THAT SAYS WHAT IT DID (`describe`) is taken at its word: its own
 *   notes are dropped. Doors opened inside it still speak for themselves.
 *   A STEP THAT FAILED and was undone takes its notes with it.
 */
import { isAbsolute } from "node:path";

import { asWritten, feelingAsWritten, strengthAsWritten, traitAsWritten, cardToSend } from "./as-written.js";
import { mergeDayArchive } from "./defaults.js";
import { onAccount } from "./delete-keys.js";
import { FORGOTTEN_REASONS } from "../recall/standing.js";
import { aboutTold } from "./handlers/about.js";
import { writtenAfter } from "./handlers/land.js";
import { causesStanding, nameInTrail } from "./named.js";
import { ONLY_HERE } from "./made-from.js";
import { travelMeta } from "./travel.js";
import type { Store } from "../store/index.js";
import type { MemoryStatus, SaidBy } from "../store/marks.js";
import { NOT_SAME_PREFIX } from "../schemas/tags.js";
import { hashText } from "../store/prose.js";
import { normalizeTag } from "../store/wave2.js";
import { SAME_SAID } from "../store/joined-copies.js";
import { EARLIER_OF_META, rowToSalience } from "../store/operational.js";
import { PRESSURE_SOURCE } from "./named.js";
import { clearedMarker } from "../self/page.js";
import { saidAgain } from "./said-again.js";
import { PLAIN_REASON, PageHistory, noteCopy, sentCopy } from "./page-cut.js";
import type { SentCopy } from "./page-cut.js";
import { NO_ADDRESS, STATE } from "./tables.js";
import type { SubjectKind } from "../store/operational.js";
import type { Name } from "./named.js";
import type { SyncTables } from "./tables.js";
import type { ActionDraft, Instant, MemoryAsWritten, Payloads, ProjectAddress, Ref, WordsHash } from "./types.js";

/** What `revise` was asked to change; its keys are `Payloads["revise"]`'s. */
export interface RevisedWith {
  readonly title?: string | null;
  readonly body?: string;
  readonly meta?: Readonly<Record<string, unknown>>;
  readonly learnedOn?: string;
  readonly happenedOn?: string;
  readonly eventDate?: string | null;
  readonly occurredOn?: string | null;
  readonly saidBy?: SaidBy | null;
  readonly status?: MemoryStatus | null;
}

/** One write, as the store that made it can tell it. `saw`: the hash of the words that stood before. */
export type Note =
  | { readonly did: "born"; readonly id: Ref }
  | { readonly did: "revised"; readonly id: Ref; readonly saw: WordsHash; readonly from: string | null; readonly patch: RevisedWith; readonly reason: string; readonly at: Instant }
  | { readonly did: "appended"; readonly id: Ref; readonly before: WordsHash; readonly added: string; readonly meta: Readonly<Record<string, unknown>>; readonly at: Instant }
  | { readonly did: "superseded"; readonly old: Ref; readonly by: Ref; readonly saw: WordsHash; readonly reason: string; readonly at: Instant }
  | { readonly did: "restored"; readonly old: Ref; readonly by: Ref | null; readonly reason: string; readonly at: Instant }
  | { readonly did: "archived"; readonly id: Ref; readonly reason: string; readonly at: Instant }
  | { readonly did: "same"; readonly later: Ref; readonly earlier: Ref; readonly via: "relay" | "night" }
  | { readonly did: "flagged"; readonly pair: Ref; readonly source: string }
  | { readonly did: "settled"; readonly pair: Ref; readonly how: string; readonly holds: Ref | null; readonly over: Ref | null; readonly actor: string; readonly why: string | null; readonly archived: boolean }
  | { readonly did: "unsettled"; readonly pair: Ref; readonly actor: string; readonly why: string | null; readonly withdrawn?: boolean }
  | { readonly did: "felt"; readonly id: Ref; readonly feelings: readonly Ref[] }
  | { readonly did: "nudged"; readonly id: Ref; readonly traits: readonly Ref[] }
  | { readonly did: "about"; readonly id: Ref; readonly why: string | null }
  | { readonly did: "tagged"; readonly id: Ref; readonly tags: readonly string[]; readonly off: boolean }
  | { readonly did: "tag-merged"; readonly alias: string; readonly tag: string; readonly via: string; readonly undone: boolean }
  | { readonly did: "kind-set"; readonly id: Ref; readonly kind: SubjectKind | null }
  | { readonly did: "supported"; readonly belief: Ref; readonly memory: Ref; readonly stance: "support" | "contrary"; readonly route: string; readonly filed: boolean }
  | { readonly did: "core"; readonly id: Ref; readonly action: "promoted" | "demoted" | "reaffirmed"; readonly reason: string | null; readonly actor: string }
  | { readonly did: "folder"; readonly folder: string; readonly project: Ref; readonly via: string; readonly joined: boolean }
  | { readonly did: "told"; readonly id: Ref; readonly window: string; readonly state: "fired" | "suppressed" | "expired" }
  | { readonly did: "used"; readonly draft: ActionDraft<"use"> }
  | { readonly did: "setting"; readonly key: string; readonly value: string | null };

type Item = { readonly n: number; readonly note: Note } | { readonly n: number; readonly drafts: () => readonly ActionDraft[] };

let count = 0;

/** What one door has done so far. */
export class Doing {
  private items: Item[] = [];
  /** Each memory born here, and the last moment (`n`) its `save` will have read. */
  private readonly born = new Map<Ref, number>();
  /** The items that came from doors inside this one, or that this one's `describe` must not replace. */
  private readonly inside = new Set<Item>();

  add(note: Note): void {
    count += 1;
    this.items.push({ n: count, note });
    if (note.did === "born") this.born.set(note.id, Number.POSITIVE_INFINITY);
  }

  /** This door says for itself what it did. */
  says(drafts: () => readonly ActionDraft[]): void {
    count += 1;
    const said: Item = { n: count, drafts };
    for (const i of this.items) if (!this.inside.has(i) && "note" in i && i.note.did === "born") this.born.set(i.note.id, count);
    this.items = [said, ...this.items.filter((i) => this.inside.has(i))];
    this.inside.add(said);
  }

  /** A door inside this one has closed. */
  take(inner: Doing): void {
    for (const i of inner.items) {
      this.items.push(i);
      this.inside.add(i);
    }
    for (const [id, n] of inner.born) this.born.set(id, n);
  }

  /** This door's own notes, apart from those of the doors inside it. */
  own(): Doing {
    const out = new Doing();
    out.items = this.items.filter((i) => !this.inside.has(i));
    for (const i of out.items) if ("note" in i && i.note.did === "born") out.born.set(i.note.id, Number.POSITIVE_INFINITY);
    return out;
  }

  bornIds(): readonly Ref[] {
    return [...this.born.keys()];
  }

  /** The drafts, in order. `failed`: one that couldn't be made is skipped and told of, and never fails the write. */
  drafts(store: Store, tables: SyncTables, failed: (did: string, err: unknown) => void): ActionDraft[] {
    return this.items.flatMap((i): readonly ActionDraft[] => {
      // A door's own words: a throw there is the door's, and undoes it.
      if ("drafts" in i) return i.drafts();
      const told = this.toldBySave(i.n, i.note);
      if (told) return [];
      try {
        return draftsOf(store, tables, i.note);
      } catch (err) {
        failed(i.note.did, err);
        return [];
      }
    });
  }

  private toldBySave(n: number, note: Note): boolean {
    const id = CHANGES_ONE.has(note.did) ? (note as { id: Ref }).id : null;
    const read = id === null ? undefined : this.born.get(id);
    return read !== undefined && n < read;
  }
}

/** Notes about one memory alone, which its own `save` holds when it was born in the same door. */
const CHANGES_ONE: ReadonlySet<Note["did"]> = new Set<Note["did"]>(["revised", "appended", "felt", "nudged", "about", "tagged", "kind-set"]);

// ── one note's draft ────────────────────────────────────────────────────────

/** Meta keys a reminder's change writes (`prospective/`, `reconsolidation.ts`), spelled here because this is read by the store. */
const MOVED_TO = "reminderMovedTo";
const SPENT_BY = "reminderSpentBy";
const DATES_WAS = "reminderWas";

/** The one left of two, where the other is erased everywhere but here (its delete was taken back too late): the others know it as erased. */
function leftOf(tables: SyncTables, p: { readonly a: Ref; readonly b: Ref }): Ref | null {
  const [a, b] = [p.a, p.b].map((x) => tables.whyHere(x) === ONLY_HERE) as [boolean, boolean];
  return a === b ? null : a ? p.b : p.a;
}

/** The settle that was just taken back here, by its name. */
function lastUndone(store: Store, pair: Ref): Name | null {
  const trail = store.contradictionSettles({ pairId: pair });
  const undo = trail.filter((s) => s.action === "undo").sort((x, y) => y.seq - x.seq)[0];
  const undoes = undo === undefined ? null : (JSON.parse(undo.detail) as { undoes?: number }).undoes;
  const was = trail.find((s) => s.seq === undoes);
  return was === undefined ? null : nameInTrail(was);
}

/** Which replacement or archive was just taken back here: the one it was out of recall for. */
function restoredFrom(store: Store, tables: SyncTables, old: Ref, by: Ref | null, why: string): { of?: Name } {
  // Each store's own, never told of: known by its reason.
  if (by === null && mergeDayArchive(why) !== "travels") return {};
  const c =
    [...causesStanding(store, tables, old)].reverse().find((x) => x.by === by && (by !== null || x.why === why)) ??
    // Before this store synced. Its row says so no longer; the version it kept then does.
    [...store.versions(old)].sort((x, y) => y.seq - x.seq).flatMap((v) => (by !== null && v.successor_id === by ? [{ at: v.archived_at, computer: null }] : []))[0];
  return c === undefined ? {} : { of: { at: c.at, computer: c.computer } };
}

function draftsOf(store: Store, tables: SyncTables, note: Note): readonly ActionDraft[] {
  switch (note.did) {
    case "born":
      return bornDrafts(store, tables, note.id);
    case "revised": {
      const role = roleOf(store, note.id);
      if (role === PAGE_ROLE) return pageDraft(store, tables, note.at, note);
      if (role === HANDOFF_ROLE) return handoffDraft(store, tables, note.id, note.saw, note.at);
      return [withAfter(revisedDraft(store, note), writtenAfter(store, tables, note.id))];
    }
    case "appended":
      return [{ kind: "journal.append", at: note.at, payload: { id: note.id, added: note.added, before: note.before, meta: travelMeta(note.meta), model: store.row(note.id)?.model ?? null } }];
    case "superseded":
      return [{ kind: "supersede", at: note.at, payload: { old: note.old, by: note.by, saw: note.saw, reason: note.reason } }];
    case "restored": {
      const row = store.row(note.old);
      // Forgotten before sync was on, it wasn't among the rows that were read, and nobody has it: now it is.
      if (FORGOTTEN_REASONS.has(note.reason) && row !== undefined && store.heldBack(row.id) === null && !store.othersHave(row)) {
        if (onAccount(store)) return bornDrafts(store, tables, row.id);
        if (tables.get(STATE.ROWS_OWED) === undefined) tables.set(STATE.ROWS_OWED, "new");
        return [];
      }
      return [{ kind: "supersede.undo", at: note.at, payload: { old: note.old, by: note.by, reason: note.reason, ...restoredFrom(store, tables, note.old, note.by, note.reason), ...(row !== undefined && note.by === null && FORGOTTEN_REASONS.has(note.reason) ? { salience: rowToSalience(row) } : {}) } }];
    }
    case "archived":
      // The librarian's reasons stay here whoever's door they came through: every computer comes to them by itself.
      if (mergeDayArchive(note.reason) !== "travels") return [];
      if (roleOf(store, note.id) === HANDOFF_ROLE) {
        const project = projectOf(store, tables, note.id);
        return project === null ? [] : [{ kind: "handoff.retire", at: note.at, payload: { id: note.id, project, reason: note.reason } }];
      }
      return [{ kind: "archive", at: note.at, payload: { id: note.id, reason: note.reason } }];
    case "same":
      return [{ kind: "same", payload: { later: note.later, earlier: note.earlier, via: note.via } }];
    case "flagged": {
      const p = store.contradiction(note.pair);
      return p === undefined ? [] : [{ kind: "flag", at: p.created_at, payload: { pair: note.pair, a: p.a, b: p.b, source: note.source } }];
    }
    case "settled": {
      const p = store.contradiction(note.pair);
      if (p === undefined) return [];
      // That one says the same as the other, and corrected nothing, is known by the pair's source: an erase of it undoes
      // the settle then, and recall calls it otherwise. So is a core memory that gave way to what had built up against it: an undo
      // puts away what was written for that. The settle has no room for it, so the pair goes first, as the rows send it.
      const same: ActionDraft[] = SAME_SAID.has(p.source) || p.source === PRESSURE_SOURCE ? [{ kind: "flag", at: p.created_at, payload: { pair: note.pair, a: p.a, b: p.b, source: p.source } }] : [];
      // What frees the one that is left. That it gave way to what is only here goes as before.
      const left = leftOf(tables, p);
      if (left !== null && note.over !== left) return [{ kind: "settle", at: p.updated_at, needs: [left], words: [], payload: { pair: note.pair, a: p.a, b: p.b, how: note.how, holds: note.holds, over: note.over, actor: note.actor, why: null, archived: note.archived } }];
      return [...same, { kind: "settle", at: p.updated_at, payload: { pair: note.pair, a: p.a, b: p.b, how: note.how, holds: note.holds, over: note.over, actor: note.actor, why: note.why, archived: note.archived } }];
    }
    case "unsettled": {
      const p = store.contradiction(note.pair);
      if (p === undefined) return [];
      if (note.withdrawn === true) return [{ kind: "settle.undo", at: p.updated_at, payload: { pair: note.pair, a: p.a, b: p.b, actor: note.actor, why: note.why, withdrawn: true } }];
      const of = lastUndone(store, note.pair);
      // Ids only, without the reason somebody gave: an erase of one of the two would empty it, and the other would stay as the settle had left it.
      const left = leftOf(tables, p);
      return of === null ? [] : [{ kind: "settle.undo", at: p.updated_at, ...(left === null ? {} : { needs: [left], words: [] }), payload: { pair: note.pair, a: p.a, b: p.b, actor: note.actor, why: null, of } }];
    }
    case "felt": {
      const feelings = store.feelingsFor(note.id).filter((f) => note.feelings.includes(f.id)).map((f) => feelingAsWritten(store, f));
      return feelings.length === 0 ? [] : [{ kind: "mark.feelings", payload: { id: note.id, feelings } }];
    }
    case "nudged": {
      const traits = store.traitsFor(note.id).filter((t) => note.traits.includes(t.id)).map(traitAsWritten);
      return traits.length === 0 ? [] : [{ kind: "mark.traits", payload: { id: note.id, traits } }];
    }
    case "about": {
      const row = store.row(note.id);
      if (row === undefined || row.about === null || row.about_by === null) return [];
      return [{ kind: "mark.about", payload: { id: note.id, about: row.about, by: row.about_by, why: note.why, ...aboutTold(tables, row) } as Payloads["mark.about"] }];
    }
    case "tagged": {
      const on = store.tagsOf(note.id);
      const added = note.off ? [] : on.filter((t) => note.tags.includes(t.tag)).map((t) => ({ tag: t.tag, via: t.via }));
      return [{ kind: "mark.tags", payload: { id: note.id, added, removed: note.off ? note.tags : [] } }];
    }
    case "tag-merged":
      return keptTags(store, [note.alias, note.tag]) ? [] : [{ kind: "tag.merge", payload: { alias: normalizeTag(note.alias), tag: normalizeTag(note.tag), via: note.via, undone: note.undone } }];
    case "kind-set": {
      const row = store.row(note.id);
      return row === undefined ? [] : [{ kind: "card.revise", payload: { id: note.id, saw: row.content_hash, subjectKind: note.kind, model: null, reason: "subject-kind" } }];
    }
    case "supported":
      return [{ kind: "support", payload: { belief: note.belief, memory: note.memory, stance: note.stance, route: note.route, filed: note.filed } }];
    case "core":
      return [{ kind: "mark.core", payload: { id: note.id, action: note.action, reason: note.reason, actor: note.actor } }];
    case "folder": {
      // One whose setting can't be read waits in the queue (`waiting.ts`).
      if (store.folderFenced(note.folder) === true) return [];
      // By git address or not at all: a folder's path never leaves.
      const address = tables.addressOf(note.folder);
      return address === null || address === undefined ? [] : [{ kind: "project.join", payload: { address, project: note.project, via: note.via, joined: note.joined } }];
    }
    case "told":
      return [{ kind: "remind.told", payload: { id: note.id, window: note.window, on: store.today(), state: note.state } }];
    case "used":
      return [note.draft];
    case "setting":
      // Two tags judged not the same are named in the key.
      if (note.key.startsWith(NOT_SAME_PREFIX) && keptTags(store, note.key.slice(NOT_SAME_PREFIX.length).split("|"))) return [];
      return [{ kind: "setting", payload: { key: note.key, value: note.value } }];
  }
}

/** Is one of these tags on memories that stay on this computer, and on none that travels? Then to say anything of it says a word from them (`merge/rows.ts#onlyKeptTags`). */
function keptTags(store: Store, tags: readonly string[]): boolean {
  return tags.some((tag) => {
    const by = store.memoriesTagged(tag, { archived: true });
    return by.length > 0 && by.every((id) => store.heldBack(id) !== null);
  });
}

/** A memory, a card or a chapter that was born in this door, as it stands at its end. */
export function bornDrafts(store: Store, tables: SyncTables, id: Ref): readonly ActionDraft[] {
  const memory = asWritten(store, id);
  const row = store.row(id);
  if (memory === null || row === undefined) return [];
  const at = row.created_at ?? store.now();
  if (memory.type === "schema" && memory.meta["role"] === PAGE_ROLE) return pageDraft(store, tables, at);
  if (memory.type === "schema" && memory.meta["role"] === HANDOFF_ROLE) return handoffDraft(store, tables, id, null, at);
  const card = cardOf(memory);
  // Born into the core, or held there: a revision of a core memory takes its place (`revision.ts`).
  const gathered = row.promoted_identity === 1 || row.protected === 1 ? strengthAsWritten(store, id) : null;
  const strength = gathered === null ? {} : { strength: gathered };
  return [card === null ? { kind: "save", at, payload: { memory, ...(memory.type === "memory" ? saidAgain(store, tables, id) : {}), ...strength } } : { kind: "card.save", at, payload: { memory, ...card, ...strength } }];
}

// ── the page and a handoff, which have kinds of their own ───────────────────

/** `self/page.ts#SELF_PAGE_ROLE`. */
const PAGE_ROLE = "page";
/** `handoff/index.ts#HANDOFF_ROLE`. */
const HANDOFF_ROLE = "handoff";

function roleOf(store: Store, id: Ref): unknown {
  return store.row(id)?.type === "schema" ? store.readProse(id).meta["role"] : undefined;
}

/** THE page, never by its id, and without what rests on a memory that stays here (`page-cut.ts`). Its trace and short version go with it, in its meta. */
export function pageDraft(store: Store, tables: SyncTables, at: Instant, note: { readonly saw?: WordsHash | null; readonly reason?: string | null } = {}): readonly ActionDraft[] {
  const pages = new PageHistory(store);
  const v = pages.versions[pages.last];
  if (v === undefined) return [];
  const sent = (full: WordsHash): SentCopy | null => sentCopy(tables, full);
  const copy = pages.copy(pages.last, sent, { over: note.saw ?? null });
  noteCopy(tables, v.hash, { of: copy.goes ? hashText(copy.body) : (copy.saw ?? ""), held: copy.held });
  if (!copy.goes) return [];
  const cleared = clearedMarker(v.meta) !== null;
  const by = v.meta["by"];
  const why = note.reason ?? v.meta["reason"];
  return [{
    kind: "page.write",
    at,
    payload: {
      title: v.title, body: copy.body, saw: copy.saw, cleared, meta: travelMeta(copy.meta), model: v.model,
      // Only the owner clears it, and a clear leaves the last writer's name on the row.
      by: cleared || typeof by !== "string" ? "owner" : by, reason: !copy.told ? PLAIN_REASON : typeof why === "string" ? why : "page",
    },
  }];
}

/** A handoff's folder by its git address. Null: it has none, and stays on this computer. */
function projectOf(store: Store, tables: SyncTables, id: Ref): ProjectAddress | null {
  const folder = store.readProse(id).meta["scope"];
  // A chat's place ("claude.ai") is no folder, and has no address to look for.
  const address = typeof folder === "string" && isAbsolute(folder) ? tables.addressOf(folder) : null;
  // Nobody has looked yet, so nothing can be said of it: the next send reads the rows again.
  if (address === undefined) throw new Error("folder-not-looked-up");
  return address;
}

function handoffDraft(store: Store, tables: SyncTables, id: Ref, saw: WordsHash | null, at: Instant): readonly ActionDraft[] {
  const memory = asWritten(store, id);
  // The words a rewrite kept go with the rewrite.
  if (memory === null || typeof memory.meta[EARLIER_OF_META] === "string") return [];
  const project = projectOf(store, tables, id);
  if (project === null) {
    tables.keepHere(id, NO_ADDRESS, store.now());
    return [];
  }
  const session = memory.meta["session"];
  // Its title names the folder.
  const untitled = (m: MemoryAsWritten): MemoryAsWritten => ({ ...m, title: null, project });
  const kept = saw === null ? undefined : store.earlierHandoffs(id).find((e) => hashText(store.row(e.id)?.body ?? "") === saw);
  const earlier = kept === undefined ? null : asWritten(store, kept.id);
  return [{
    kind: "handoff.write",
    at,
    payload: { memory: untitled(memory), project, session: typeof session === "string" ? session : null, rewrite: saw === null ? null : { saw, earlier: earlier === null ? null : untitled(earlier) } },
  }];
}

/** A person's card, or a project's. */
export function isCard(row: { readonly type: string; readonly meta: string }): boolean {
  return row.type === "schema" && row.meta.includes('"role":"entity"');
}

/** What a card is called, or null for a memory that is no card. */
function cardOf(m: MemoryAsWritten): { name: string; aliases: readonly string[] } | null {
  if (m.type !== "schema" || m.meta["role"] !== "entity") return null;
  const name = m.meta["name"];
  const aliases = m.meta["aliases"];
  return { name: typeof name === "string" && name !== "" ? name : (m.title ?? ""), aliases: Array.isArray(aliases) ? aliases.filter((a): a is string => typeof a === "string") : [] };
}

const withAfter = (d: ActionDraft, after: { after?: Instant }): ActionDraft => (d.kind === "revise" || d.kind === "card.revise" ? ({ ...d, payload: { ...d.payload, ...after } } as ActionDraft) : d);

function revisedDraft(store: Store, note: Extract<Note, { did: "revised" }>): ActionDraft {
  const { id, patch, at, saw, reason } = note;
  const meta = patch.meta === undefined ? undefined : travelMeta(patch.meta);
  const row = store.row(id);
  const model = patch.body === undefined ? null : (row?.model ?? null);
  const words = patch.body !== undefined || patch.title !== undefined;
  // A REMINDER'S DATE alone: moved on to another memory, done, called off, or put on another day.
  if (patch.eventDate !== undefined && !words) {
    const bag = meta ?? {};
    const was = Array.isArray(bag[DATES_WAS]) ? (bag[DATES_WAS] as { how?: unknown }[]).at(-1)?.how : undefined;
    if (patch.eventDate === null && was === "done") return { kind: "remind.done", at, payload: { id, meta: bag } };
    const to = bag[MOVED_TO] ?? bag[SPENT_BY];
    const successor = patch.eventDate === null && was !== "cancelled" && typeof to === "string" ? to : null;
    return { kind: "remind.move", at, payload: { id, from: note.from, to: patch.eventDate, successor, meta: bag } };
  }
  if (row?.type === "schema" && meta !== undefined && meta["role"] === "entity" && Array.isArray(meta["aliases"])) {
    const card = cardToSend(store, id, { body: patch.body ?? "", meta });
    return { kind: "card.revise", at, payload: { id, saw, ...(patch.title === undefined ? {} : { title: patch.title }), ...(patch.body === undefined || card.body === null ? {} : { body: card.body }), aliases: card.aliases, model, reason } };
  }
  const { meta: _meta, ...rest } = patch;
  void _meta;
  // A card's words alone. They stay here if they say a name only a memory kept here says.
  if (patch.body !== undefined && row !== undefined && isCard(row)) {
    const { body } = cardToSend(store, id, { body: patch.body, meta: store.readProse(id).meta });
    const { body: _body, ...others } = rest;
    void _body;
    return { kind: "revise", at, payload: { id, saw, ...others, ...(body === null ? {} : { body }), ...(meta === undefined ? {} : { meta }), model: body === null ? null : model, reason } };
  }
  return { kind: "revise", at, payload: { id, saw, ...rest, ...(meta === undefined ? {} : { meta }), model, reason } };
}
