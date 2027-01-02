/**
 * WHAT WAITS IN THE QUEUE because of its folder, and for what:
 *
 *   `unread`  the folder settings can't be read (a broken file, a mistyped
 *             entry), so whether the folder keeps its memories here can't be told;
 *   `off`     the folder keeps its memories here now, and shared this one before.
 *             What it shared stays where it is; nothing new about it goes.
 *
 * The entries stay as they are, so nothing is lost or made again: they go once
 * the settings read, or the folder is turned on again. One never shared isn't
 * here at all when its folder is off (`Store#heldBack`).
 *
 *   EVERYTHING WITH WORDS waits: a correction, a feeling, a tag. A delete and its
 *   undo always go, and a mark without words (a use, a link) goes too, unless it
 *   would overtake one that waits. So does an entry that was sent and never answered.
 *   WHAT WAS MADE FROM ONE waits with it, and a card's other name, a tag or a
 *   project that only such memories or folders say.
 *   WHATEVER FOLLOWS a waiting entry on the same thing waits behind it, so the
 *   others never have a later change without the one before.
 *   MY PAGE doesn't wait: its copy goes without what rests on one (`page-cut.ts`).
 *   A NIGHT WAITS WHOLE for settings that can't be read. Not for a folder that is
 *   off, which may be for good: it is told of without those, as a night over
 *   memories kept here is (`Store#settleHeldFolders` takes its mark off them).
 *
 * `SyncTables#unsent` leaves these out.
 */
import { NOT_SAME_PREFIX } from "../schemas/tags.js";
import { MERGE_DAY_ARCHIVES } from "./defaults.js";
import { isCard } from "./describe.js";
import { NightWords } from "./night-words.js";
import { readJson } from "./tables.js";
import { KINDS_PAST_FULL } from "./wire.js";
import type { Store } from "../store/index.js";
import type { SyncTables } from "./tables.js";
import type { ActionId, AnyAction, Ref } from "./types.js";

export type Waits = "unread" | "off";
/** `kept`: for good, and never shared. */
export type Staying = "kept" | Waits | null;

export interface Waiting {
  readonly entries: ReadonlyMap<ActionId, Waits>;
  /** The memories something waits to be said about, cards apart. */
  readonly memories: ReadonlyMap<Ref, Waits>;
}

const WORDLESS: ReadonlySet<string> = new Set(["use", "same", "flag", "support", "remind.told", "night.undone", "archive", "handoff.retire", "supersede.undo"]);
/** The kinds that can say a word of a memory they don't name. */
export const SAYS_UNNAMED: readonly string[] = ["card.save", "card.revise", "tag.merge", "setting", "project.join"];

type Bag = Readonly<Record<string, unknown>>;
const bagOf = (v: unknown): Bag => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Bag) : {});
const texts = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** Said only by what stays? Nothing at all says it: null, as for anything that goes. */
function only(states: readonly Staying[]): Staying {
  if (states.length === 0 || states.includes(null)) return null;
  return states.includes("unread") ? "unread" : states.includes("off") ? "off" : "kept";
}
function any(states: readonly Staying[]): Staying {
  return states.includes("kept") ? "kept" : states.includes("unread") ? "unread" : states.includes("off") ? "off" : null;
}

/** A reason the code doesn't write is somebody's words (`defaults.ts#mergeDayArchive`). */
const wordless = (a: AnyAction): boolean => WORDLESS.has(a.kind) && ((r) => r === undefined || Object.hasOwn(MERGE_DAY_ARCHIVES, String(r)))(bagOf(a.payload)["reason"]);

/** The two tags a `tag.merge` or a "these are not the same" tells of. */
function tagsIn(a: AnyAction): string[] {
  const p = bagOf(a.payload);
  if (a.kind === "tag.merge") return texts([p["alias"], p["tag"]]);
  return a.kind === "setting" && typeof p["key"] === "string" && p["key"].startsWith(NOT_SAME_PREFIX) ? p["key"].slice(NOT_SAME_PREFIX.length).split("|") : [];
}

/** Does an entry say a word that only memories or folders staying here say, without naming one (`SAYS_UNNAMED`)? */
export function saysUnnamed(store: Store, t: SyncTables, a: AnyAction, staying: (id: Ref) => Staying = (id) => store.staying(id)): Staying {
  const p = bagOf(a.payload);
  const tags = tagsIn(a);
  if (tags.length > 0) return any(tags.map((tag) => only(store.memoriesTagged(tag, { archived: true }).map(staying))));
  if (a.kind === "project.join") {
    const folders = t.db.all<{ folder: string }>("SELECT folder FROM sync_folders WHERE address = ?", String(p["address"]));
    return only(folders.map(({ folder }) => ((f) => (f === null ? "unread" : f ? "kept" : null))(store.folderFenced(folder))));
  }
  if (a.kind !== "card.save" && a.kind !== "card.revise") return null;
  const names = texts(p["aliases"]).map((n) => n.toLowerCase());
  const card = typeof p["id"] === "string" ? p["id"] : bagOf(p["memory"])["id"];
  if (names.length === 0 || typeof card !== "string") return null;
  const by = store.memoriesNaming(card, { archived: true }).flatMap((id) => ((r) => (r === undefined ? [] : [{ is: staying(id), text: `${r.title ?? ""}\n${r.body}`.toLowerCase() }]))(store.row(id)));
  return any(names.map((name) => only(by.filter((m) => m.text.includes(name)).map((m) => m.is))));
}

