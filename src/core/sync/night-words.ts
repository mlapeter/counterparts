/**
 * A NIGHT'S SHORT WORDS, on things that travel: the reason for an answer, what
 * carried a feeling, why a mark was set, a tag. A night can have a memory that
 * stays here before it and say it in one of these, on another memory, and
 * nothing says so. So they stay, when the night had such a memory
 * (`page-cut.ts#hadAt`), and THE ACT GOES WITHOUT THEM: who holds, which
 * feeling and how strong, which mark, closed or open.
 *
 *   `settle`, `settle.undo`     `why` is null
 *   `mark.about`                `why` is null
 *   a feeling, a nudge          `carriedBy` is empty; a feeling's own word becomes its core's
 *   a thread a reflection closed   without its `why` and `shows`
 *   a tag                       is all word, so it doesn't go at all, unless the others can have it: the memory's own
 *                               words say it, or something that travels has it by another hand
 *
 * A SESSION'S ANSWER (`settle`) is like its saves, and goes, unless the session
 * was in a folder that stays or used a memory that stays.
 *
 * ONE PLACE, the queue's own door (`SyncTables#enqueue`), so whoever sends
 * passes it; and again each round for what was queued before a folder was
 * turned off (`cutQueued`). Settings that can't be read cut nothing: the entry
 * waits whole (`waiting.ts`). CONTRACT §8 has the whole list of a night's words.
 */
import { NOT_SAME_PREFIX } from "../schemas/tags.js";
import { pagesOf, sentBy } from "./page-cut.js";
import { readJson } from "./tables.js";
import type { PageHistory } from "./page-cut.js";
import type { Store } from "../store/index.js";
import type { SyncTables } from "./tables.js";
import type { AnyAction, Instant, Ref } from "./types.js";
import type { Staying } from "./waiting.js";

/** Who writes at night, in `actor`, a feeling's `source` and a mark's `by`. */
const BY_NIGHT: ReadonlySet<unknown> = new Set(["dream", "reflection", "page-writer", "writer"]);
/** `store/tags`: written by the night, or carried on by an update from a memory that may have it from one. */
const TAG_BY_NIGHT: ReadonlySet<unknown> = new Set(["night", "carried"]);
/** `mint.ts#THREAD_CLOSED_BY_META_KEY`. */
const CLOSED_BY = "threadClosedBy";
/** The kinds that can hold one. */
const KINDS = ["save", "card.save", "revise", "settle", "settle.undo", "mark.about", "mark.feelings", "mark.traits", "mark.tags", "tag.merge", "setting", "handoff.write"] as const;
/** A memory one of whose tags was left out: to take that off later would say it. The memory is named, never the tag. */
const TAG_LEFT = "tag.left.";

type Bag = Readonly<Record<string, unknown>>;
const bagOf = (v: unknown): Bag => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Bag) : {});
const listOf = (v: unknown): readonly unknown[] => (Array.isArray(v) ? v : []);

/** The cut, and what it waits for when that can't be told yet. Null: nothing of it is left to send. */
export interface Cut {
  readonly action: AnyAction | null;
  readonly unread: boolean;
}

export class NightWords {
  private readonly store: Store;
  private readonly nights = new Map<string, Staying>();
  private readonly states = new Map<Ref, Staying>();
  private pages: PageHistory | null | undefined;
  private readonly tags = new Map<string, Staying>();
  private unread = false;
  private left = false;
  private some: boolean | undefined;

  constructor(store: Store) {
    this.store = store;
  }

  /** Did `of` leave out a tag? For who may write it down. */
  get tagLeft(): boolean {
    return this.left;
  }

  of(a: AnyAction, wasLeft: (id: Ref) => boolean = () => false): Cut {
    if (!(KINDS as readonly string[]).includes(a.kind) || a.payload === null) return { action: a, unread: false };
    // Nothing stays here at all: everything goes as it is.
    if (!(this.some ??= this.store.foldersStay())) return { action: a, unread: false };
    this.unread = false;
    this.left = false;
    const payload = this.cut(a, bagOf(a.payload), wasLeft);
    // What can't be told yet waits whole.
    if (this.unread) return { action: a, unread: true };
    return { action: payload === null ? null : payload === a.payload ? a : { ...a, payload }, unread: false };
  }

