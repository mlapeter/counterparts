/**
 * "TODAY" on the home tab (2026-09-28, home round 4 — a try, judged when seen):
 * a few plain lines about MEMORY, newest first, each a link to where that
 * memory lives. It replaced the live activity feed, which spoke in event codes,
 * bytes and file paths — the plumbing is still on the flow tab.
 *
 * What a line can be, and where it goes:
 *   - a memory written that day → its words, opening its memory card;
 *   - a memory that became core → "“…” became part of who I am", the Self tab;
 *   - that day's dream → "Dreamed" (its title stays on the Self tab: DB7), the Self tab's dream journal;
 *   - memories let go at the floor → the memories list's archived view.
 * More written than fit is one "and N more" line to the memories list.
 *
 * ANOTHER FOLDER'S WORDS STAY THERE (DB7, 2026-12-09; `fence.ts`): a memory
 * written in a folder, whatever its mark, is never a line in its own words or
 * title. Those of the day are one line per folder, "N written in
 * <folder>", to the memories list (it has no folder filter); one that became
 * core is "N from <folder> became part of who I am"; one let go alone is "Let
 * go of a memory that had faded". The dream line is plain "Dreamed".
 *
 * Every line is read from the store's own tables (the rows' `birth_day`, the
 * `core_events` promotions, the dreams, the `memory.pruned` records); nothing
 * carries an event name, a byte count or a path, and no link opens a raw
 * record. When today holds nothing, the most recent lived day that does is
 * shown instead, and the view says which.
 *
 * Read-only, like everything in this directory.
 */
import { isJournal } from "../../../../core/sleep/index.js";
import type { DashboardSource } from "../../source.js";
import { reveal } from "../reveal.js";
import type { Revealed } from "../reveal.js";
import type { MemoryRow } from "../../../../core/store/index.js";
import { isChapterMemory } from "./memory-words.js";
import { isTold } from "../../../../core/told.js";
import { localDate } from "../../../../core/time.js";
import { fencedFolder, fencedMemory, folderWords } from "./fence.js";

/** At most this many lines, the "and N more" line included. */
export const TODAY_LINES = 6;
/** How far back the fallback looks for a day with something in it. */
export const TODAY_LOOKBACK = 30;

/** Where a line goes: a memory's card, or a place in the dashboard (a hash route). */
export type TodayLink = { readonly memory: string } | { readonly hash: string };

export interface TodayLine {
  readonly kind: "written" | "folder" | "core" | "dream" | "let-go" | "more";
  /** The words, ready to show. For "written" and "core", the memory's own words, or for a memory
   *  another folder keeps (`fence.ts`) only how many and the folder's name; "folder" is that count. */
  readonly text: string;
  readonly to: TodayLink;
}

export interface TodayView {
  /** The lived day the lines are about. */
  readonly day: number;
  /** "Today", "Yesterday" or "Day N": which day that is, in words. */
  readonly label: string;
  /** True when today was empty and an earlier day is shown. */
  readonly fallback: boolean;
  readonly lines: readonly TodayLine[];
  /** Memories written on TODAY (not the fallback day) — the headline's "N new today". */
  readonly newToday: number;
}

interface Dated {
  readonly line: TodayLine;
  /** For newest-first: a wall-clock instant where the store has one. */
  readonly at: number;
}

/**
 * Is this row a memory "written" in the sense this file counts: live prose, not the journal, not its chapters,
 * not a starter note (S1: told at birth, not written that day), not on a hold (HD1: a memory deleted in a chat is
 * whole and unarchived, and hidden like a removal). The caller has already left out archived rows.
 * Shared with `overview.ts#homeView`, which walks the rows once for its count and this.
 */
export function isWritten(row: MemoryRow | undefined, id: string, denied: ReadonlySet<string>): row is MemoryRow {
  return row !== undefined && !denied.has(id) && row.type === "memory" && !isJournal(row) && !isChapterMemory(row) && !isTold(row);
}