/** What an entry changes or makes: a later one on the same has to come after it. */
function targets(a: AnyAction): string[] {
  const p = bagOf(a.payload);
  return [
    ...a.needs, ...texts([p["id"], bagOf(p["memory"])["id"]]), ...tagsIn(a).map((x) => `tag ${x}`),
    ...(a.kind === "setting" ? [`setting ${String(p["key"])}`] : a.kind === "project.join" ? [`project ${String(p["address"])}`] : a.kind === "page.write" ? ["page"] : []),
  ];
}

interface Row {
  readonly n: number;
  readonly id: ActionId;
  readonly kind: string;
  readonly tried: number | null;
  readonly action: string;
}
const PAGE = 500;

/** `enough`: stop once that many that may go were found, from the oldest on. */
export function waitingNow(store: Store, t: SyncTables, enough = Number.POSITIVE_INFINITY): Waiting {
  const some = t.db.get("SELECT 1 FROM sync_queue WHERE state = 'queued' AND tried_at IS NULL LIMIT 1") !== undefined;
  return some ? store.foldersOnce(() => (store.foldersStay() ? look(store, t, enough) : { entries: new Map(), memories: new Map() })) : { entries: new Map(), memories: new Map() };
}

/**
 * Would this entry wait, for what it says itself? For one that isn't in the queue
 * yet (`merge/queue.ts`). Asked of many: each memory is looked at once.
 */
export function waitsItself(store: Store, t: SyncTables): (a: AnyAction) => Waits | null {
  const asked = new Map<Ref, Staying>();
  const words = new NightWords(store);
  const staying = (id: Ref): Staying => {
    let s = asked.get(id);
    if (s === undefined) {
      const row = store.row(id);
      s = row === undefined ? null : isCard(row) ? only(store.memoriesNaming(id, { archived: true }).map((m) => store.staying(m))) : store.staying(id);
      asked.set(id, s);
    }
    return s;
  };
  return (a) => {
    if (wordless(a) || KINDS_PAST_FULL.has(a.kind)) return null;
    const states = [...new Set([...a.needs, ...a.words])].map(staying);
    states.push(saysUnnamed(store, t, a, staying));
    // A night's short words, and whether the night had one that stays can't be told.
    if (words.of(a).unread) states.push("unread");
    return waits(any(states.filter((s) => s !== "kept")));
  };
}

// For good is no reason to wait: such a one is taken out when it is found (`Store#heldBack`).
const waits = (s: Staying): Waits | null => (s === "kept" ? null : s);

function look(store: Store, t: SyncTables, enough: number): Waiting {
  const entries = new Map<ActionId, Waits>();
  const memories = new Map<Ref, Waits>();
  const own = waitsItself(store, t);
  const nightOf = new Map<string, Waits>();
  const withNights = t.db.get("SELECT 1 FROM sync_queue WHERE state = 'queued' AND tried_at IS NULL AND json_valid(action) AND json_extract(action, '$.night') IS NOT NULL LIMIT 1") !== undefined;
  // Round again while another night is found to have one that waits.
  for (;;) {
    entries.clear();
    memories.clear();
    const behind = new Map<string, Waits>();
    const nights = nightOf.size;
    let go = 0;
    for (let from = 0; withNights || go < enough; ) {
      const rows = t.db.all<Row>("SELECT n, action_id AS id, kind, tried_at AS tried, action FROM sync_queue WHERE state = 'queued' AND n > ? ORDER BY n LIMIT ?", from, PAGE);
      if (rows.length === 0) break;
      from = (rows[rows.length - 1] as Row).n;
      for (const r of rows) {
        const a = r.tried !== null || KINDS_PAST_FULL.has(r.kind) ? null : readJson(r.action);
        const says = a === null ? null : own(a);
        const on = a === null ? [] : targets(a);
        const before = a === null ? [] : [...on, ...texts(bagOf(bagOf(a.payload)["memory"])["subjects"])].flatMap((x) => behind.get(x) ?? []);
        const night = a?.night === undefined ? [] : (nightOf.get(a.night) ?? []);
        const why = a === null ? null : waits(any([says, ...before, ...(typeof night === "string" ? [night] : [])]));
        if (why === null) {
          go += 1;
          continue;
        }
        entries.set(r.id, why);
        for (const x of on) if (behind.get(x) !== "unread") behind.set(x, why);
        if (says !== null) for (const x of on) if (((m) => m !== undefined && !isCard(m))(store.row(x))) memories.set(x, says);
        if (why === "unread" && a?.night !== undefined) nightOf.set(a.night, why);
      }
    }
    if (nightOf.size === nights) return { entries, memories };
  }
}
