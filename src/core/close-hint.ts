/**
 * OPEN ITEMS A WRITE LOOKS LIKE IT SETTLES (2026-11-07, SO1 step 1b; decided by
 * the roadmap seat with Mike, lightly held). The night can't close most open
 * items: the proof lives in the session that did the work, and that session
 * never knew the item existed (10-30: sessions only close their own items; of
 * 32 items closed by hand on 11-07, the night's rule closed 0). So when a
 * `remember` or a `session_end` entry is stored, its result lists the open
 * items, from ANY folder, whose subject the entry names — and the writing
 * model, which knows what it just did, decides. Nothing is closed here; there
 * is no precision bar, only a short list.
 *
 * **What matches** (the entry read by its HEADLINE, `interference.ts#headline`):
 *   - `version`: the same version series, the entry saying a version at or
 *     past the item's was DONE (`subjectKeys` / `sameSubject`: "0.3.47
 *     published" over "0.3.46 ready to publish");
 *   - `settles-when`: the item's `settlesWhen` names a version the entry's
 *     done version reaches (the same one included: "0.3.46 published" settles
 *     "settles when 0.3.46 published"), or a pull request the entry says was
 *     merged — read with every version in it, since it is a trigger stated
 *     on purpose;
 *   - `pr`: the entry says `#N merged` (a done verb beside the number,
 *     `prKeys`), and the item's headline names `#N` — an item in the
 *     writer's own project only, since a PR number belongs to one repository.
 *
 * **What is listed:** open items only — flagged `unresolved`, not parked
 * (`self/identity.ts#carriesOpen`), not settled over (`recall/standing.ts#headOf`),
 * never the entry itself or what it updates — at most `SHOWN`, nearest first
 * (fewest patches on, then the newest item). Never a check or a follow-up
 * (`CHECK_ITEM`), a protected row (its close would be refused), nor one whose
 * folder the folder setting has off, paused or observer. Nothing for an entry about the
 * owner, us or me, nor for a plan (`planned`, `proposed`, `asked`): neither is
 * evidence something got done. An item `asked` is listed with a note that only
 * the owner's answer closes it.
 *
 * **The cost:** one read of every open item's head (`Store#openItemHeads`,
 * the `memories_open` index's clause), pure matching, then a parked read and a
 * settled-over walk for the few that matched.
 *
 * **Counted** (no DDL: two event names): each entry that listed any writes
 * `CLOSE_HINT_SHOWN_EVENT` (ref the entry, payload the ids and the ms); a
 * later close of one of those ids through `updates` + `unresolved: false`
 * within `CLOSE_WINDOW_DAYS` lived days writes `CLOSE_HINT_CLOSED_EVENT` (ref
 * the item) — so a CHECK-AFTER read is two `eventCounts` rows: hints shown
 * against closes made.
 */
import { headline, prKeys, sameSubject, subjectKeys } from "./interference.js";
import type { SubjectKeys } from "./interference.js";
import { notCurrent } from "./recall/standing.js";
import { carriesOpen } from "./self/identity.js";
import { projectFolder } from "./self/work.js";
import type { ReadOnlyStore, Store } from "./store/index.js";
import { holdsUntilOf, SETTLES_WHEN_META_KEY } from "./types.js";
import { TUNABLES as REMEMBER_TUNABLES } from "./remember/tunables.js";
import { holdsUntilDate } from "./remember/proposals.js";
import { INTERFERENCE_TUNABLES } from "./interference.js";

/** Working defaults, held lightly (2026-11-07). Read at use. */
export const CLOSE_HINT_TUNABLES = {
  /** The switch. Off: no list, nothing counted. */
  ON: true as boolean,
  /** At most this many items listed beside one entry. */
  SHOWN: 3 as number,
  /** A close counts as following a hint when it lands within this many lived days of it. CAL. */
  CLOSE_WINDOW_DAYS: 7 as number,
};

/** Each entry that listed any (ref: the entry). */
export const CLOSE_HINT_SHOWN_EVENT = "open.close-hint.shown";
/** A close of an item a hint listed, within the window (ref: the item). */
export const CLOSE_HINT_CLOSED_EVENT = "open.close-hint.closed";

/** Entries about these are never read as settling a work item. */
const PERSONAL = new Set(["owner", "us", "me"]);
/** A plan says nothing got done. */
const PLANS = new Set(["planned", "proposed", "asked"]);

export type CloseHintRule = "version" | "settles-when" | "pr";