/**
 * NEW TODAY IS WRITTEN TODAY, ON THE CALENDAR (MV1, 2026-12-14): a written memory (`isWritten`) whose own write
 * instant (`created_at`) falls on the store's today, in its zone. It was "born on the current lived day", but the
 * lived day (`Store#livedDay`) moves only when a boundary advances the clock, so on a day nothing has run yet it is
 * still the last day of use, maybe weeks back: a memory moved in from a computer (UP1) said "5 new today" for the
 * five it wrote on its last day there. A moved-in row keeps its own instant, so it is never today's; a memory
 * written today before the clock moved, or in a session that crossed midnight, is.
 */
export function writtenToday(store: Pick<DashboardSource["store"], "today" | "zone">, row: MemoryRow, today: string = store.today()): boolean {
  return typeof row.created_at === "number" && localDate(row.created_at, store.zone()) === today;
}

/** How many of these written memories were written today (`writtenToday`), whatever lived day they were born on. */
export function newTodayIn(store: Pick<DashboardSource["store"], "today" | "zone">, written: WrittenByDay): number {
  const today = store.today();
  let n = 0;
  for (const list of written.values()) for (const m of list) if (writtenToday(store, m.row, today)) n += 1;
  return n;
}

/**
 * THE HOME'S COUNT, ROW BY ROW (MV1): what `overview.ts#homeView` counts as a memory ("Claude remembers N things"),
 * by census's rules: a memory on a hold is left out, the journal is not a memory, and a starter note is counted
 * apart (S1). People, project and topic cards are counted, as the Memories page's count is. One rule for the home
 * and for the move-in's "N memories moved in" (`hosted/src/move-in.ts`), so the two numbers are the same.
 */
export function homeTally(row: MemoryRow | undefined, id: string, told: ReadonlySet<string>, denied: ReadonlySet<string>): "counted" | "starter" | null {
  if (denied.has(id) || row === undefined || isJournal(row)) return null;
  return told.has(id) ? "starter" : "counted";
}

/** How many memories the home counts (`homeTally`), over a store's live rows. */
export function homeCount(store: Pick<DashboardSource["store"], "list" | "row" | "toldIds" | "deniedIds">): number {
  const told = new Set(store.toldIds());
  const denied = new Set(store.deniedIds());
  let n = 0;
  for (const id of store.list({ archived: false })) if (homeTally(store.row(id), id, told, denied) === "counted") n += 1;
  return n;
}

/** Memories written by lived day, from a day on (`isWritten`). */
export type WrittenByDay = Map<number, { id: string; at: number; row: MemoryRow }[]>;

/** Add one written memory to its day. */
export function addWritten(out: WrittenByDay, row: MemoryRow, id: string): void {
  const list = out.get(row.birth_day) ?? [];
  list.push({ id, at: typeof row.created_at === "number" ? row.created_at : 0, row });
  out.set(row.birth_day, list);
}

/** Memories written on a lived day: live, prose memories, not the journal and not its chapters. */
function writtenOn(src: DashboardSource, from: number): WrittenByDay {
  const out: WrittenByDay = new Map();
  const denied = new Set(src.store.deniedIds());
  for (const id of src.store.list({ archived: false })) {
    const row = src.store.row(id);
    if (!isWritten(row, id, denied) || row.birth_day < from) continue;
    addWritten(out, row, id);
  }
  return out;
}

/** The words for a memory on a line: its title where it has one (as the
 *  memories list and its card lead with), else its own words. */
function words(src: DashboardSource, id: string, r: Revealed = reveal(src.store, id, 90)): { text: string } {
  // Only a PRESENT memory's title: a held one resolves to its head with the
  // words withheld, and its row still carries the title (HD1).
  const title = !r.present || r.headId === null ? null : (src.store.row(r.headId)?.title ?? "").trim();
  return { text: title || wordEnd(r.text ?? r.label) };
}

/** A clipped text ends at a whole word ("…the cheapest…", never "…whethe…"). */
export function wordEnd(text: string): string {
  if (!text.endsWith("…")) return text;
  const cut = text.slice(0, -1).replace(/\s+\S*$/, "").replace(/[\s,;:—-]+$/, "");
  return cut.length > 0 ? `${cut}…` : text;
}

/** How many of the newest memories the hosted home lists under its count (WARM3). */
export const NEWEST_LINES = 3;