  private cut(a: AnyAction, p: Bag, wasLeft: (id: Ref) => boolean): unknown {
    switch (a.kind) {
      case "settle":
      case "settle.undo":
        return p["why"] === null || !this.settleStays(a, p) ? p : { ...p, why: null };
      case "mark.about":
        return p["why"] === null || p["by"] !== "reflection" || !this.stays(a.at) ? p : { ...p, why: null };
      case "mark.feelings":
        return changed(p, "feelings", this.carried(p["feelings"]));
      case "mark.traits":
        return changed(p, "traits", this.carried(p["traits"]));
      case "mark.tags": {
        const id = String(p["id"]);
        const added = this.tagged(id, p["added"], wasLeft(id));
        const removed = listOf(p["removed"]).filter((t) => typeof t !== "string" || !wasLeft(id) || this.openly(t, id));
        if (added === p["added"] && removed.length === listOf(p["removed"]).length) return p;
        return added.length + removed.length === 0 ? null : { ...p, added, removed };
      }
      case "tag.merge":
        return [p["alias"], p["tag"]].some((t) => this.tagStays(String(t))) ? null : p;
      case "setting": {
        const key = String(p["key"]);
        return key.startsWith(NOT_SAME_PREFIX) && key.slice(NOT_SAME_PREFIX.length).split("|").some((t) => this.tagStays(t)) ? null : p;
      }
      case "revise":
        return changed(p, "meta", this.closed(p["meta"], a.at));
      case "handoff.write":
        return changed(p, "memory", this.memory(bagOf(p["memory"]), a.at, wasLeft));
      default: {
        const earlier = listOf(p["earlier"]).map((v) => changed(bagOf(v), "meta", this.closed(bagOf(v)["meta"], a.at)));
        const whole = changed(p, "memory", this.memory(bagOf(p["memory"]), a.at, wasLeft));
        return earlier.every((v, i) => v === listOf(p["earlier"])[i]) ? whole : { ...whole, earlier };
      }
    }
  }

  private memory(m: Bag, at: Instant, wasLeft: (id: Ref) => boolean): Bag {
    let out = changed(m, "feelings", this.carried(m["feelings"]));
    out = changed(out, "traits", this.carried(m["traits"]));
    out = changed(out, "tags", this.tagged(String(m["id"]), m["tags"], wasLeft(String(m["id"]))));
    return changed(out, "meta", this.closed(m["meta"], at));
  }

  /** Feelings or nudges, those of a night without its words. */
  private carried(all: unknown): unknown {
    const out = listOf(all).map((x) => {
      const f = bagOf(x);
      if (!BY_NIGHT.has(f["source"]) || ((f["carriedBy"] === "" || f["carriedBy"] === undefined) && f["otherWord"] == null) || !this.stays(Number(f["at"]))) return x;
      return { ...f, carriedBy: "", ...(f["otherWord"] == null ? {} : { otherWord: null, emotion: f["core"] }) };
    });
    return out.every((x, i) => x === listOf(all)[i]) ? all : out;
  }

  /** `meta` without why a reflection closed it. */
  private closed(meta: unknown, at: Instant): unknown {
    const by = bagOf(bagOf(meta)[CLOSED_BY]);
    if (by["why"] === undefined && by["shows"] === undefined) return meta;
    const night = typeof by["reflection"] === "string" ? this.store.reflection(by["reflection"]) : undefined;
    // Closed by the rule about a release, which names what showed it (`open-close.ts`), or by a reflection that isn't from here.
    const shows = typeof by["shows"] === "string" && this.store.row(by["shows"]) !== undefined ? by["shows"] : null;
    const stays = night !== undefined ? this.stays(night.finished_at ?? night.started_at) : shows !== null ? this.told(this.staying(shows)) : by["by"] === "night" && this.stays(at);
    if (!stays) return meta;
    const { why: _why, shows: _shows, ...rest } = by;
    return { ...bagOf(meta), [CLOSED_BY]: rest };
  }

  private settleStays(a: AnyAction, p: Bag): boolean {
    if (BY_NIGHT.has(p["actor"])) return this.stays(a.at);
    if (p["actor"] !== "session") return false;
    const session = this.store.contradictionSettles({ pairId: String(p["pair"]), limit: 1_000 }).find((s) => s.at === a.at && s.why === p["why"])?.actor_id ?? null;
    return session !== null && this.told(strongest(this.store.sessionHad(session).map((id) => this.staying(id))));
  }

  /** `left`: one of its tags was left out before. What the night was asked to tag then is no longer written down. */
  private tagged(id: Ref, tags: unknown, left: boolean): readonly unknown[] {
    const all = listOf(tags);
    const out = all.filter((t) => {
      const { tag, via } = bagOf(t);
      if (typeof tag !== "string" || !TAG_BY_NIGHT.has(via) || (left ? this.openly(tag, id) : !this.tagStays(tag, id))) return true;
      this.left = true;
      return false;
    });
    return out.length === all.length ? all : out;
  }

