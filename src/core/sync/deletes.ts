/**
 * DELETES BETWEEN A PERSON'S COMPUTERS (builder E, 2027-01-01; CONTRACT §6).
 *
 * WHAT EACH COMPUTER DOES. A delete hides the memory on all of them as soon as
 * they hear of it, and each erases its own copy through its own removal
 * (the console's own), 24 hours after the FIRST ask or when another
 * says it has erased it. Each counts those hours on its own clock, from when it
 * heard, and the account from when it took the delete (`delete-state.ts#countsFrom`). An `erase` is recorded with the words going, never
 * before, so it is always final.
 *
 * AN UNDO AND AN ERASE THAT MISSED EACH OTHER (the coordinator's ruling,
 * 2027-01-01): an undo the account took in time wins over an erase of that same
 * delete, wherever that erase ran. The computer that erased it takes the memory
 * back out of the account's log (`bringBack`). Every other erase stands.
 *
 * NOBODY IS TOLD "RELEASED" BEFORE IT IS TRUE: an undo another computer may
 * have to hear of is queued, and the memory stays hidden here until the
 * account has answered (`settleDeletes`). Too late there: it stays deleted,
 * and the person hears that.
 *
 * Nothing here erases: what may is pinned by `test/cli.test.ts`, so an erase
 * that arrives only hides, marks, and empties what sync itself keeps.
 */
import { isStandNews, standLine } from "./stand-news.js";
import { applyIncoming } from "./apply.js";
import { asNamed, asSaid, partNamed, partOf, rowNamed } from "./delete-keys.js";
import type { Wording } from "./delete-keys.js";
import { ALONE_MS, DELETE_KEY, ELSEWHERE, ELSEWHERE_FOR_GOOD, ERASED_ELSEWHERE, HELD_ERASE_WHY, HOLD_WHY, LIKE, LIKE_MAYBE, UNNAMED, WITH, addAsk, askedAs, asksOf, calledElsewhere, dropAsks, eraseDrafts, forgetWords, heardAt, holdDraftsSince, keysUnder, leftOut, likeOf, momentFor, namesOf, owesFiles, neverSay, onAccount, sentState, stayHidden, toldHere, noteUndoTaken, undoTaken } from "./delete-state.js";
import { stampsOf } from "./handlers/land.js";
import { ONLY_HERE } from "./made-from.js";
import { cutUnsent, emptyPages, emptyQuoted, landWaiting, likeThese, sendAfter, writtenUnsent } from "./quoted.js";
import { bagOf } from "./merge/rows.js";
import { recorderOver } from "./record.js";
import { introduce } from "./starters.js";
import { forgetOwedItems } from "../counterpart-wake-shape.js";
import { heldCopies, placeHold, readUndo, releaseTogether, saidElsewhere, undoneBy, wordsAgain } from "../removal-hold.js";
import { markWakeBehind } from "../self/behind.js";
import { clearStaleWake } from "../self/index.js";
import { cutTitles, restoreTitles } from "../self/deleted-titles.js";
import { dropMentions, findMentions, recordMentions } from "../self/mentions.js";
import { isSelfPageRow, readSelfPage } from "../self/page.js";
import { daySummaries } from "../self/writer.js";
import { SAME_SAID, otherWordsOf } from "../store/joined-copies.js";
import type { Outcome } from "./apply.js";
import type { AccountLog, LogEntry } from "./log.js";
import type { Undone } from "./delete-state.js";
import type { SyncTables } from "./tables.js";
import type { Action, ActionDraft, AnyAction, Instant, MemoryAsWritten, Payloads, Ref } from "./types.js";
import { SETTLES_WHEN_META_KEY } from "../types.js";
import { rowsSaying, unknownSaidIn } from "../store/night-quotes.js";
import { REMOVAL_HOLD_MS } from "../store/index.js";
import type { Store } from "../store/index.js";

// ── what goes with a delete, and comes back with its undo ───────────────────

/**
 * What the delete's own door does beside the hold (`mcp/server.ts#removeOutcome`), for one that came from another
 * computer: the sentences about it leave the wake, and its title comes off what was named after it. Returns the
 * journal chapters that tell of it.
 */
function hideAround(store: Store, id: Ref): Ref[] {
  const doc = store.heldProse(id);
  let chapters: Ref[] = [];
  try {
    const found = findMentions(store, id, doc === null ? null : { title: doc.title ?? null, body: doc.body }, readSelfPage(store), daySummaries(store, { unhidden: true }));
    recordMentions(store, id, found, store.now());
    chapters = found.chapters.map((c) => c.id);
  } catch {
    /* the memory is hidden all the same */
  }
  cutTitles(store, id, doc);
  forgetOwedItems(store);
  markWakeBehind(store, "removal");
  return chapters;
}

function showAround(store: Store, ids: readonly Ref[]): void {
  for (const id of ids) {
    dropMentions(store, id, store.now());
    restoreTitles(store, id);
  }
  markWakeBehind(store, "removal");
}

const DONE = { is: "already" } as const;
/** Being erased here at this moment: asked again once it is. */
const LATER = { is: "waiting", reason: "on-a-delete" } as const;

/** Record what came of another computer's action and is this one's to tell: while one is applied, a door records nothing. */
function tell(store: Store, tables: SyncTables, drafts: readonly ActionDraft[]): void {
  const recorder = recorderOver(tables, () => store.now());
  for (const d of drafts) {
    for (const first of introduce(store, tables, d)) if (recorder.record(first.draft) !== null) first.sent();
    recorder.record(d);
  }
}

// ── what arrives ────────────────────────────────────────────────────────────

/** An undo answered here is told of a delete that turns up later, for this long. */
const NEWS_AFTER_MS = 2 * REMOVAL_HOLD_MS;

/**
 * A delete made on another computer. One for a memory that isn't here bars its id. One that was caused by a delete whose
 * undo has come already is undone with it: what one computer's copies and nights made goes with the delete, and comes
 * back with it, in whatever order the two are heard.
 */
export function takeHold(store: Store, tables: SyncTables, p: Payloads["hold"], receivedAt: Instant | null, action: string): Outcome {
  const out = hideIt(store, tables, p, receivedAt, action);
  clearStaleWake(store);
  return out;
}