/**
 * The newest memories ever written (WARM3, the hosted home's "Claude remembers N things about you"): the same
 * memories "Today" counts as written (live prose, not the journal, its chapters, a starter note or one on a
 * hold), newest first, each with the words a line shows and its id for its card. Not bounded to a day.
 *
 * EACH THREAD ONCE, ITS CURRENT VERSION (WARM3b): a memory a newer one changed (a settled pair, `changed`) stays
 * live, faded, as the earlier one, and a dream merge's originals stay live beside the merged memory: the newer
 * holds, so the one it holds over isn't listed. Two ids that resolve to one memory are listed once, by that
 * memory's id. The list fills to `n` from the rest, newest first. `written` is the caller's walk, when it has
 * made one (`overview.ts#homeView`).
 *
 * A memory another folder keeps (`fence.ts`, DB7) is passed over: this list is its words, and those stay in
 * their folder. The list fills from the rest.
 */
export function newestWritten(src: DashboardSource, n = NEWEST_LINES, written: WrittenByDay = writtenOn(src, 0)): { id: string; text: string }[] {
  const all = [...written.values()].flat().sort((a, b) => b.at - a.at || (a.id < b.id ? 1 : -1));
  const out: { id: string; text: string }[] = [];
  const heads = new Set<string>();
  const denied = all.length === 0 ? new Set<string>() : new Set(src.store.deniedIds());
  for (const m of all) {
    if (out.length >= n) break;
    // The row's own folder first (no walk), then its head's from the one reveal the line needs anyway.
    if (fencedFolder(src.store, m.row) !== null) continue;
    if (heldOver(src, m.id, denied)) continue;
    const r = reveal(src.store, m.id, 90);
    const head = r.present && r.headId !== null ? r.headId : m.id;
    if (head !== m.id && fencedFolder(src.store, src.store.row(head)) !== null) continue;
    if (heads.has(head)) continue;
    heads.add(head);
    out.push({ id: head, text: words(src, m.id, r).text });
  }
  return out;
}

/** A newer memory holds over this one (a settled pair, `changed` or a merge), and that newer one is still a memory
 *  this list would show: live, not on a hold (HD1), written prose (`isWritten`). Else this one is the thread's
 *  current version again, and is listed. */
function heldOver(src: DashboardSource, id: string, denied: ReadonlySet<string>): boolean {
  const pairs = src.store.contradictionsOf([id]).get(id) ?? [];
  return pairs.some((p) => {
    if (p.state !== "settled" || p.over !== id || p.holds === null || p.holds === id) return false;
    const holder = src.store.row(p.holds);
    // Erased since: what it had changed is not current again.
    if (holder !== undefined && p.via === null && holder.archived === 1 && holder.body === "" && holder.content_hash === "") return true;
    return holder !== undefined && holder.archived !== 1 && isWritten(holder, p.holds, denied);
  });
}