  /** Does this tag say a word only a night here gave, that had a memory that stays before it? */
  private tagStays(tag: string, on?: Ref): boolean {
    if (on !== undefined && this.known(on, tag)) return false;
    let s = this.tags.get(tag);
    if (s === undefined) {
      const nights = this.given(tag).filter((g) => g.via === "night");
      this.tags.set(tag, (s = nights.length === 0 || this.openly(tag) ? null : strongest([...nights.map((g) => this.had(g.created_at)), ...this.asked().map((id) => this.staying(id))])));
    }
    return this.told(s);
  }
  /** What the last night was asked to tag (`dream/tags.ts#askTags`): what is older than the day, too. */
  private asked(): Ref[] {
    return [...this.store.metaWithPrefix("tags.ask.").values()].flatMap((v) => listOf(bagOf(JSON.parse(v))["memories"])).filter((x): x is Ref => typeof x === "string");
  }
  private given(tag: string): readonly { memory_id: string; via: string; created_at: number }[] {
    return this.store.syncRead((t) => t.db.all<{ memory_id: string; via: string; created_at: number }>("SELECT memory_id, via, created_at FROM memory_tags WHERE tag = ?", tag)) ?? [];
  }
  /** Something that travels has this tag by another hand, or says it. */
  private openly(tag: string, on?: Ref): boolean {
    return (on !== undefined && this.known(on, tag)) || this.given(tag).some((g) => (TAG_BY_NIGHT.has(g.via) ? this.known(g.memory_id, tag) : this.staying(g.memory_id) === null));
  }

  /** Its own words say it. */
  private known(id: Ref, tag: string): boolean {
    const row = this.store.row(id);
    return row !== undefined && `${row.title ?? ""}\n${row.body}`.toLowerCase().includes(tag.toLowerCase()) && this.staying(id) === null;
  }

  private stays(at: Instant): boolean {
    return this.told(this.had(at));
  }
  private had(at: Instant): Staying {
    this.pages ??= pagesOf(this.store);
    if (this.pages === null) return null;
    const { day, standing } = this.pages.nightOf(at);
    const night = `${day} ${String(standing)}`;
    let s = this.nights.get(night);
    if (s === undefined) this.nights.set(night, (s = strongest([...this.pages.hadAt(at, sentBy(this.store))].map((id) => this.staying(id)))));
    return s;
  }
  private staying(id: Ref): Staying {
    let s = this.states.get(id);
    if (s === undefined) this.states.set(id, (s = this.store.staying(id)));
    return s;
  }
  private told(s: Staying): boolean {
    if (s === "unread") this.unread = true;
    return s !== null;
  }
}

function strongest(all: readonly Staying[]): Staying {
  return all.includes("kept") ? "kept" : all.includes("off") ? "off" : all.includes("unread") ? "unread" : null;
}

/** The same bag when nothing of it changed, so an entry with nothing to cut stays as it is to the byte. */
function changed(bag: Bag, key: string, value: unknown): Bag {
  return bag[key] === value || (value === undefined && !(key in bag)) ? bag : { ...bag, [key]: value };
}

/** An entry as it may go into the queue, or null. */
export function cutForQueue(words: NightWords, t: SyncTables, a: AnyAction): AnyAction | null {
  const out = words.of(a, (id) => t.get(`${TAG_LEFT}${id}`) !== undefined);
  if (!out.unread && words.tagLeft) {
    const p = bagOf(a.payload);
    t.set(`${TAG_LEFT}${String(p["id"] ?? bagOf(p["memory"])["id"])}`, "1");
  }
  return out.action;
}

/** What was queued while nothing of it stayed, looked at again: once a round, before it sends. */
export function cutQueued(store: Store, t: SyncTables): void {
  if (!store.foldersStay()) return;
  const words = new NightWords(store);
  const marks = KINDS.map(() => "?").join(", ");
  for (const r of t.db.all<{ action_id: string; action: string }>(`SELECT action_id, action FROM sync_queue WHERE state IN ('queued', 'night') AND tried_at IS NULL AND kind IN (${marks}) ORDER BY n`, ...KINDS)) {
    const a = readJson(r.action);
    if (a === null || a.payload === null) continue;
    const to = cutForQueue(words, t, a);
    if (to === a) continue;
    // `night`: no row is to be read again for it, which a null would ask for.
    if (to === null) t.takeOut([{ action_id: r.action_id, night: "" }], store.now());
    else t.db.run("UPDATE sync_queue SET action = ?, rev = rev + 1 WHERE action_id = ?", JSON.stringify(to), r.action_id);
  }
}