function hideIt(store: Store, tables: SyncTables, p: Payloads["hold"], receivedAt: Instant | null, action: string): Outcome {
  const id = tables.here(p.id);
  if (store.isErased(id)) return DONE;
  const asks = asksOf(store, id);
  if (asks.undone.has(p.heldAt)) return DONE;
  noteNamed(tables, id, p);
  if (asks.standing.includes(p.heldAt)) return DONE;
  // Hidden here only for a likeness, and now deleted: that delete's own 24 hours are what counts.
  if (likeOf(store, id) !== null) dropAsks(store, id, asks.standing);
  const now = store.holdState(id);
  if (now !== null && now.claims > 0) return LATER;
  const row = store.row(id);
  if (row !== undefined && isSelfPageRow(store, id)) return { is: "aside", reason: "is-the-self-page", retry: false };
  const main = p.with === null ? null : tables.here(p.with);
  if (main !== null && main !== id && asksOf(store, main).undone.has(p.heldAt)) {
    dropAsks(store, id, [p.heldAt]);
    return { is: "applied" };
  }
  const why = main !== null ? `${WITH}${main}` : p.unnamed ? UNNAMED : HOLD_WHY;
  const from = store.removalSeq();
  // The account goes by when it took the delete, which is what an undo is judged by there.
  const at = onAccount(store) ? (receivedAt ?? store.now()) : store.now();
  // Everything that went with it here too: a copy, a fact on a card.
  const heard = (): void => {
    for (const r of store.removalRecord()) if (r.seq > from && r.stage === "held" && r.at === p.heldAt) heardAt(tables, r.memory_id, r.at, at);
  };
  // It goes with one that is here, whose own hold does the rest. With one that never came here, this is the delete.
  const beside = main !== null && store.row(main) !== undefined;
  // Deleted on both, each unheard by the other: one more delete, and the earliest still counts.
  if (beside || row === undefined) addAsk(store, id, p.heldAt, `${why}${ELSEWHERE}`);
  else {
    placeHold(store, id, { at: p.heldAt, actor: "self", why, elsewhere: true });
    holdMade(store, tables, id, p.id, p.heldAt, action);
  }
  heard();
  if (row === undefined) return { is: "applied" };
  // Copies and facts only this computer had joined to it, and its other names: the rest hear of those from here.
  tell(store, tables, holdDraftsSince(store, from, p.id));
  if (now !== null) return { is: "applied" };
  const chapters = hideAround(store, id);
  if (beside) return { is: "applied" };
  lookHere(store, tables, id, p.id, chapters);
  // Its undo was answered here as done, before this delete was heard of: it is hidden again, and the person hears so,
  // however long this computer was away.
  const undid = Number(tables.get(`${DELETE_KEY.UNDID}${id}`) ?? 0);
  if (undid > 0 && (p.heldAt < undid || store.now() - undid < NEWS_AFTER_MS)) tables.clash({ action, what: NEWS.STANDS, stands: id, at: store.now() });
  return { is: "applied" };
}

const HOW = { same: "copy", joined: "copy", "made-from": "gist", source: "gist", earlier: "version", corrected: "version", replaced: "version" } as const;

/** WHAT ELSE SAYS IT, looked for on every computer: each has joined, summed up and told things of its own. Ids, never words. */
function lookHere(store: Store, tables: SyncTables, id: Ref, called: Ref, chapters: readonly Ref[]): void {
  const also = alsoSaid(store, id, chapters);
  if (also.length > 0) tell(store, tables, [{ kind: "delete.found", payload: { id: called, also } }]);
}

function alsoSaid(store: Store, id: Ref, chapters: readonly Ref[]): Payloads["delete.found"]["also"][number][] {
  const taken = undoneBy(store, id).map((u) => u.id).filter((x) => x !== id);
  return [...otherWordsOf(store, id, taken).map((o) => ({ id: o.id, how: store.syncRead((t) => t.whyHere(o.id)) === ONLY_HERE ? ("only-there" as const) : HOW[o.how] })), ...chapters.map((c) => ({ id: c, how: "journal" as const }))];
}

/** The undo of a delete, taken by the account. What this computer told the others went with it, it tells them is back. */
export function takeRelease(store: Store, tables: SyncTables, p: Payloads["release"]): Outcome {
  const id = tables.here(p.id);
  noteUndoTaken(tables, p.id, p.heldAt, store.now());
  const going = undoneBy(store, id).map((u) => ({ id: u.id, asks: u.asks.filter((at) => at === p.heldAt) }));
  const was = undoReached(store, tables, id, new Set([p.heldAt]));
  if (was === "busy") return LATER;
  const told = toldHere(store, going.filter((u) => u.asks.length > 0 && !asksOf(store, u.id).standing.includes(p.heldAt))).filter((x) => x.id !== p.id);
  tell(store, tables, told.map((x) => ({ kind: "release" as const, payload: x })));
  // The account has no rounds that would read its rows again: what was done to these and said to nobody goes now.
  if (onAccount(store)) {
    const left = new Set(leftOut(store, going.map((u) => u.id).filter((x) => store.holdState(x) === null && !store.isErased(x))));
    tell(store, tables, wordsAgain(store, going.filter((u) => left.has(u.id) && u.asks.length > 0)));
  }
  neverSay(tables, going, store.now());
  return { is: was === "known" ? "already" : "applied" };
}

/**
 * AN UNDO THAT COUNTS: of these deletes of one memory. `released`: it is back. `stands`: another delete of it, that the
 * undo didn't know of, still hides it. `back`: this computer had erased it, and it is to be fetched again. `known`:
 * nothing to change. `busy`: it is being erased at this moment.
 */
