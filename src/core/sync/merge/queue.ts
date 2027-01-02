/**
 * THE WHOLE STORE INTO THE QUEUE: when two lived memories first meet, when an
 * account's log starts, and again after that log was reset. The queue is where
 * everything to send already goes, so a cut between here and the log resumes
 * by sending what is left.
 */
import { strayIn } from "../travel.js";
import { noteLeftOut } from "../delete-state.js";
import { heardHere } from "../named.js";
import { isCard } from "../describe.js";
import { envelope, mergeActionId, newActionId } from "../record.js";
import { FOLDERS_UNREAD, ROW, STATE, readJson } from "../tables.js";
import { noteCopy, sentCopy } from "../page-notes.js";
import { waitsItself } from "../waiting.js";
import { noteDreaming, withoutUnfinishedNight } from "../night-unfinished.js";
import { hashText } from "../../store/prose.js";
import { stillOwed } from "./still-owed.js";
import { addedAt, atOnce, readRows, readingRows, renewed, withoutMark } from "./rows.js";
import { Schemas, TWINS_MERGED_KEY, repairBirthKindSubjects } from "../../schemas/index.js";
import type { Store } from "../../store/index.js";
import type { SyncTables } from "../tables.js";
import type { ActionDraft, ActionId, AnyAction, ComputerId, Instant, Ref } from "../types.js";
import type { LeftBehind } from "./rows.js";

export { envelope };

export interface QueuedRows {
  /** Newly in the queue, or put back in it. */
  readonly queued: number;
  readonly left: readonly LeftBehind[];
}

/**
 * Sync must be on. `again`: the log was reset, so what was sent before is
 * queued again under the same ids. Without it, a second call adds only what is
 * new. All of it or none (one transaction), and safe to call twice.
 */
export function queueRows(store: Store, opts: { readonly again?: boolean } = {}): QueuedRows {
  if (store.syncRead((t) => t.on()) !== true) return { queued: 0, left: [] };
  return store.syncStep(() => atOnce(queueingRows(store, opts)));
}

/** One write's length when the rows go in pieces, and the pause after it. A writer that waits tries again every tenth of a second at the latest. */
export const PIECE_MS = 250;
export const PAUSE_MS = 150;

/**
 * THE SAME ON A PERSON'S COMPUTER, WITH THEIR OTHER WINDOWS OPEN: a save there
 * waits for a write here and fails after five seconds (`BUSY_TIMEOUT_MS`), and
 * 50,000 memories took six. So it is written in pieces, and the others get
 * their turn between two (`between`, which throws to stop).
 *
 * EACH ROW IS READ IN THE WRITE THAT QUEUES IT. One deleted before its piece is
 * not read; one deleted after is in the queue, where the delete finds it. CUT
 * SHORT, RUN IT AGAIN, and send nothing until it got to its end: whoever runs it
 * keeps the note that the rows are owed until then.
 */
export async function queueRowsInTurns(store: Store, opts: QueueOptions, between: () => Promise<void>): Promise<QueuedRows> {
  const steps = queueingRows(store, opts);
  for (;;) {
    const r = store.syncStep(() => {
      const until = performance.now() + PIECE_MS;
      let s = steps.next();
      while (s.done !== true && performance.now() < until) s = steps.next();
      return s;
    });
    if (r.done === true) return r.value;
    await between();
  }
}

export interface QueueOptions {
  readonly again?: boolean;
  readonly outOfRecall?: boolean;
  /**
   * Only the rows these waiting entries are of (`rowOf`), as they are now. Each
   * takes the place of what waited for it in the same write; what isn't brought
   * again stays queued until the end, and then goes only for a reason
   * (`still-owed.ts`). So a cut at any moment loses nothing.
   */
  readonly only?: ReadonlySet<string>;
}
/**
 * Which row an entry of the reader's is of, whatever has become of it since. What
 * was said of a memory's place in the core is one: the first word of it told
 * again without the last would put back what somebody took away.
 */
export const rowOf = (id: string): string => whatOf(id).replace(/(?:\.|_u\d+(?:_p\d+)?$).*$/, "").replace(/^(core_.+)_\d+_[0-9a-z]+$/, "$1");

/** Why a row stays that holds for as long as what it came from does. The reader's other reasons may pass, or are asked each time. */
const FOR_ITS_SOURCE: ReadonlySet<string> = new Set(["made-from-what-stays", "made-from-what-is-only-here", "made-from-not-known", "quotes-what-stays", "named-by-what-stays", "named-after-the-home-folder"]);