export interface CloseHint {
  readonly id: string;
  readonly title: string;
  /** The folder that wrote it; absent when none was recorded. */
  readonly folder?: string;
  readonly settlesWhen?: string;
  /** True for an item `asked`: the caller says only the owner's answer closes it. */
  readonly asked?: true;
  readonly rule: CloseHintRule;
  /** What matched: `0.3.46→0.3.47`, `#760`. */
  readonly key: string;
}

export interface CloseHintEntry {
  readonly id: string;
  readonly title: string | null;
  readonly body: string;
  /** Its `about` mark, as stored; null when unmarked. */
  readonly about: string | null;
  /** Its `status`, as sent or stored; null when none. */
  readonly status: string | null;
}

export interface CloseHintOptions {
  /** The lived day (`Store#livedDay`). */
  readonly day: number;
  /** `SelfTunables.OPEN_CARRY_DAYS` and `OPEN_CARRY_GLIMPSE_TOUCH`: the parking rule. */
  readonly carryDays: number;
  readonly glimpses: boolean;
  /** Ids never listed: what the write updates, a dump's siblings, what it closed. */
  readonly exclude?: readonly string[];
  /**
   * The writer's project folders (`self/work.ts#projectFolders`, the join
   * Still open reads): a pull-request number belongs to one repository, so the
   * `pr` rule matches only an item written in one of these. Absent: no `pr`
   * matches (fail closed).
   */
  readonly projectFolders?: ReadonlySet<string>;
  /**
   * The folder setting's fence (`dream/slices.ts#memoryClosedTo`): true for
   * an item whose folder is off, paused or observer, whose title must not
   * reach another folder's result. Absent: none closed.
   */
  readonly closed?: (row: OpenItemHead) => boolean;
}

/** One row of `Store#openItemHeads`. */
export type OpenItemHead = ReturnType<Store["openItemHeads"]>[number];

/**
 * A CHECK OR A FOLLOW-UP, NOT A DEBT A DONE SETTLES (review of #783): a
 * CHECK-AFTER read, a dated check, an experiment's check, a re-read. A merge
 * or a release is when such a read comes due, never its answer.
 */
const CHECK_ITEM = /CHECK-AFTER|\bcheck due\b|\bcheck ~|\bexperiment check\b|\bre-read\b/i;

const TITLE_CHARS = 90;

function short(s: string): string {
  const flat = s.replace(/\s+/g, " ").trim();
  return flat.length <= TITLE_CHARS ? flat : `${flat.slice(0, TITLE_CHARS - 1).trimEnd()}…`;
}

/** The version rule for a trigger stated on purpose: the entry's done version at or past the one it names. */
function reaches(named: SubjectKeys, done: SubjectKeys): { key: string; gap: number } | null {
  let best: { key: string; gap: number } | null = null;
  for (const [series, patch] of named.versions) {
    const theirs = done.versions.get(series);
    if (theirs === undefined || theirs < patch) continue;
    if (best === null || theirs - patch < best.gap) best = { key: `${series}.${patch}→${series}.${theirs}`, gap: theirs - patch };
  }
  return best;
}

/**
 * A TRIGGER STATED ON PURPOSE, MET (the `settles-when` rule; since FL3,
 * 2026-12-16, a rule or fact's `holdsUntil` too): the phrase names a version
 * the entry's done version reaches, or — in the writer's own project only — a
 * pull request the entry says was merged. The nearest match, or null. Pure.
 */
export function triggerMet(phrase: string, done: SubjectKeys, prs: ReadonlySet<number>, ownProject: boolean): { key: string; gap: number } | null {
  const v = triggerVersion(phrase, done);
  return v !== null && v.gap === 0 ? v : (triggerPr(phrase, prs, ownProject) ?? v);
}

/** `triggerMet`'s version half: the nearest version the phrase names that the done version reaches. Pure. */
function triggerVersion(phrase: string, done: SubjectKeys): { key: string; gap: number } | null {
  return done.versions.size > 0 ? reaches(subjectKeys(phrase, "any"), done) : null;
}

/** `triggerMet`'s pull-request half (own project only): the first merged PR the phrase names. Pure. */
function triggerPr(phrase: string, prs: ReadonlySet<number>, ownProject: boolean): { key: string; gap: number } | null {
  if (prs.size === 0 || !ownProject) return null;
  for (const n of prKeys(phrase, "any")) if (prs.has(n)) return { key: `#${String(n)}`, gap: 0 };
  return null;
}

/** Whether a headline says a version or a pull request was done. Pure. */
function namesDone(title: unknown, text: unknown): boolean {
  if (typeof text !== "string") return false;
  const head = headline({ title: typeof title === "string" ? title : null, body: text });
  return subjectKeys(head, "done").versions.size > 0 || prKeys(head, "done").size > 0;
}