function undoReached(store: Store, tables: SyncTables, id: Ref, asks: ReadonlySet<Instant>): "released" | "stands" | "back" | "known" | "busy" {
  if (store.isErased(id)) {
    // ONLY an erase at the end of the 24 hours: the owner's at the console is final.
    const dark = store.removalRecord(id).filter((r) => r.stage === "dark").at(-1);
    if (dark?.reason?.startsWith(HELD_ERASE_WHY) !== true) return "known";
    const key = `${DELETE_KEY.BACK}${id}`;
    const undone = new Set([...(JSON.parse(tables.get(key) ?? "[]") as Instant[]), ...asks]);
    tables.set(key, JSON.stringify([...undone]));
    return "back";
  }
  const state = store.holdState(id);
  if (state === null) {
    // Kept, so that an erase of that delete which comes later is known to be undone.
    const { undone } = asksOf(store, id);
    const fresh = [...asks].filter((at) => !undone.has(at));
    if (fresh.length > 0) dropAsks(store, id, fresh);
    return "known";
  }
  if (state.claims > 0) return "busy";
  // An undo of a delete that hasn't come yet, while another stands: kept, so that the one it was for is undone when it comes.
  const known = asksOf(store, id);
  const ahead = [...asks].filter((at) => !known.undone.has(at) && !known.standing.includes(at));
  if (ahead.length > 0) dropAsks(store, id, ahead);
  const going = undoneBy(store, id).map((u) => u.id);
  const out = releaseTogether(store, id, { undoing: asks });
  showAround(store, going.filter((x) => store.holdState(x) === null));
  return out.ok ? "released" : "stands";
}

/** An erase the account took. The words sync keeps of it go now; the memory's own go in this computer's own removal, which the sweep runs next. */
export function takeErase(store: Store, tables: SyncTables, p: Payloads["erase"], at: Instant, action: string, seq: number | null): Outcome {
  const id = tables.here(p.id);
  // For everybody, also who has its words to look by (2027-01-02): a reflection may be tied to it by a link alone, which
  // came here with the memory's id taken out already. Or the memory never came, or was erased here before this.
  const named = (): void => {
    const all = asNamed(p);
    if (all.length > 0) tables.set(`${DELETE_KEY.ROWS}${id}`, [...new Set([...(tables.get(`${DELETE_KEY.ROWS}${id}`)?.split(" ") ?? []), ...all])].join(" "));
  };
  tables.set(`${DELETE_KEY.UNHEARD}${id}`, null);
  if (store.isErased(id)) {
    named();
    // Erased here by its own clock, and another says now which rows say it.
    if (tables.get(`${DELETE_KEY.ROWS}${id}`) !== undefined) owesHanging(tables, id);
    return DONE;
  }
  // Undone in time, and erased by a computer that hadn't heard.
  if (p.heldAt !== null && asksOf(store, askedAs(store, id)).undone.has(p.heldAt)) {
    onlyHere(store, tables, id, p.id, p.heldAt, action, seq);
    return DONE;
  }
  const row = store.row(id);
  if (row !== undefined && isSelfPageRow(store, id)) return { is: "aside", reason: "is-the-self-page", retry: false };
  named();
  // What waits here for it says what its erase has to take off others: on it first, then out of what waits.
  if (row !== undefined) landWaiting(store, [id, ...heldCopies(store, id)]);
  dropTakenOver(store, tables, id);
  forgetWords(tables, [...new Set([p.id, ...namesOf(store, id)])], store.now());
  if (row === undefined) {
    barId(store, tables, id, ERASED_ELSEWHERE);
    return { is: "applied" };
  }
  const hold = store.holdState(id);
  if (hold === null) {
    const from = store.removalSeq();
    placeHold(store, id, { at: p.heldAt ?? at, actor: "self", why: HOLD_WHY, elsewhere: true });
    holdMade(store, tables, id, p.id, p.heldAt ?? at, action);
    tell(store, tables, holdDraftsSince(store, from, p.id));
    lookHere(store, tables, id, p.id, hideAround(store, id));
    // Brought back here, and asked to go for good elsewhere, which counts whatever else was said: the person hears so.
    if (p.heldAt === null && tables.get(`${DELETE_KEY.UNDID}${id}`) !== undefined) tables.clash({ action, what: NEWS.LATE, stands: id, at: store.now() });
  }
  sayErased(store, id, p.heldAt === null ? ELSEWHERE_FOR_GOOD : ERASED_ELSEWHERE);
  if (!onAccount(store)) nothingLeaves(store, tables, id);
  clearStaleWake(store);
  return { is: "applied" };
}

/**
 * ERASED EVERYWHERE ELSE, AND BACK HERE: the undo was answered while sync was off, and the account never took it. It was
 * the person's later word, and they were told it is back, so it stays, whole, on this computer alone. It doesn't go out
 * by itself, and neither does what hangs on it: the others were told it is gone. The person hears so once, with the way
 * to have it everywhere.
 */
function onlyHere(store: Store, tables: SyncTables, id: Ref, called: Ref, heldAt: Instant, action: string, seq: number | null): void {
  if (onAccount(store) || store.row(id) === undefined || store.holdState(id) !== null || undoTaken(tables, id, heldAt)) return;
  // They have it by another name, and this erase isn't of that one.
  const other = calledElsewhere(tables, id);
  if (tables.whyHere(id) === ONLY_HERE || (other !== null && other !== called)) return;
  tables.set(`${DELETE_KEY.CALLED}${id}`, null);
  dropTakenOver(store, tables, id);
  tables.keepHere(id, ONLY_HERE, store.now());
  tables.set(`${DELETE_KEY.ALONE}${id}`, `${tables.log() ?? ""} ${String(seq ?? 0)}`);
  tables.takeBack(id, store.now());
  // What went with it, a copy or a fact, is told with it.
  if (tables.get(`${DELETE_KEY.UNDID}${id}`) !== undefined) tables.clash({ action, what: NEWS.ONLY, stands: id, at: store.now() });
}

/**
 * A NEW WORDING SAID BEFORE THIS ERASE WAS HEARD OF, and not sent yet, took over the old title, tags and trigger. Nobody
 * said those of it, and the others have erased them. So it ends as one said afterwards does (`counterpart-deposit.ts`,
 * `staysWithIt`): without them, here and in what waits. A title or tags of its own stay. One that says exactly the same
 * again can't be told from one taken over, and goes too.
 */