/**
 * A STORE THAT JOINS MENDS ITS OWN CARDS FIRST, before anything comes or goes.
 * Two repairs run once per store, on the first night otherwise, and there they
 * took others' cards for its own: two of one name that somebody had said are
 * two became one again, and the kind went off every person's card, since who
 * said so is noted only where it was said. Done now, an old store's own are
 * still mended, and the night finds both done.
 */
export function mendBeforeJoining(store: Store): void {
  if (store.observer) return;
  if (store.getMeta(TWINS_MERGED_KEY) === undefined) Schemas.open({ store }).mergeTwinCards(store.livedDay());
  repairBirthKindSubjects(store, true);
}

/**
 * SYNC IS TURNED ON, AND WHAT STAYS HERE IS WRITTEN DOWN IN THE SAME STEP
 * (review, 2027-01-01). The rows are read and sent later, and until then
 * another window may credit, mark or edit a memory from a folder that keeps
 * its own: with nothing written down, that sent it whole. What was made from
 * such memories takes the reader's whole look, done just before, so that no
 * other window waits for it (`lookBefore`). Inside, what stayed then is asked
 * again and written down, and what came since is asked for the first time.
 * Answers what stays, for the person.
 */
export function switchOn(store: Store, seen: Looked | null = lookBefore(store)): readonly LeftBehind[] {
  if (seen === null || store.syncRead((t) => t.on()) === true) return [];
  const { left } = seen;
  store.syncStep((t) => {
    mendBeforeJoining(store);
    t.turnOn();
    noteDreaming(store);
    const cards: Ref[] = [...seen.cards];
    for (const id of seen.stay) store.heldBack(id);
    for (const id of store.list()) {
      if (seen.all.has(id)) continue;
      const row = store.row(id);
      if (row !== undefined && isCard(row)) cards.push(id);
      else store.heldBack(id);
    }
    const at = store.now();
    const made = new Map(left.filter((l) => FOR_ITS_SOURCE.has(l.why) && store.row(l.id) !== undefined).map((l) => [l.id, l.why]));
    for (const id of cards) {
      const whys = store.memoriesNaming(id, { archived: true }).map((m) => t.whyHere(m));
      const all = whys.length > 0 && whys.every((w) => w !== null);
      if (!all && !made.has(id)) continue;
      // One that waits only for the folder settings is let go with them (`settleHeldFolders`).
      t.keepHere(id, whys.includes(FOLDERS_UNREAD) ? FOLDERS_UNREAD : (made.get(id) ?? "named-by-what-stays"), at);
      made.delete(id);
    }
    // While a folder's say can't be read, so can't that of what was made from it: asked again together.
    const unread = t.heldUnread().length > 0;
    for (const [id, why] of made) {
      if (t.travelled(id)) continue;
      t.keepHere(id, unread ? FOLDERS_UNREAD : why, at);
      // Left waiting from when sync was on before.
      if (!unread) t.takeBack(id, at);
    }
  });
  return left;
}

/** What `switchOn` has to know of the whole store, and may find out before it holds anybody up. Null: sync is on already. */
export interface Looked {
  readonly left: readonly LeftBehind[];
  readonly all: ReadonlySet<Ref>;
  readonly cards: readonly Ref[];
  /** What its folder, or what it was made from, keeps here. */
  readonly stay: readonly Ref[];
}
export function lookBefore(store: Store): Looked | null {
  if (store.syncRead((t) => t.on()) === true) return null;
  return store.foldersOnce(() => {
    const { left } = readRows(store, { computer: "cmp_notyet", heldBack: (id) => store.heldBack(id), folderFenced: (f) => store.folderFenced(f) });
    const all = store.list();
    const [cards, stay]: [Ref[], Ref[]] = [[], []];
    for (const id of all) {
      const row = store.row(id);
      if (row !== undefined && isCard(row)) cards.push(id);
      else if (store.heldBack(id) !== null) stay.push(id);
    }
    return { left, all: new Set(all), cards, stay };
  });
}

/** Entries to one transaction. */
const STEP_ROWS = 200;

/**
 * THE SAME IN STEPS, for the online memory: everybody's calls share one thread
 * there, and 17,000 memories held it for ten seconds. Each step that writes is
 * a transaction of its own, and has read what it writes. CUT SHORT, RUN IT AGAIN: the ids are the same, what
 * is in the queue already stays where it is, and the rest goes in behind it, in
 * the same order. Whoever runs it notes that it is done only after the last
 * step, and runs it inside the store's own turn (`rows.ts#readingRows`).
 */