/**
 * WHETHER A WRITE COULD LIST ANY, from the words as sent, before any store
 * read: its headline says a version or a pull request was done. False for
 * nearly every write, which then costs nothing. Pure.
 */
export function mayCloseSubject(title: unknown, text: unknown): boolean {
  return CLOSE_HINT_TUNABLES.ON && namesDone(title, text);
}

/** The same, for the holds hint (FL3): its own switch, `remember/tunables.ts#HOLDS_UNTIL`. Pure. */
export function mayEndHolds(title: unknown, text: unknown): boolean {
  return REMEMBER_TUNABLES.HOLDS_UNTIL && namesDone(title, text);
}

/**
 * The open items `entry` looks like it settles, nearest first, at most
 * `SHOWN`. Empty when nothing matches, the switch is off, or the entry is
 * personal or a plan. Reads only; never throws.
 */
export function closeHints(store: Store, entry: CloseHintEntry, opts: CloseHintOptions): CloseHint[] {
  if (!CLOSE_HINT_TUNABLES.ON || CLOSE_HINT_TUNABLES.SHOWN <= 0) return [];
  if (entry.about !== null && PERSONAL.has(entry.about)) return [];
  if (entry.status !== null && PLANS.has(entry.status)) return [];
  try {
    const head = headline({ title: entry.title, body: entry.body });
    const done = subjectKeys(head, "done");
    const prs = prKeys(head, "done");
    if (done.versions.size === 0 && prs.size === 0) return [];
    const exclude = new Set<string>([entry.id, ...(opts.exclude ?? [])]);
    const found: { hint: CloseHint; gap: number; createdAt: number }[] = [];
    for (const r of store.openItemHeads(INTERFERENCE_TUNABLES.HEADLINE_CHARS + 1)) {
      if (exclude.has(r.id)) continue;
      let meta: Record<string, unknown>;
      try {
        meta = JSON.parse(r.meta) as Record<string, unknown>;
      } catch {
        continue;
      }
      if (meta["unresolved"] !== true) continue;
      const raw = meta[SETTLES_WHEN_META_KEY];
      const settles = typeof raw === "string" && raw.trim() !== "" ? raw.trim() : null;
      const itemHead = headline({ title: r.title, body: r.body });
      if (CHECK_ITEM.test(itemHead) || (settles !== null && CHECK_ITEM.test(settles))) continue;
      const ownProject = r.scope !== null && opts.projectFolders?.has(projectFolder(r.scope)) === true;
      let match: { rule: CloseHintRule; key: string; gap: number } | null = null;
      const take = (m: { rule: CloseHintRule; key: string; gap: number }): void => {
        if (match === null || m.gap < match.gap) match = m;
      };
      // The order is the tie-break (first wins on an equal gap): version,
      // settles-when's version, pr, settles-when's pr — as before the matcher
      // was shared (review of #1022, F5).
      if (done.versions.size > 0) {
        const v = sameSubject(subjectKeys(itemHead, "step"), done);
        if (v !== null) take({ rule: "version", key: v.key, gap: v.gap });
      }
      const sv = settles === null ? null : triggerVersion(settles, done);
      if (sv !== null) take({ rule: "settles-when", key: sv.key, gap: sv.gap });
      if (prs.size > 0 && ownProject) {
        for (const n of prKeys(itemHead, "any")) if (prs.has(n)) take({ rule: "pr", key: `#${String(n)}`, gap: 0 });
      }
      const sp = settles === null ? null : triggerPr(settles, prs, ownProject);
      if (sp !== null) take({ rule: "settles-when", key: sp.key, gap: sp.gap });
      if (match === null) continue;
      if (opts.closed?.(r) === true) continue;
      const m = match as { rule: CloseHintRule; key: string; gap: number };
      const folder = r.scope === null ? "" : projectFolder(r.scope);
      found.push({
        hint: {
          id: r.id,
          title: short(itemHead),
          ...(folder === "" ? {} : { folder }),
          ...(settles === null ? {} : { settlesWhen: settles }),
          ...(r.status === "asked" ? { asked: true as const } : {}),
          rule: m.rule,
          key: m.key,
        },
        gap: m.gap,
        createdAt: r.createdAt,
      });
    }
    if (found.length === 0) return [];
    found.sort((a, b) => a.gap - b.gap || b.createdAt - a.createdAt || (a.hint.id < b.hint.id ? 1 : -1));
    // The parked and the settled over, read one at a time, nearest first, only
    // until the list is full (review of #783: a touch read costs ~0.5 ms a row
    // on a real store). An item asked or naming what settles it is never
    // parked (`carriesOpen`), so it needs no touch read at all.
    const out: CloseHint[] = [];
    for (const f of found) {
      if (out.length >= CLOSE_HINT_TUNABLES.SHOWN) break;
      if (f.hint.asked !== true && f.hint.settlesWhen === undefined) {
        const t = store.openThreadTouches({ glimpses: opts.glimpses, at: store.today(), ids: [f.hint.id] })[0];
        if (t !== undefined && !carriesOpen(t, opts.day, opts.carryDays)) continue;
      }
      if (notCurrent(store, f.hint.id)) continue;
      out.push(f.hint);
    }
    return out;
  } catch {
    return [];
  }
}