function dropTakenOver(store: Store, tables: SyncTables, id: Ref): void {
  const old = store.row(id);
  if (onAccount(store) || old === undefined || old.body === "") return;
  const tags = store.tagsOf(id).map((t) => t.tag);
  const trigger = bagOf(old.meta)[SETTLES_WHEN_META_KEY];
  // An update of that update took them over again.
  const from = new Set<Ref>([id]);
  for (const x of from) {
    for (const m of tables.db.all<{ id: Ref }>("SELECT id FROM memories WHERE body <> '' AND instr(meta, ?) > 0 AND json_extract(meta, '$.updates') = ?", x, x)) {
      const row = store.row(m.id);
      if (row === undefined || from.has(m.id) || store.heldBack(m.id) !== null || store.othersHave(row)) continue;
      from.add(m.id);
      const its = store.tagsOf(m.id).map((t) => t.tag);
      const what = {
        title: row.title !== null && row.title === old.title ? old.title : null,
        tags: tags.every((t) => its.includes(t)) ? tags : [],
        trigger: trigger !== undefined && bagOf(row.meta)[SETTLES_WHEN_META_KEY] === trigger,
      };
      if (what.title === null && what.tags.length === 0 && !what.trigger) continue;
      store.dropTakenOver(m.id, what);
      for (const w of tables.untriedNaming(m.id)) {
        const a = JSON.parse(w.action) as { payload: { memory?: MemoryAsWritten; earlier?: readonly { readonly title?: string | null }[] } | null };
        const p = a.payload;
        if (p?.memory?.id !== m.id) continue;
        const { [SETTLES_WHEN_META_KEY]: _gone, ...meta } = p.memory.meta;
        const memory = {
          ...p.memory,
          title: p.memory.title === what.title ? null : p.memory.title,
          tags: p.memory.tags.filter((t) => !what.tags.includes(t.tag)),
          meta: what.trigger ? meta : p.memory.meta,
        };
        const earlier = p.earlier?.map((v) => (v.title === what.title ? { ...v, title: null } : v));
        tables.db.run("UPDATE sync_queue SET action = ?, rev = rev + 1 WHERE action_id = ?", JSON.stringify({ ...a, payload: { ...p, memory, ...(earlier === undefined ? {} : { earlier }) } }), w.action_id);
      }
    }
  }
}

/** On the record once, whatever a sweep here is doing with it: cut short, that one is taken up again without waiting for anybody. */
function sayErased(store: Store, id: Ref, why: string): void {
  const was = saidElsewhere(store, store.holdState(id));
  if (was === null || (why === ELSEWHERE_FOR_GOOD && was !== why)) store.appendRemovalRecord({ memoryId: id, stage: "erasing", actor: "self", reason: why });
}

/** What a night here made of it goes on the same hold, as an exact copy does; what is only like it is hidden, and asked about. */
function holdMade(store: Store, tables: SyncTables, id: Ref, called: Ref, at: Instant, action: string): void {
  if (onAccount(store)) return;
  const { made, like } = writtenUnsent(store, tables, [id, ...heldCopies(store, id)]);
  for (const x of made) addAsk(store, x, at, `${WITH}${id}${ELSEWHERE}`);
  const sent: Ref[] = [];
  for (const x of like) {
    addAsk(store, x, momentFor(store, x, store.now()), `${LIKE}${id}`);
    if (stayHidden(tables, x, store.now())) sent.push(x);
    tables.clash({ action, what: `${NEWS.LIKE}${x}`, stands: id, other: x, at: store.now() });
  }
  // One of those the others may have: nothing hides it there, so the person who deleted hears of it there.
  if (sent.length > 0) tell(store, tables, [{ kind: "delete.found", payload: { id: called, also: sent.map((x) => ({ id: x, how: "gist" as const })) } }]);
}

/**
 * ERASED EVERYWHERE ELSE, AND THIS COMPUTER IS ABOUT TO SEND (its own sweep comes later, and a night's rounds have none):
 * what it has still to send is emptied of those words now. The account couldn't: it has none of them left to look by.
 */
function nothingLeaves(store: Store, tables: SyncTables, id: Ref): void {
  const along = heldCopies(store, id);
  for (const made of along) {
    const row = store.row(made);
    // What a night made of it goes right after it, not a day later. An exact copy goes in its own erase.
    if (row !== undefined && /"(?:dream|reflection)":/.test(row.meta) && store.holdState(made)?.claims === 0) sayErased(store, made, ERASED_ELSEWHERE);
  }
  const all = [id, ...along];
  forgetWords(tables, along.flatMap((x) => namesOf(store, x)), store.now());
  cutUnsent(store, tables, all);
  const { again, after } = emptyQuoted(store, tables, all, all.flatMap((x) => namesOf(store, x)), { before: true });
  // Sent as they stand once its words are off them too; or, should the delete turn out to be undone, with all the rows.
  sendAfter(tables, id, after);
  if (after.length > 0) tables.set(`${DELETE_KEY.LEFT}${id}`, "1");
  tell(store, tables, again);
}

/**
 * A memory that isn't here, erased: its id is barred, so its words can't come later. It has no row, but what hangs on it
 * may have come (an update's copy of its feelings, a reflection that cites it), and sync may have kept words for it. The
 * sweep chases it as it does any other (`chaseAbsent`, in the cli), folds the files, and says `complete`.
 */
function barId(store: Store, tables: SyncTables, id: Ref, reason: string): void {
  store.appendRemovalRecord({ memoryId: id, stage: "dark", actor: "self", reason });
  owesHanging(tables, id);
}
function owesHanging(tables: SyncTables, id: Ref): void {
  tables.set(`${DELETE_KEY.HANGS}${id}`, "1");
  owesFiles(tables);
}

/** Which wording of its text, or its title, stands here. */
const wordingOf = (store: Store, tables: SyncTables, id: Ref, field: "title" | "body"): Wording =>
  ((s) => (s === undefined ? { at: 0 } : { at: s[0], by: s[1], said: s[2] ?? s[0] }))(stampsOf(store, tables, id)[field]);

