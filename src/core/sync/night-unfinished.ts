/**
 * NOBODY HEARS HALF A NIGHT, also when a store tells of its rows (builder E,
 * 2027-01-01). A dream writes into the store as it goes, and its entries wait
 * (`night-door.ts`); but the rows are read into the queue again now and then
 * (sync turned on, the account's log begun anew, folder settings that can be
 * read again), and a row doesn't say that the night it is from isn't over.
 *
 * So what an unfinished night did is left out of the rows, and they are read
 * once more when it is over (`NIGHT.OWES`). Of this computer's own by its claim,
 * once that is whole and on its way: what no entry of the night's tells already
 * (its folder's settings couldn't be read then) goes as one more of them, so
 * that the account refuses all of it if another computer has taken the night,
 * and it is taken back with the rest (`nights.ts#lose`).
 *
 * WHICH dream is written down by its id while sync is on (`night-door.ts#noteOpen`), and no clock is asked: a computer
 * may have no round for a week after sync is on again. One nobody finished is taken back once it is given up, as a
 * claimed one is. One given up before sync was on isn't written down: what it did stands, as in a store without sync.
 */
import { DREAM_TUNABLES, nightRunLost, nightRunOf } from "../dream/index.js";
import { needsOf, wordsOf } from "./kinds.js";
import { NIGHT, nightMine, noteOpen, openDreams } from "./night-door.js";
import { STATE, readJson } from "./tables.js";
import type { ActionDraft, CalendarDate, Instant, MemoryAsWritten, Payloads, Ref } from "./types.js";
import type { Store } from "../store/index.js";

/** What one unfinished night did. */
interface Did {
  /** The date it has been claimed for, and is on its way as. Null: nobody is to hear of it yet. */
  readonly goesAs: CalendarDate | null;
  readonly dream: Ref;
  /** Memories it wrote. */
  readonly made: ReadonlySet<Ref>;
  /** Pairs it settled or flagged, and those of them it made. */
  readonly pairs: ReadonlySet<Ref>;
  readonly newPairs: ReadonlySet<Ref>;
  readonly feelings: ReadonlySet<Ref>;
}

/** Is anybody here dreaming it? The headless run until it is given up for lost, or a dream that did something lately. */
export function dreaming(store: Store, dream: Ref | null, since: Instant): boolean {
  const now = store.now();
  const run = nightRunOf(store);
  if (run !== null && run.state === "started" && !nightRunLost(run, now)) return true;
  return lately(store, dream, since);
}

/** Has it done something within the time after which a dream is given up? */
function lately(store: Store, dream: Ref | null, since: Instant): boolean {
  const last = Math.max(since, ...(dream === null ? [] : [store.dream(dream)?.started_at ?? 0, ...store.dreamChanges(dream).map((c) => c.at)]));
  return store.now() - last <= DREAM_TUNABLES.ABANDONED_AFTER_MS;
}

function bag(json: string | null): Readonly<Record<string, unknown>> {
  try {
    return (JSON.parse(json ?? "{}") as Record<string, unknown> | null) ?? {};
  } catch {
    return {};
  }
}

/** Dreams open here without a claim, and whether anybody is still at it. */
function unclaimed(store: Store): { readonly dream: Ref; readonly goesAs: null; readonly going: boolean }[] {
  const mine = nightMine(store)?.dream ?? null;
  return openDreams(store).filter((id) => id !== mine).map((id) => ({ dream: id, goesAs: null, going: dreaming(store, id, store.dream(id)?.started_at ?? 0) }));
}

/**
 * Sync is being turned on: a dream going on at this moment is open from here on. Not an older one nobody finished, also
 * when a nightly run is going that hasn't begun its own yet.
 */
export function noteDreaming(store: Store): void {
  const run = nightRunOf(store);
  const from = run !== null && run.state === "started" && !nightRunLost(run, store.now()) ? run.startedAt : Number.POSITIVE_INFINITY;
  for (const d of store.dreams({ limit: 10 })) if (d.state === "begun" && (d.started_at >= from || lately(store, d.id, d.started_at))) noteOpen(store, d.id);
}

function unfinished(store: Store): Did[] {
  const mine = nightMine(store);
  const open = unclaimed(store);
  const all = [...(mine === null || mine.dream === null ? [] : [{ dream: mine.dream, goesAs: mine.stage === "sent" ? mine.date : null }]), ...open];
  return all.map(({ dream, goesAs }) => didOf(store, dream, goesAs));
}

function didOf(store: Store, dream: Ref, goesAs: CalendarDate | null): Did {
  const [made, pairs, feelings] = [new Set<Ref>(), new Set<Ref>(), new Set<Ref>()];
  for (const c of store.dreamChanges(dream)) {
    const detail = bag(c.detail);
    if ((c.action === "merge" || c.action === "gist" || c.action === "fold") && c.ref !== null) made.add(c.ref);
    if (typeof detail["pair"] === "string") pairs.add(detail["pair"]);
    if (Array.isArray(detail["feelings"])) for (const f of detail["feelings"]) feelings.add(String(f));
  }
  for (const p of store.contradictionsOf([...made]).values()) for (const c of p) pairs.add(c.id);
  const since = store.dream(dream)?.started_at ?? store.now();
  return { goesAs, dream, made, pairs, newPairs: new Set([...pairs].filter((id) => (store.contradiction(id)?.created_at ?? since) >= since)), feelings };
}