/** Each entry that listed any rule or fact that may no longer hold (FL3; ref: the entry). */
export const HOLDS_HINT_SHOWN_EVENT = "holds.hint.shown";
/** A revision of one a holds hint listed, within the window (FL3; ref: the rule or fact). */
export const HOLDS_HINT_REVISED_EVENT = "holds.hint.revised";

/** A rule or fact a write says may no longer hold (FL3). */
export interface HoldsHint {
  readonly id: string;
  readonly title: string;
  /** The folder that wrote it; absent when none was recorded. */
  readonly folder?: string;
  readonly holdsUntil: string;
  /** What matched: `0.4.8→0.4.9`, `#1020`. */
  readonly key: string;
}

/**
 * THE RULES AND FACTS A WRITE SAYS MAY NO LONGER HOLD (FL3, 2026-12-16, the
 * fluid-memory proposal's part E, lightly held; switch
 * `remember/tunables.ts#HOLDS_UNTIL`). A memory that is not open may name what
 * it holds until (`meta.holdsUntil`, sent as `settlesWhen`). When a write says
 * the version or pull request it names was done, the very matcher an open
 * item's `settlesWhen` gets (`triggerMet`) lists it, from any folder, nearest
 * first, at most `CLOSE_HINT_TUNABLES.SHOWN`: the writing model decides
 * whether to revise it. Nothing lapses here. The same fences as `closeHints`:
 * none for an entry about owner, us or me or a plan; never the entry, what it
 * revises, a settled-over memory, or one in a folder that is off, paused or
 * observer; a pull request only in the writer's own project. Reads only;
 * never throws.
 */