export function* queueingRows(store: Store, opts: QueueOptions = {}): Generator<void, QueuedRows> {
  const computer = store.syncRead((t) => (t.on() ? t.computer() : null)) ?? null;
  if (computer === null) return { queued: 0, left: [] };
  // What only waits has not travelled (`tables.ts#travelled`), so its entries are taken back with it.
  const keep = (id: Ref, why: string): void => store.syncStep((t) => {
    t.keepHere(id, why, store.now());
    t.takeBack(id, store.now());
  });
  noteLeftOut(store);
  let drafts: ActionDraft[] = [];
  const reading = readingRows(store, {
    computer, heldBack: (id) => store.heldBack(id), folderFenced: (f) => store.folderFenced(f), ...(opts.outOfRecall === true ? { outOfRecall: true } : {}), keep,
    take: (read) => {
      const some = opts.only === undefined ? read : read.filter((d) => opts.only?.has(rowOf(d.id as string)) === true);
      if (some.length > 0) drafts.push(...withoutUnfinishedNight(store, some, opts));
    },
  });
  const at = store.now();
  const refused: LeftBehind[] = [];
  let queued = 0;
  // A row another computer's reader sent here, and that hasn't changed since, is in the log already.
  const theirs = new Map<string, { at: Instant; all: boolean }>();
  if (opts.again !== true) for (const r of store.syncRead((t) => t.db.all<{ id: string; at: number; outcome: string }>("SELECT action_id AS id, at, outcome FROM sync_applied WHERE seq IS NOT NULL AND action_id LIKE 'mrg%'")) ?? []) {
    const had = theirs.get(whatOf(r.id));
    const all = r.outcome === ROW;
    if (had === undefined || (all && !had.all) || (all === had.all && r.at > had.at)) theirs.set(whatOf(r.id), { at: r.at, all });
  }
  const theirsStill = (draft: ActionDraft): boolean => {
    const came = theirs.get(whatOf(draft.id as string));
    const of = (draft.payload as { memory?: { id?: string } }).memory?.id;
    // A memory's row, only where it was seen to say everything there was here (`apply.ts#saidAll`), and nothing came since.
    return came !== undefined && (of === undefined || (came.all && addedAt(store, of) <= came.at));
  };
  // The account has this row, and its folder keeps its memories now, or can't be told. Anything new about it is in the queue and
  // waits there; a second copy of the whole row would read as news. It is read again once a folder is set otherwise.
  let waits: ReturnType<typeof waitsItself> | null | undefined;
  let owed = false;
  const again = new Set<string>();
  const one = (tables: SyncTables, draft: ActionDraft): void => {
    if (opts.only !== undefined && !again.has(rowOf(draft.id as string))) {
      again.add(rowOf(draft.id as string));
      withoutGap(tables, () => tables.takeOut(waitingRows(tables, computer, rowOf(draft.id as string)), at));
    }
    if (theirsStill(draft) && !tables.seen(draft.id as string)) return;
    if (opts.again !== true && heardHere(tables, draft)) return;
    const action = envelope(draft, computer, at);
    if (waits === undefined) waits = store.foldersStay() ? waitsItself(store, tables) : null;
    if (waits !== null && waits(action) !== null) {
      owed = true;
      return;
    }
    const stray = strayIn(action.payload);
    // Never sent with a folder's path or a lived day in it. Named, so it is not a silent loss.
    if (stray !== null) refused.push({ id: action.id, why: `must-not-travel:${stray}` });
    else if (tables.enqueue(action, at) || (opts.again === true && putBack(tables, action, at)) || (emptied(tables, action.id) && tables.enqueue({ ...action, id: renewed(action.id, newActionId().slice(4, 12)) }, at))) {
      queued += 1;
      // Kept here once, for a reason that no longer holds: it goes, and what is done to it from now on goes too.
      const sent = (action.payload as { memory?: { id?: string } }).memory?.id;
      if (sent !== undefined) tables.unkeep(sent);
    }
  };
  let read = reading.next();
  for (; ; read = reading.next()) {
    // In the same piece as they were read in: no stop before the last is queued.
    for (let i = 0; i < drafts.length; i += STEP_ROWS) store.syncStep((tables) => drafts.slice(i, i + STEP_ROWS).forEach((d) => one(tables, d)));
    drafts = [];
    if (read.done === true) break;
    yield;
  }
  const { left, pages } = read.value;
  if (opts.only !== undefined) {
    const why = new Set(left.filter((l) => l.why !== "other-side-left").map((l) => l.id));
    const rest = [...opts.only].filter((row) => !again.has(row));
    for (let i = 0; i < rest.length; i += STEP_ROWS) {
      store.syncStep((t) => {
        for (const row of rest.slice(i, i + STEP_ROWS)) {
          const gone = waitingRows(t, computer, row).filter((r) => ((a) => a === null || !stillOwed(store, t, a, why))(readJson(r.action)));
          withoutGap(t, () => t.takeOut(gone, at));
        }
      });
      yield;
    }
  }
  if (pages.size > 0) {
    store.syncStep((t) => {
      // One the log has by its moment isn't sent twice, and an erase may have cut it since: that the others haven't heard.
      const going = new Set(t.notGone(["page.write"]).flatMap((w) => ((b) => (typeof b === "string" ? [hashText(b)] : []))((readJson(w.action)?.payload as { body?: unknown } | null | undefined)?.body)));
      pages.forEach((copy, full) => {
        if (sentCopy(t, full)?.cut !== true || going.has(copy.of)) noteCopy(t, full, copy);
      });
    });
  }
  if (owed) store.syncStep((t) => t.set(STATE.FOLDERS_OWED, JSON.stringify({ folders: store.foldersSet(), again: opts.again === true })));
  return { queued, left: [...left, ...refused] };
}