/** What an erase here names, with the wording of a text or a title that stood then: a later one is somebody's new words. */
export function namesSaid(store: Store, tables: SyncTables, named: readonly string[]): string[] {
  return named.map((x) => {
    const [id, part] = [rowNamed(x), partNamed(x)];
    if (part?.what === "title") return partOf("title", id, wordingOf(store, tables, id, "title"));
    return part === null && id.startsWith("mem_") ? partOf("text", id, wordingOf(store, tables, id, "body")) : x;
  });
}

/**
 * WHAT ELSE SAYS THESE, for their `erase` to name, and kept for when the rows here are read again. With what was noted
 * before (`noteSaidAlso`): a row that another erase emptied here says nothing any more, and may be whole elsewhere.
 */
export function nameWhatSays(store: Store, id: Ref, says: (text: string) => boolean): string[] {
  const had = (key: string): string[] => store.syncRead((t) => t.get(`${key}${id}`))?.split(" ") ?? [];
  const rows = [...new Set([...(store.syncRead((t) => namesSaid(store, t, rowsSaying(store, id, says))) ?? []), ...had(DELETE_KEY.ALSO), ...had(DELETE_KEY.NAMED)])];
  store.syncStep((t) => {
    if (rows.length > 0) t.set(`${DELETE_KEY.NAMED}${id}`, rows.join(" "));
    t.set(`${DELETE_KEY.ALSO}${id}`, null);
  });
  return rows;
}

/**
 * WHAT A DELETE NAMES ALREADY, where the others never had the memory and may have a row that says it, or get one still
 * from what waits here: this computer may never come back to say its erase, and they have nothing to find it by.
 */
export function namedInHold(store: Store, id: Ref): Pick<Payloads["hold"], "rows" | "parts"> {
  const row = store.row(id);
  if (row === undefined || row.body === "" || store.othersHave(row)) return {};
  return asSaid(store.syncRead((t) => namesSaid(store, t, rowsSaying(store, id, likeThese(store, [id]), { soon: true }))) ?? []);
}
type Named = Readonly<Record<string, readonly string[]>>;
/** By the delete's own moment, so that those of one taken back count for nothing. */
function noteNamed(tables: SyncTables, id: Ref, p: Payloads["hold"]): void {
  const named = asNamed(p);
  if (named.length === 0) return;
  const had = JSON.parse(tables.get(`${DELETE_KEY.HOLDS}${id}`) ?? "{}") as Named;
  tables.set(`${DELETE_KEY.HOLDS}${id}`, JSON.stringify({ ...had, [String(p.heldAt)]: [...new Set([...(had[String(p.heldAt)] ?? []), ...named])] }));
}
/** The memory goes: what its deletes that stand had named is what its erase names. */
function namedByHolds(store: Store, tables: SyncTables, id: Ref): void {
  const was = tables.get(`${DELETE_KEY.HOLDS}${id}`);
  if (was === undefined) return;
  const standing = new Set(asksOf(store, id).standing.map(String));
  const all = Object.entries(JSON.parse(was) as Named).flatMap(([at, named]) => (standing.has(at) ? named : []));
  if (all.length > 0) tables.set(`${DELETE_KEY.ROWS}${id}`, [...new Set([...(tables.get(`${DELETE_KEY.ROWS}${id}`)?.split(" ") ?? []), ...all])].join(" "));
  tables.set(`${DELETE_KEY.HOLDS}${id}`, null);
}

/**
 * ONE ROW MAY SAY TWO MEMORIES, and the delete of one be undone elsewhere. Erased here by its own clock it empties the
 * row, and then nobody here can tell that it said the other: that one's erase would name nothing, and those who never
 * had it keep its words. So right before rows are emptied they are noted, by id and wording, for every other memory they
 * say that the others may not know: one that is hidden, and one that hasn't been sent and may be deleted yet.
 */
export function noteSaidAlso(store: Store, ids: readonly Ref[]): void {
  const rows = new Set((store.syncRead((t) => ids.flatMap((id) => [DELETE_KEY.NAMED, DELETE_KEY.ROWS].flatMap((k) => t.get(`${k}${id}`)?.split(" ") ?? [])).map((x) => t.here(rowNamed(x)))) ?? []));
  if (rows.size === 0) return;
  for (const id of unknownSaidIn(store, rows, new Set(ids))) {
    store.syncStep((t) => {
      const said = namesSaid(store, t, rowsSaying(store, id, likeThese(store, [id])).filter((x) => rows.has(rowNamed(x))));
      const key = `${DELETE_KEY.ALSO}${id}`;
      if (said.length > 0) t.set(key, [...new Set([...(t.get(key)?.split(" ") ?? []), ...said])].join(" "));
    });
  }
  // Those the others have since got look for themselves.
  for (const { ref } of store.syncRead((t) => keysUnder(t, DELETE_KEY.ALSO)) ?? []) {
    const row = store.row(ref);
    if (row === undefined || store.isErased(ref) || (store.holdState(ref) === null && store.othersHave(row))) store.syncStep((t) => t.set(`${DELETE_KEY.ALSO}${ref}`, null));
  }
}

/**
 * WHAT SOMEBODY NAMED, AS IT STANDS HERE, right before the chase goes by it. A text written after the one that was named
 * is no longer that one: what the row said before goes, and the new words stay, on every computer alike. The first
 * wording has no moment that holds everywhere (a clock that ran ahead is held to the account's time by who heard of it
 * at once, and by who reads it later it isn't), so where it was never rewritten it is the one named, or an earlier one. A
 * later wording is known by who wrote it and when by that clock. In doubt the words go.
 */
export function namesHere(store: Store, tables: SyncTables, ids: readonly Ref[]): void {
  for (const id of ids) {
    namedByHolds(store, tables, id);
    const named = tables.get(`${DELETE_KEY.ROWS}${id}`);
    if (named === undefined) continue;
    const out = named.split(" ").flatMap((x) => {
      const [ref, part] = [rowNamed(x), partNamed(x)];
      const row = store.row(tables.here(ref));
      if (part?.at === undefined || row === undefined) return [x];
      const ours = row.id !== ref && store.versions(row.id).every((v) => v.body === row.body && v.title === row.title);
      const since = (field: "title" | "body"): boolean => {
        const w = wordingOf(store, tables, row.id, field);
        return !ours && !(w.by === part.by && w.said === part.said) && w.at! > part.at!;
      };
      if (part.what === "title") return [since("title") ? partOf("before", ref) : partOf("title", ref)];
      return since("body") ? [partOf("before", ref), ...(since("title") ? [] : [partOf("title", ref)])] : [ref];
    });
    tables.set(`${DELETE_KEY.ROWS}${id}`, [...new Set(out)].join(" "));
  }
}