/** OF WHAT THE ROWS SAY, WHAT MAY GO NOW (`merge/queue.ts`, for every reading of the rows into the queue). `again`: the log is new. */
export function withoutUnfinishedNight(store: Store, drafts: readonly ActionDraft[], opts: { readonly again?: boolean } = {}): readonly ActionDraft[] {
  const nights = unfinished(store);
  if (nights.length === 0) return drafts;
  let out = drafts;
  let owed = false;
  for (const did of nights) {
    out = out.flatMap((d) => {
      const now = left(store, did, d);
      if (now === null || now.id !== d.id) owed = true;
      return now === null ? [] : [now];
    });
  }
  if (owed) store.syncStep((t) => t.set(NIGHT.OWES, opts.again === true || t.get(NIGHT.OWES) === "again" ? "again" : "new"));
  return out;
}

/** Null: it stays out. */
function left(store: Store, did: Did, d: ActionDraft): ActionDraft | null {
  const its = (told: boolean): ActionDraft | null => (did.goesAs === null || told ? null : { ...d, night: did.goesAs });
  if (d.kind === "night") return d.payload.id === did.dream ? its(toldOf(store, "night", did.dream)) : d;
  // Lived, and kept whatever becomes of the dream; but it says which dream it came after.
  if (d.kind === "reflection") return did.goesAs === null && store.reflection(d.payload.id)?.dream_id === did.dream ? null : d;
  if (d.kind === "flag" && did.newPairs.has(d.payload.pair)) return its(toldOf(store, "flag", d.payload.pair));
  if (d.kind === "settle.undo" && did.pairs.has(d.payload.pair)) return its(false);
  if (d.kind === "settle" && did.pairs.has(d.payload.pair)) return its(toldOf(store, "settle", d.payload.pair));
  if (d.kind === "mark.feelings") {
    const feelings = d.payload.feelings.filter((f) => !did.feelings.has(f.id));
    return feelings.length === d.payload.feelings.length ? d : feelings.length === 0 ? null : { ...d, payload: { ...d.payload, feelings } };
  }
  if (d.kind !== "save" && d.kind !== "card.save") return [...needsOf(d.kind, d.payload as never), ...wordsOf(d.kind, d.payload as never)].some((x) => did.made.has(x)) ? its(false) : d;
  const { memory } = d.payload as { readonly memory: MemoryAsWritten };
  if (did.made.has(memory.id)) return its(toldOf(store, "save", memory.id));
  const feelings = memory.feelings.filter((f) => !did.feelings.has(f.id));
  if (feelings.length === memory.feelings.length) return d;
  // Another row, by its id, than the one that says it with them: that one is still to come (`merge/queue.ts#whatOf`).
  const id = d.id?.replace(/(?=\.m[0-9a-f]{24})/, ".night");
  return { ...d, ...(id === undefined ? {} : { id }), payload: { ...(d.payload as Payloads["save"]), memory: { ...memory, feelings } } } as ActionDraft;
}

/** Has the night an entry of its own for this, still to go or in the log? */
const toldOf = (store: Store, kind: string, id: Ref): boolean =>
  store.syncRead((t) => t.db.get("SELECT 1 FROM sync_queue WHERE kind = ? AND (state IN ('queued', 'night') OR (state = 'sent' AND seq IS NOT NULL)) AND instr(action, ?) > 0", kind, JSON.stringify(id)) !== undefined) === true;

/**
 * SYNC WAS TURNED OFF IN THE MIDDLE OF A DREAM AND IS ON AGAIN: its claim was let go, and what it had done so far is in
 * the queue as ordinary changes (`tables.ts#turnOff`). Out of it again, before anything is sent; the rows tell of it later.
 * Answers the dreams that were given up meanwhile: to be taken back (`nights.ts`).
 */
export function nothingHalfDreamed(store: Store): readonly Ref[] {
  const nights = unclaimed(store);
  if (nights.length === 0) return [];
  const all = nights.map((n) => didOf(store, n.dream, null));
  store.syncStep((t) => {
    const of = t.db.all<{ action_id: string; action: string }>("SELECT action_id, action FROM sync_queue WHERE state = 'queued' AND tried_at IS NULL AND kind NOT IN ('hold', 'release', 'erase')").filter((r) => {
      const a = readJson(r.action) as ActionDraft | null;
      return a !== null && all.some((did) => left(store, did, a) !== a);
    });
    if (of.length === 0) return;
    t.takeOut(of.map((r) => ({ action_id: r.action_id, night: null })), store.now());
    if (t.get(NIGHT.OWES) === undefined) t.set(NIGHT.OWES, "new");
  });
  return nights.filter((n) => !n.going).map((n) => n.dream);
}

/** The night it waited for is over: the rows are owed again. First in a round (`nights.ts#nightsBefore`), before they are read. */
export function rowsAfterNight(store: Store): void {
  const why = store.syncRead((t) => t.get(NIGHT.OWES));
  if (why == null || unfinished(store).length > 0) return;
  store.syncStep((t) => {
    if (t.get(STATE.ROWS_OWED) !== "again") t.set(STATE.ROWS_OWED, why);
    t.set(NIGHT.OWES, null);
  });
}