/** What waits of this computer's own rows, was never tried, and is no part of a night: of one row, or of all. */
export function waitingRows(t: SyncTables, computer: ComputerId, row?: string): { action_id: ActionId; night: null; action: string }[] {
  const id = mergeActionId(computer, row ?? "");
  // By range, which the index has (`+`: not by the one on `state`, which is every row that waits). The next character after every one an id can hold ends it.
  return t.db
    .all<{ action_id: ActionId; night: null; action: string }>(
      "SELECT action_id, NULL AS night, action FROM sync_queue WHERE action_id >= ? AND action_id < ? AND +state = 'queued' AND tried_at IS NULL AND kind NOT IN ('hold', 'release', 'erase') AND json_extract(action, '$.night') IS NULL",
      id, `${id}~`,
    )
    .filter((r) => row === undefined || rowOf(r.action_id) === row);
}
/** Taken out with what takes its place: nothing is owed for it. */
function withoutGap(t: SyncTables, f: () => void): void {
  const gap = t.get(STATE.GAP_SINCE) ?? null;
  f();
  t.set(STATE.GAP_SINCE, gap);
}

/** A merge action's id without whose it is: one row at one revision, whichever computer read it. */
const whatOf = (id: string): string => withoutMark(id.replace(/^mrg_cmp_[A-Za-z0-9-]+_/, ""));

/** This row's entry was emptied by another memory's erase, and nothing since says what it said: under its own id it would never go again. */
function emptied(tables: SyncTables, id: ActionId): boolean {
  // What is sent loses its words here as it goes: only one that had none when it went was emptied.
  const empty = "blanked_at IS NOT NULL AND blanked_at IS NOT sent_at";
  if (tables.db.get(`SELECT 1 FROM sync_queue WHERE action_id = ? AND ${empty}`, id) === undefined) return false;
  const [from, part] = [id.replace(/_p\d+$/, ""), /_p\d+$/.exec(id)?.[0] ?? ""];
  return !tables.db
    .all<{ id: string }>(`SELECT action_id AS id FROM sync_queue WHERE action_id >= ? AND action_id < ? AND NOT (${empty})`, `${from}.r`, `${from}.r~`)
    .some((r) => (/_p\d+$/.exec(r.id)?.[0] ?? "") === part);
}

/** One this computer sent before, to send again: its words left the queue once the old log had it. */
function putBack(tables: SyncTables, a: AnyAction, at: Instant): boolean {
  const { db } = tables;
  if (db.get<{ state: string }>("SELECT state FROM sync_queue WHERE action_id = ?", a.id)?.state !== "sent") return false;
  db.run("DELETE FROM sync_queue WHERE action_id = ?", a.id);
  db.run("DELETE FROM sync_applied WHERE action_id = ? AND outcome = 'own'", a.id);
  return tables.enqueue(a, at);
}