/**
 * THE ROWS SOMEBODY NAMED FOR THESE ARE DONE (`takeErase`), once the chase has gone over them. One that hasn't come yet
 * stays named: it was on its way with the words in it, and is chased when it comes (`namedBefore`).
 */
export function rowsTaken(store: Store, tables: SyncTables, ids: readonly Ref[]): void {
  for (const id of ids) {
    const left = (tables.get(`${DELETE_KEY.ROWS}${id}`) ?? "").split(" ").filter((r) => rowNamed(r).startsWith("mem_") && store.row(tables.here(rowNamed(r))) === undefined);
    tables.set(`${DELETE_KEY.ROWS}${id}`, left.length === 0 ? null : left.join(" "));
  }
}

/** A memory has come that an erase named before it did: what it says of the erased one goes at the next sweep. */
export function namedBefore(store: Store, tables: SyncTables, id: Ref): void {
  const here = tables.here(id);
  for (const { ref, value } of keysUnder(tables, DELETE_KEY.ROWS)) if (value.split(" ").some((r) => tables.here(rowNamed(r)) === here) && store.isErased(ref)) owesHanging(tables, ref);
}

/** The sweep's half for a delete whose memory never got here: nothing to remove, and the same said of it. */
export function eraseAbsent(store: Store, id: Ref): void {
  store.withAction(
    () =>
      store.syncStep((t) => {
        forgetWords(t, namesOf(store, id), store.now());
        barId(store, t, id, HELD_ERASE_WHY);
        // Who had its words says which nights quote it. Until then, or as long as an undo is waited for, it isn't complete.
        // The online memory too: a quote may have reached it, and the computer that can name it be away.
        t.set(`${DELETE_KEY.UNHEARD}${id}`, String(store.now() + ALONE_MS));
      }),
    () => eraseDrafts(store, id, "its-deletes"),
  );
}

/** What another computer found that still says it. Told only where the delete was asked for. */
export function takeFound(store: Store, tables: SyncTables, p: Payloads["delete.found"], action: string): Outcome {
  const id = tables.here(p.id);
  if (!store.removalRecord(id).some((r) => r.stage === "held" && !(r.reason ?? "").endsWith(ELSEWHERE))) return DONE;
  // What this computer found itself was in the delete's own answer.
  const said = new Set<Ref>(JSON.parse(tables.get(`${DELETE_KEY.SAID}${id}`) ?? "[]") as Ref[]);
  const denied = new Set(store.deniedIds());
  const fresh = p.also.map((a) => ({ id: tables.here(a.id), how: a.how })).filter((a) => !said.has(a.id) && (a.how === "only-there" || !denied.has(a.id)));
  for (const a of fresh) tables.clash({ action, what: `${NEWS.FOUND}${a.how}:${a.id}`, stands: id, other: a.id, at: store.now() });
  return { is: fresh.length === 0 ? "already" : "applied" };
}

/**
 * NEWER WORDS FOR WHAT WAS DELETED HERE, from a computer that hadn't heard of the delete. They are the person's own and
 * later than the ones they deleted, so they stay, on every computer; and the person hears of them once, where they asked.
 */
export function correctsDeleted(store: Store, tables: SyncTables, action: AnyAction, id: Ref, old: unknown = bagOf(store.row(id)?.meta ?? "{}")["updates"]): void {
  if (store.row(id) === undefined || typeof old !== "string" || store.holdState(id) !== null || store.isErased(id)) return;
  const was = tables.here(old);
  if (store.holdState(was) === null && !store.isErased(was)) return;
  if (!store.removalRecord(was).some((r) => (r.stage === "held" && !(r.reason ?? "").endsWith(ELSEWHERE)) || (r.stage === "dark" && r.actor === "owner"))) return;
  // The memory, and the word that it corrects the other, are two entries.
  if (tables.db.get("SELECT 1 FROM sync_clashes WHERE stands = ? AND other = ? AND substr(what, 1, ?) = ?", was, id, NEWS.NEWER.length, NEWS.NEWER) !== undefined) return;
  tables.clash({ action: action.id, what: `${NEWS.NEWER}${action.computer}:${id}`, stands: was, other: id, at: store.now() });
}

/** The same, of two memories that were there already and were settled apart. By the person: what a night settled, or only says again (a merge, a fold), is no newer word of theirs. */
export function settledOverDeleted(store: Store, tables: SyncTables, action: Action<"settle">): void {
  const { pair, how, holds, over, actor } = action.payload ?? {};
  if (holds == null || over == null || (how !== "changed" && how !== "corrected") || (actor !== "session" && actor !== "owner") || SAME_SAID.has(store.contradiction(pair ?? "")?.source ?? "")) return;
  correctsDeleted(store, tables, action, tables.here(holds), over);
}

// ── what this computer asked for ────────────────────────────────────────────

/**
 * THE UNDOS THAT WAITED FOR THE ACCOUNT, as far as it has answered. One it took: the memory is back here, and goes out
 * again as it stands, since a first merge may have sent its delete and never its words. One it refused: it stays
 * deleted, and the person hears so. With sync turned off since, this computer answers for itself. Idempotent.
 */