export function todayView(src: DashboardSource): TodayView {
  const store = src.store;
  const today = store.livedDay();
  const from = Math.max(0, today - TODAY_LOOKBACK);
  const written = writtenOn(src, from);
  const promoted = store.coreEvents({ action: "promoted", limit: 200 }).filter((e) => e.day >= from);
  const dreams = store.dreams({ limit: 40 }).filter((d) => d.state === "journaled" && d.day >= from);
  const pruned = store.eventLog({ name: "memory.pruned", sinceDay: from, order: "desc", limit: 2000 });
  // Which folder keeps each memory (DB7, `fence.ts`), read once, only for the days looked at (a polled read).
  const fences = new Map<string, string | null>();
  const fenceOf = (id: string): string | null => {
    if (!fences.has(id)) fences.set(id, fencedMemory(store, id));
    return fences.get(id) ?? null;
  };
  // The folders the shown day names, so two of one name are told apart by their paths (`placeWords`). Set
  // once the day is chosen; the search for a day with something in it only counts lines.
  let among = new Set<string>();

  const specialsOn = (day: number): Dated[] => {
    const out: Dated[] = [];
    const coreBy = new Map<string, { n: number; at: number }>();
    for (const e of promoted) {
      if (e.day !== day) continue;
      const folder = fenceOf(e.memory_id);
      if (folder !== null) {
        const g = coreBy.get(folder) ?? { n: 0, at: 0 };
        coreBy.set(folder, { n: g.n + 1, at: Math.max(g.at, e.at) });
        continue;
      }
      const w = words(src, e.memory_id);
      out.push({
        line: {
          kind: "core",
          text: `“${w.text}” became part of who I am`,
          to: { hash: "self/settling" },
        },
        at: e.at,
      });
    }
    for (const [folder, g] of coreBy) {
      out.push({
        line: { kind: "core", text: `${g.n} from ${folderWords(folder, among)} became part of who I am`, to: { hash: "self/settling" } },
        at: g.at,
      });
    }
    const dream = dreams.find((d) => d.day === day);
    if (dream !== undefined) {
      // Plain "Dreamed" (DB7): a dream's title can carry another folder's names, and Home is the window people
      // post. The title is one click away, in the Self tab's dream journal.
      out.push({
        line: { kind: "dream", text: "Dreamed", to: { hash: "self/dreams" } },
        at: dream.finished_at ?? dream.started_at,
      });
    }
    const gone = pruned.filter((e) => e.day === day);
    if (gone.length > 0) {
      // One from another folder is told without its words (DB7): "Let go of a memory that had faded".
      const one = gone.length === 1 ? gone[0]!.ref : null;
      const w = one !== null && fenceOf(one) === null ? words(src, one) : null;
      out.push({
        line: {
          kind: "let-go",
          text: gone.length > 1
            ? `Let go of ${gone.length} memories that had faded`
            : w !== null && w.text
              ? `Let go of “${w.text}” — it had faded`
              : "Let go of a memory that had faded",
          to: { hash: "memories?state=archived" },
        },
        at: gone[0]!.at,
      });
    }
    return out;
  };

  // Today, or else the newest lived day with anything in it.
  let day = today;
  let specials = specialsOn(today);
  let mine = written.get(today) ?? [];
  if (specials.length === 0 && mine.length === 0) {
    for (let d = today - 1; d >= from; d--) {
      const s = specialsOn(d);
      const w = written.get(d) ?? [];
      if (s.length > 0 || w.length > 0) {
        day = d;
        specials = s;
        mine = w;
        break;
      }
    }
  }

  among = new Set(
    [...mine.map((m) => m.id), ...promoted.filter((e) => e.day === day).map((e) => e.memory_id)]
      .map(fenceOf)
      .filter((f): f is string => f !== null),
  );
  if (among.size > 1) specials = specialsOn(day);

  // The rare lines always stay; written memories fill what is left, newest first: one line each, or
  // for those another folder keeps (DB7), one line per folder at its newest, "N written in <folder>".
  const fills: { at: number; n: number; make: () => TodayLine; id: string }[] = [];
  const byFolder = new Map<string, { n: number; at: number }>();
  for (const m of mine) {
    const folder = fenceOf(m.id);
    if (folder === null) {
      fills.push({ at: m.at, n: 1, id: m.id, make: () => ({ kind: "written", text: words(src, m.id).text, to: { memory: m.id } }) });
      continue;
    }
    const g = byFolder.get(folder) ?? { n: 0, at: 0 };
    byFolder.set(folder, { n: g.n + 1, at: Math.max(g.at, m.at) });
  }
  for (const [folder, g] of byFolder) {
    fills.push({ at: g.at, n: g.n, id: folder, make: () => ({ kind: "folder", text: `${g.n} written in ${folderWords(folder, among)}`, to: { hash: "memories?state=live" } }) });
  }
  const newestFirst = fills.sort((a, b) => b.at - a.at || (a.id < b.id ? 1 : -1));
  const room = Math.max(0, TODAY_LINES - specials.length - (newestFirst.length > TODAY_LINES - specials.length ? 1 : 0));
  const kept = newestFirst.slice(0, room);
  const shown: Dated[] = kept.map((f) => ({ line: f.make(), at: f.at }));
  const lines = [...specials, ...shown].sort((a, b) => b.at - a.at).map((d) => d.line);
  const rest = mine.length - kept.reduce((sum, f) => sum + f.n, 0);
  if (rest > 0) {
    lines.push({ kind: "more", text: `and ${rest} more`, to: { hash: "memories?state=live" } });
  }

  return {
    day,
    label: day === today ? "Today" : day === today - 1 ? "Yesterday" : `Day ${day}`,
    fallback: day !== today,
    lines,
    newToday: newTodayIn(store, written),
  };
}