export function holdsHints(store: Store, entry: CloseHintEntry, opts: CloseHintOptions): HoldsHint[] {
  if (!REMEMBER_TUNABLES.HOLDS_UNTIL || CLOSE_HINT_TUNABLES.SHOWN <= 0) return [];
  if (entry.about !== null && PERSONAL.has(entry.about)) return [];
  if (entry.status !== null && PLANS.has(entry.status)) return [];
  try {
    const head = headline({ title: entry.title, body: entry.body });
    const done = subjectKeys(head, "done");
    const prs = prKeys(head, "done");
    if (done.versions.size === 0 && prs.size === 0) return [];
    const exclude = new Set<string>([entry.id, ...(opts.exclude ?? [])]);
    const found: { hint: HoldsHint; gap: number; createdAt: number }[] = [];
    for (const r of store.holdsUntilHeads(INTERFERENCE_TUNABLES.HEADLINE_CHARS + 1)) {
      if (exclude.has(r.id)) continue;
      let meta: Record<string, unknown>;
      try {
        meta = JSON.parse(r.meta) as Record<string, unknown>;
      } catch {
        continue;
      }
      const holds = holdsUntilOf(meta);
      if (holds === null || meta["unresolved"] === true) continue;
      const ownProject = r.scope !== null && opts.projectFolders?.has(projectFolder(r.scope)) === true;
      const met = triggerMet(holds, done, prs, ownProject);
      if (met === null || opts.closed?.(r) === true) continue;
      const folder = r.scope === null ? "" : projectFolder(r.scope);
      found.push({
        hint: { id: r.id, title: short(headline({ title: r.title, body: r.body })), ...(folder === "" ? {} : { folder }), holdsUntil: holds, key: met.key },
        gap: met.gap,
        createdAt: r.createdAt,
      });
    }
    found.sort((a, b) => a.gap - b.gap || b.createdAt - a.createdAt || (a.hint.id < b.hint.id ? 1 : -1));
    const out: HoldsHint[] = [];
    for (const f of found) {
      if (out.length >= CLOSE_HINT_TUNABLES.SHOWN) break;
      if (notCurrent(store, f.hint.id)) continue;
      out.push(f.hint);
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * WHAT THE NIGHT THINKS MAY HAVE ENDED (FL3, 2026-12-16): a rule or fact
 * whose free-text `holdsUntil` the reflection was offered (`holdsOpen`) and
 * listed in its `close`, because a memory it read shows the condition
 * happened. Nothing changes on the memory: one store meta row keeps
 * `{id: the local date}`, newest `HOLDS_ENDED_MAX`, and recall's fact line says
 * "may have happened". The writer, reading it, revises the rule or not.
 */
export const HOLDS_ENDED_META = "holds.mayHaveEnded";
/** At most this many kept. CAL. */
export const HOLDS_ENDED_MAX = 200;

/** The rules the night marked, by id: the local date it did. Empty when none or unreadable. Never throws. */
export function holdsMayHaveEnded(store: ReadOnlyStore): Map<string, string> {
  try {
    const raw = store.getMeta(HOLDS_ENDED_META);
    if (raw === undefined) return new Map();
    const parsed = JSON.parse(raw) as unknown;
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return new Map();
    return new Map(Object.entries(parsed as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === "string"));
  } catch {
    return new Map();
  }
}

/** Mark these as may have ended on `date` (local), kept beside the earlier marks, newest first, at most `HOLDS_ENDED_MAX`. Never throws; false when nothing was written. */
export function markHoldsMayHaveEnded(store: Store, ids: readonly string[], date: string): boolean {
  if (ids.length === 0) return false;
  try {
    const all = holdsMayHaveEnded(store);
    for (const id of ids) all.set(id, date);
    const kept = [...all.entries()].sort((a, b) => (a[1] < b[1] ? 1 : a[1] > b[1] ? -1 : 0)).slice(0, HOLDS_ENDED_MAX);
    store.setMeta(HOLDS_ENDED_META, JSON.stringify(Object.fromEntries(kept)));
    return true;
  } catch {
    return false;
  }
}

/**
 * A HOLDS-UNTIL THE NIGHT READS (FL3): one a write's hint can't match and no
 * date stands in for — free text ("until Gemini works"). A version or a pull
 * request is the close hint's to read; a date is the reminder's. Pure.
 */
export function holdsForTheNight(phrase: string, today: string): boolean {
  return subjectKeys(phrase, "any").versions.size === 0 && prKeys(phrase, "any").size === 0 && holdsUntilDate(phrase, today) === null;
}

/** One row for an entry that listed any (no row for none). Never throws; false when nothing was written. */
export function noteCloseHintsShown(store: Store, entryId: string, hints: readonly (CloseHint | HoldsHint)[], ms: number, name: string = CLOSE_HINT_SHOWN_EVENT): boolean {
  if (hints.length === 0) return false;
  try {
    return (
      store.appendEvent({
        name,
        day: store.livedDay(),
        ref: entryId,
        payload: { ids: hints.map((h) => h.id), ...(name === CLOSE_HINT_SHOWN_EVENT ? { rules: hints.map((h) => ("rule" in h ? h.rule : "holds-until")) } : { keys: hints.map((h) => h.key) }), ms: Math.round(ms * 100) / 100 },
      }) > 0
    );
  } catch {
    return false;
  }
}

/**
 * A CLOSE THAT FOLLOWED A HINT: when `target` was listed by a hint within
 * `CLOSE_WINDOW_DAYS` lived days, one row naming the entry that listed it and
 * how many lived days later. One bounded read of the hint rows (indexed by
 * name, from the window's first day). Never throws.
 */
export function noteCloseHintTaken(store: Store, target: string, successor: string, kind: "close" | "holds" = "close"): boolean {
  if (kind === "close" ? !CLOSE_HINT_TUNABLES.ON : !REMEMBER_TUNABLES.HOLDS_UNTIL) return false;
  try {
    const day = store.livedDay();
    const shownName = kind === "close" ? CLOSE_HINT_SHOWN_EVENT : HOLDS_HINT_SHOWN_EVENT;
    const rows = store.eventLog({ name: shownName, sinceDay: day - CLOSE_HINT_TUNABLES.CLOSE_WINDOW_DAYS, order: "desc", limit: 1000 });
    for (const row of rows) {
      let ids: unknown = null;
      try {
        ids = (JSON.parse(row.payload ?? "{}") as Record<string, unknown>)["ids"];
      } catch {
        continue;
      }
      if (!Array.isArray(ids) || !ids.includes(target)) continue;
      return (
        store.appendEvent({
          name: kind === "close" ? CLOSE_HINT_CLOSED_EVENT : HOLDS_HINT_REVISED_EVENT,
          day,
          ref: target,
          payload: { entry: row.ref, successor, shownDay: row.day, daysAfter: day - row.day },
        }) > 0
      );
    }
    return false;
  } catch {
    return false;
  }
}