export function settleDeletes(store: Store): { readonly released: readonly Ref[]; readonly refused: readonly Ref[] } {
  const out = { released: [] as Ref[], refused: [] as Ref[] };
  const waiting = store.syncRead((t) => keysUnder(t, DELETE_KEY.UNDO)) ?? [];
  if (waiting.length === 0 || store.observer) return out;
  for (const { ref: id } of waiting) {
    let back: Undone[] = [];
    const was = store.syncStep((t) => {
      const key = `${DELETE_KEY.UNDO}${id}`;
      const json = t.get(key);
      if (json === undefined) return null;
      const undo = readUndo(json);
      const off = !t.on();
      const states = undo.actions.map((a) => ({ ...a, state: off ? "sent" : sentState(t, a.action) }));
      if (states.some((a) => a.state !== "sent" && a.state !== "refused")) return null;
      const taken = new Set(states.filter((a) => a.id === id && a.state === "sent").map((a) => a.heldAt));
      const going = undoneBy(store, id);
      const got = taken.size === 0 ? "refused" : undoReached(store, t, id, taken);
      // While it is being erased at this moment the key stays, and the next round asks again.
      if (got === "busy") return null;
      t.set(key, null);
      if (got === "released") t.set(`${DELETE_KEY.UNDID}${id}`, String(store.now()));
      if (got === "released") back = going.map((u) => ({ id: u.id, asks: [...taken] })).filter((u) => store.holdState(u.id) === null && !store.isErased(u.id));
      if (got !== "known") t.clash({ action: undo.actions[0]?.action ?? id, what: got === "refused" ? NEWS.LATE : got === "stands" ? NEWS.STANDS : NEWS.UNDONE, stands: id, at: store.now() });
      return got;
    }, { applying: true });
    if (back.length > 0) store.withAction(() => undefined, () => wordsAgain(store, back));
    if (was === "released") out.released.push(id);
    if (was === "refused") out.refused.push(id);
  }
  return out;
}

/** What only a word with the account can finish. Each part is tried again next time; nothing is lost by a cut. */
export async function finishDeletes(store: Store, log: AccountLog): Promise<{ readonly broughtBack: readonly Ref[]; readonly blanked: number }> {
  const todo = store.syncRead((t) => (t.on() && t.log() !== null ? { log: t.log() as string, back: keysUnder(t, DELETE_KEY.BACK) } : null));
  if (todo === null || store.observer) return { broughtBack: [], blanked: 0 };
  const broughtBack = await bringBack(store, log, todo.log, todo.back);
  return { broughtBack, blanked: await emptyPages(store, log, todo.log) };
}

/** Its record, not its words, or a night's and a page's: telling those again would change nothing here. */
const NOT_ITS_WORDS: ReadonlySet<string> = new Set(["hold", "release", "erase", "delete.found", "night", "reflection", "night.undone", "page.write"]);

/**
 * ERASED HERE, AND UNDONE IN TIME: everything the log says of the memory is applied again from its beginning, under the
 * same id, in the write that lifts the erase. When its words aren't in the log yet, nothing changes and it is asked
 * again next time. What the log never had is gone: how often it came up here, the links between it and others.
 */
async function bringBack(store: Store, log: AccountLog, at: string, keys: readonly { ref: Ref; value: string }[]): Promise<Ref[]> {
  const ready = keys.flatMap(({ ref, value }) => {
    const undone = new Set(JSON.parse(value) as Instant[]);
    const { standing } = asksOf(store, ref);
    return store.isErased(ref) && standing.length > 0 && standing.every((a) => undone.has(a)) ? [{ id: ref, heldAt: standing[0] as Instant, names: new Set(namesOf(store, ref)) }] : [];
  });
  if (ready.length === 0) return [];
  const names = new Set(ready.flatMap((r) => [...r.names]));
  const entries: LogEntry[] = [];
  let head = 0;
  for (let after = 0; ; ) {
    const page = await log.read(at, after, 200, { looking: true });
    if (!page.ok) return [];
    head = page.head;
    for (const e of page.entries) if (about(e).some((r) => names.has(r))) entries.push(e);
    if (!page.more) break;
    after = page.through;
  }
  const out: Ref[] = [];
  for (const r of ready) {
    const its = entries.filter((e) => about(e).some((x) => r.names.has(x)));
    try {
      store.syncStep((t) => {
        if (!store.liftDenial(r.id, r.heldAt)) throw new NotYet();
        for (const e of its) {
          const { id } = e.action as AnyAction;
          t.db.run("DELETE FROM sync_applied WHERE action_id = ?", id);
          t.letGo(id);
        }
        applyIncoming(store, { ok: true, log: at, after: 0, entries: its, through: 0, head, more: false });
        if (store.row(r.id) === undefined) throw new NotYet();
        for (const x of [r.id, ...store.earlierHandoffs(r.id).map((e) => e.id)]) t.set(`${DELETE_KEY.BACK}${x}`, null);
      }, { applying: true });
      out.push(r.id);
    } catch (err) {
      if (!(err instanceof NotYet)) throw err;
    }
  }
  if (out.length > 0) showAround(store, out);
  return out;
}

class NotYet extends Error {}

/** The memories an entry is about, when it still has something to say of them. */
function about(e: LogEntry): readonly Ref[] {
  const a = e.action as Partial<AnyAction> | null;
  if (a === null || a.payload === null || typeof a.kind !== "string" || NOT_ITS_WORDS.has(a.kind)) return [];
  return [...(a.words ?? []), ...(a.needs ?? [])];
}

// ── what the person hears ───────────────────────────────────────────────────

const NEWS = { FOUND: "delete.found:", LIKE: "delete.like:", NEWER: "delete.newer:", UNDONE: "undo.done", LATE: "undo.late", STANDS: "undo.stands", ONLY: "undo.only" } as const;

/** What an undo that waits for the account is answered with. */
export function undoWaitsWords(title: string | null, until: string): string {
  const it = title === null ? "It" : `"${title}"`;
  return `Not back yet. ${it} was deleted on all your computers, so the undo counts once it reaches your account. I've asked for it: it goes as soon as this computer is online. If that is before ${until}, the memory comes back everywhere; after that it may already be erased. I'll tell you which it was.`;
}

/** What an undo with sync off is answered with, where the others heard of the delete. */
export function backHereWords(others: "will-erase" | "may-have-erased" | undefined): string | null {
  if (others === undefined) return null;
  return others === "may-have-erased"
    ? "Back on this computer. Sync is off here, and your other computers may have erased it already."
    : "Back on this computer. Sync is off here, so your other computers don't hear of this, and erase it 24 hours after it was deleted. Turn sync on before then to have it back there too.";
}

/** Of a delete the others have heard of, on a computer that can't reach the account (`delete-state.ts#mayBeUndone`). */
export const ERASED_ONCE_ONLINE = "It's erased once this computer has been online after the 24 hours, or after 14 days if it can't get online.";

/** Of a memory deleted once more: the first delete's day counts, unless that one is undone somewhere. */
export const AGAIN_WORDS = "It was deleted already, and goes 24 hours after that first time. If that delete is undone on another computer, this one still stands, and it goes 24 hours from now.";

/** What an undo took back, when it was more than the one delete made here. `day`: a moment as a date. */
export function undidWords(undid: readonly { readonly at: Instant; readonly elsewhere: boolean }[] | undefined, day: (at: Instant) => string): string | null {
  if (undid === undefined || undid.length === 0) return null;
  const each = undid.map((u) => `one from ${u.elsewhere ? "another" : "this"} computer on ${day(u.at)}`);
  return undid.length === 1 ? `That is the delete ${each[0]!.slice("one ".length)}.` : `That is ${String(undid.length)} deletes of it: ${each.join(", ")}.`;
}

export interface DeleteNews {
  readonly lines: readonly string[];
  /** The ids the lines name. */
  readonly ids: readonly Ref[];
  /** They were said: not again. */
  told(): void;
}

const plural = (n: number, one: string, many: string): string => (n === 1 ? one : many);

/** Ids and a date, and never the words: they are nearly those that were to go. `likeList` has its title, for whoever asks. */
export function likeWords(store: Store, id: Ref, deleted: Ref): string {
  const row = store.row(id);
  const day = row?.learned_on ?? null;
  const left = store.syncRead((t) => t.whyHere(id)) === LIKE_MAYBE ? "it may have reached your other computers before the delete came here, where it isn't hidden" : "it hasn't left this computer";
  return `${id}, ${/"(?:dream|reflection)":/.test(row?.meta ?? "") ? "which a night on this computer wrote" : "written on this computer"}${day === null ? "" : ` on ${day}`}, says nearly what the deleted ${deleted} did, so it's hidden too. It isn't erased, and ${left}. Ask whether to keep it or let it go. Until then it stays hidden here.`;
}

/** WHAT A DELETE OR AN UNDO CAME TO since it was answered, for the person who asked. Ids and counts: no title and no word of what was deleted. */
export function deleteNews(store: Store): DeleteNews {
  const rows = (store.syncRead((t) => t.clashes()) ?? []).filter((c) => c.told_at === null && (c.what.startsWith("undo.") || c.what.startsWith(NEWS.FOUND) || c.what.startsWith(NEWS.LIKE) || c.what.startsWith(NEWS.NEWER) || isStandNews(c.what)));
  const denied = new Set(rows.length === 0 ? [] : store.deniedIds());
  const lines: string[] = [];
  const ids: Ref[] = [];
  const found = new Map<Ref, Ref[]>();
  for (const r of rows) {
    const id = r.stands ?? "";
    if (isStandNews(r.what)) {
      const line = store.syncRead((t) => standLine(store, t, r)) ?? null;
      if (line !== null && !lines.includes(line)) lines.push(line);
      continue;
    }
    if (r.what.startsWith(`${NEWS.FOUND}only-there:`)) {
      lines.push(`Another computer still says what the deleted ${id} did: ${r.other ?? ""}. It was brought back there while sync was off, and is only there, so it can only be deleted there.`);
      continue;
    }
    if (r.what.startsWith(NEWS.FOUND)) {
      if (r.other !== null && !denied.has(r.other)) found.set(id, [...new Set([...(found.get(id) ?? []), r.other])]);
      continue;
    }
    if (r.what.startsWith(NEWS.LIKE)) {
      // Kept, let go or back with the deleted one since: nothing to ask.
      if (r.other === null || likeOf(store, r.other) === null) continue;
      lines.push(likeWords(store, r.other, id));
      ids.push(r.other);
      continue;
    }
    if (r.what.startsWith(NEWS.NEWER)) {
      // Gone too by now, or the deleted one is back.
      if (r.other === null || denied.has(r.other) || !denied.has(id)) continue;
      const by = r.what.slice(NEWS.NEWER.length, -(r.other.length + 1));
      // Only the account knows what its computers are called.
      const name = store.syncRead((t) => t.db.get<{ name: string | null }>("SELECT name FROM sync_computers WHERE id = ?", by)?.name) ?? "another computer";
      const day = store.row(r.other)?.learned_on ?? null;
      lines.push(`A correction of what was deleted (${id}), written on ${name}${day === null ? "" : ` on ${day}`}, is still here: ${r.other}. Ask whether to let it go too, or keep it.`);
      ids.push(r.other);
      continue;
    }
    // Deleted again since, or by another delete.
    if (r.what === NEWS.ONLY && (denied.has(id) || store.syncRead((t) => t.whyHere(id)) !== ONLY_HERE)) continue;
    ids.push(id);
    if (r.what === NEWS.ONLY) lines.push(`${id} was brought back here while sync was off, and your other computers had erased it by then: it's only on this computer. To have it on the others too, say it again: that makes a new memory, and a new one reaches them.`);
    else if (r.what === NEWS.UNDONE) lines.push(`The undo of ${id} reached the account in time: it's a memory again, on every computer.`);
    else if (r.what === NEWS.LATE) lines.push(`The undo of ${id} reached the account too late: it stays deleted.`);
    else lines.push(`The undo of ${id} was taken, but it was also deleted on another computer, and that delete stands. Undo it again to bring it back.`);
  }
  for (const [id, also] of found) {
    const n = also.length;
    lines.push(`Another computer looked too: ${String(n)} more ${plural(n, "memory", "memories")} there may say what the deleted ${id} did, and ${plural(n, "stays", "stay")}: ${also.join(", ")}. Ask if ${plural(n, "it", "they")} should go too.`);
    ids.push(...also);
  }
  return {
    lines,
    ids,
    told: () => {
      if (rows.length === 0 || store.observer) return;
      store.syncStep((t) => rows.forEach((r) => t.db.run("UPDATE sync_clashes SET told_at = ? WHERE action_id = ? AND what = ? AND told_at IS NULL", store.now(), r.action_id, r.what)));
    },
  };
}
