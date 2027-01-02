/**
 * THE HOLD: A CHAT'S DELETE, MADE NON-DESTRUCTIVE (HD1, 2026-11-04; Mike's
 * yes 09:16, lightly held; design note 2026-11-03-briefs/HD1-design-note.md).
 *
 * A person can ask Claude to delete one memory. The model may not destroy
 * anything (CLI CONTRACT §1: the erase is the owner's console's, or an
 * owner-side clock's), so what the model's call does is HIDE: it appends
 * `held` to the removal record, and the store's deny-list hides the memory at
 * once from everything that reads it — recall, the wake, footnotes, the night,
 * sleep, reminders. Twenty-four hours of wall-clock time later something no
 * model can call erases it with the console's own removal
 * (`sweepHeldRemovals`, in `adapters/cli/`): hosted's ten-minute timer, or
 * the worker on local. Inside the window `released` undoes it, whole.
 *
 * This file writes only removal-record rows, through `Store.appendRemovalRecord`
 * — the same door the console's removal records through — and reads. It
 * destroys nothing, and imports nothing that does: the caller-universality
 * test in `test/cli.test.ts` still pins who may reach the erase.
 *
 * `removalRefusal` lives here, not in the console's removal module where it was born
 * (2026-09-22), so the model's door and the console's ask the SAME question:
 * an id the hold refuses is one the console refuses, and the other way round,
 * except that a held id is the console's to finish.
 */
import { cardFactOf } from "./person-card.js";
import { isSelfPageRow } from "./self/page.js";
import { isSelfPageRow as isPageRow } from "./sleep/types.js";
import { openDb } from "./store/db.js";
import { FILES_OWED_KEY, REMOVAL_HOLD_MS, earlierHandoffOf, rowTombstoned } from "./store/index.js";
import { exactCopiesOf, heldSaying, otherWordsOf } from "./store/joined-copies.js";
import { draftsOf } from "./sync/merge/rows.js";
import { ASKED_NOW, DELETE_KEY, ELSEWHERE, ERASED_ELSEWHERE, HOLD_WHY, LIKE_MAYBE, SYNC_BESIDE, UNNAMED, WITH, ALONE_MS, addAsk, asksOf, causedBy, countsFrom, dropAsks, heardElsewhere, leftOut, letTravel, likeOf, likesOf, mayBeUndone, momentFor, onAccount, neverSay, plainReason, releaseDrafts, syncIsOn, tellingHolds, wasTold } from "./sync/delete-state.js";
import type { Undone } from "./sync/delete-state.js";
import { peek } from "./sync/tables.js";
import type { ActionDraft } from "./sync/types.js";
import type { Store } from "./store/index.js";

/** Everything a removal (or a hold) can say instead of going ahead. */
export type RemovalRefusal = "unknown-id" | "not-memory-bearing" | "already-removed" | "is-the-self-page" | "deleted-with-its-handoff";

/** Prose families a removal may target. Everything else is chased, never named. */
const MEMORY_BEARING = new Set(["memory", "episode", "schema"]);

export { HOLD_WHY };

/** Why it is held, whichever computer asked. */
const heldReason = (store: Store, id: string): string => plainReason(store.removalRecord(id).filter((r) => r.stage === "held").at(-1)?.reason ?? "");

/** Was `id` deleted without its title being given? A copy says the same words, so it is as the memory it went with. */
function heldUnnamed(store: Store, id: string): boolean {
  const why = heldReason(store, id);
  return (why.startsWith(WITH) ? heldReason(store, why.slice(WITH.length)) : why) === UNNAMED;
}

/**
 * THE MEMORY AN EXACT COPY IS HELD WITH (2026-12-23), or null: the copy was put on its hold by that memory's delete
 * (`holdForRemoval`), and that memory is still on its own. The two are one delete: listed, undone and erased as one.
 *
 * WITH ONE THAT WAS NEVER HERE it is the delete (2027-01-01): another computer's memory said the same and was deleted
 * there, and only this one is here to list, undo and erase. That it goes with the other still holds for an undo
 * (`oneDelete`).
 */
export function heldWith(store: Store, id: string): string | null {
  const main = namedWith(store, id);
  return main === null || store.row(main) === undefined ? null : main;
}

/** The held memory this one's hold names, here or not. Null for one that was also deleted by itself: that is a delete of its own. */
function namedWith(store: Store, id: string): string | null {
  if (store.holdState(id) === null) return null;
  const mains = causedBy(store, id).map((c) => c.main);
  return mains.includes(null) ? null : (mains.find((m) => m !== null && m !== id && store.holdState(m) !== null) ?? null);
}

/** What a delete of `id` that stands keeps hidden with it. */
export function heldCopies(store: Store, id: string): string[] {
  // Asked by the reason, so a delete costs the same however many others wait.
  const all = [...heldSaying(store, `${WITH}${id}`), ...heldSaying(store, `${WITH}${id}${ELSEWHERE}`)];
  return [...new Set(all)].filter((x) => x !== id && store.holdState(x) !== null && store.holdState(id) !== null && causedBy(store, x).some((c) => c.main === id));
}

/** All that one undo brings back with `id`: its copies; or, held with one that was never here, that one and its others. */
function oneDelete(store: Store, id: string): string[] {
  const main = namedWith(store, id);
  const all = main === null || store.row(main) !== undefined ? heldCopies(store, id) : [main, ...heldCopies(store, main), ...heldCopies(store, id)];
  return [...new Set(all)].filter((x) => x !== id);
}

/** The active holds that are a delete of their own: not a copy held with another, nor one hidden for a likeness. `from`: when its 24 hours began here. */
function ownHolds(store: Store): (ReturnType<Store["holds"]>[number] & { readonly from: number })[] {
  return store.holds().filter((h) => heldWith(store, h.id) === null && likeOf(store, h.id) === null).map((h) => ({ ...h, from: countsFrom(store, h) }));
}

/**
 * When the sweep may next act on any hold, or on an erase cut short before the blanking or after it (epoch ms), or null
 * when there is neither. One that waits only for the write-ahead file (`besideWaiting`) has nothing to act on: the sweep
 * says itself when it looks again.
 */
export function nextHoldAt(store: Store): number | null {
  const at = [...ownHolds(store).map((h) => holdNextAt({ ...h, at: h.from, now: erasedElsewhere(store, h) }) + (mayBeUndone(store, h, store.now()) ? ALONE_MS : 0)), ...unfinishedErases(store).map((u) => u.nextAt), ...chasedUnsaid(store).map((u) => u.nextAt)];
  return at.length === 0 ? null : Math.min(...at);
}

/** When anything of an erase in this store is next to be looked at, the write-ahead file too; for whoever has lost that time. */
export function eraseWaitsAt(store: Store): number | null {
  const at = [nextHoldAt(store), ...[...besideWaiting(store), ...filesWaiting(store)].map((w) => w.at + CLAIM_LEASE_MS), filesOwed(store) === null ? null : store.now(), store.syncRead((t) => t.get(DELETE_KEY.RECLAIM)) === undefined ? null : store.now() + CLAIM_LEASE_MS].filter((x) => x !== null);
  return at.length === 0 ? null : Math.min(...at);
}

/**
 * IS THIS ID REMOVABLE AT ALL — step 1 of a removal on its own, and nothing
 * after it. Pure: it writes nothing and takes no lock.
 *
 * Extracted 2026-09-22 for the console's interactive picker; moved here
 * 2026-11-04 (HD1) so the hold asks it too. A HELD id is removable — the hold
 * is the first half of a removal, and the console's `--confirm` or the sweep
 * finishes it — so `already-removed` means taken dark, not held.
 */
export function removalRefusal(store: Store, targetId: string, opts: { finish?: boolean } = {}): RemovalRefusal | null {
  const row = store.row(targetId);
  if (row === undefined) return "unknown-id";
  if (!MEMORY_BEARING.has(row.type)) return "not-memory-bearing";
  if (heldWithHandoff(store, targetId) !== null) return "deleted-with-its-handoff";
  // Held, or claimed by the sweep that is erasing it: still the removal's to finish.
  // `finish`: an erase cut short, its words still here (`unfinishedErases`).
  if (opts.finish !== true && store.deniedIds().includes(targetId) && store.holdState(targetId) === null) return "already-removed";
  // THE SELF PAGE IS NOT REMOVED, IT IS CLEARED (2026-09-18, S1). Removal
  // tombstones a row and `schemas/` reads every schema row at open; the page
  // has its own door (`self-page --clear`), which keeps it as a version. See
  // the console's removal module for the history of this rule.
  if (isSelfPageRow(store, targetId)) return "is-the-self-page";
  return null;
}

/**
 * THE HANDOFF AN EARLIER VERSION IS ON A HOLD WITH (2026-12-26): it has no hold
 * of its own, so it is deleted, erased and undone as that handoff is. Null: its
 * own hold, no hold, or already erased.
 */
export function heldWithHandoff(store: Store, id: string): string | null {
  const row = store.row(id);
  const of = row === undefined || rowTombstoned(row) ? null : earlierHandoffOf(row);
  return of !== null && store.holdState(id) === null && store.holdState(of) !== null ? of : null;
}

/** What an earlier version on its handoff's hold is told as, when it is asked for by itself. */
export function withItsHandoffWords(store: Store, id: string): string {
  const of = heldWithHandoff(store, id);
  return `${id} is an earlier version of the handoff ${of ?? "it belongs to"}, and is deleted together with it. Undoing that handoff's delete brings both back.`;
}

/** What a hold or an undo names the memory by: its title, or its first line. Never more. */
export function heldTitle(doc: { title?: string | null; body: string }): string {
  const t = (doc.title ?? "").trim();
  if (t.length > 0) return t.replace(/\s+/g, " ");
  const first = (doc.body.split("\n").find((l) => l.trim().length > 0) ?? "").trim().replace(/\s+/g, " ");
  const chars = [...first];
  return chars.length <= 80 ? first : `${chars.slice(0, 79).join("").trimEnd()}…`;
}

export type HoldOutcome =
  | {
      readonly ok: true;
      /** `held` now, or `already-held` (a second ask is the first one's answer: idempotent). */
      readonly reason: "held" | "already-held";
      readonly id: string;
      readonly title: string;
      /** When the memory was written, epoch ms. */
      readonly createdAt: number;
      /** When the hold was placed, and when the sweep may erase it (epoch ms). */
      readonly heldAt: number;
      readonly erasableAt: number;
      /** Deleted before, and that delete may be undone on a computer not heard of: this one is a delete of its own, erased then if the first is undone. */
      readonly again?: { readonly erasableAt: number };
      /** Exact copies joined to it that go with it, and come back with an undo. */
      readonly copies: readonly string[];
    }
  | { readonly ok: false; readonly reason: RemovalRefusal; readonly id: string };

/**
 * PUT ONE MEMORY ON THE HOLD. Refused for what removal refuses; idempotent on
 * an id already held (the deadline stays the first hold's — a second ask does
 * not buy a second day). WITH SYNC ON a second ask is a delete of its own once
 * another computer may know of the first: an undo of that one made there and
 * not heard of here must not overrule what the person asked last. Throws only when the record cannot be written, which
 * is the one failure where doing nothing is correct (§16 G10).
 *
 * `unnamed`: the answer to this delete gives no title, so the list of what waits gives none either (`heldList`).
 */
export function holdForRemoval(store: Store, id: string, opts: { actor?: string; unnamed?: boolean } = {}): HoldOutcome {
  // Any active hold — claimed by the sweep too: a second `held` after a claim
  // would void the claim and open an undo on a memory being erased (R1).
  // Hidden only for a likeness, and now deleted: a delete like any other, with its own 24 hours.
  if (likeOf(store, id) !== null) dropAsks(store, id, asksOf(store, id).standing, opts.actor ?? "self");
  const already = store.holdState(id);
  const refusal = already === null ? removalRefusal(store, id) : null;
  if (refusal !== null) return { ok: false, reason: refusal, id };
  let again: { readonly erasableAt: number } | undefined;
  if (already === null) {
    // One write (2026-12-23): a memory never waits without its copy, nor the copy without it.
    // With sync on, the same write tells the person's other computers of each.
    tellingHolds(store, () =>
      store.removalStep(() => {
        placeHold(store, id, { at: momentFor(store, id, store.now()), actor: opts.actor ?? "self", why: opts.unnamed === true ? UNNAMED : HOLD_WHY });
        if (!syncIsOn(store)) return;
        // What the answer names now: what another computer finds besides is told when it comes (`deletes.ts#takeFound`).
        const named = otherWordsOf(store, id, heldCopies(store, id)).map((o) => o.id);
        store.syncStep((t) => t.set(`${DELETE_KEY.SAID}${id}`, named.length === 0 ? null : JSON.stringify(named)));
      }),
    );
  } else if (already.claims === 0 && syncIsOn(store) && (onAccount(store) || heardElsewhere(store, id) || undoWaits(store, id))) {
    const at = momentFor(store, id, store.now());
    tellingHolds(store, () => store.removalStep(() => placeHold(store, id, { at, actor: opts.actor ?? "self", why: opts.unnamed === true ? UNNAMED : HOLD_WHY })));
    again = { erasableAt: at + REMOVAL_HOLD_MS };
  }
  const hold = store.holdState(id);
  const doc = store.heldProse(id);
  const row = store.row(id);
  const heldAt = hold?.at ?? store.now();
  const from = hold === null ? heldAt : countsFrom(store, { id, at: hold.at });
  return {
    ok: true,
    reason: already === null ? "held" : "already-held",
    id,
    title: doc === null ? id : heldTitle(doc),
    createdAt: row?.created_at ?? heldAt,
    heldAt,
    erasableAt: from + REMOVAL_HOLD_MS,
    ...(again === undefined ? {} : { again }),
    copies: heldCopies(store, id),
  };
}

/**
 * THE ROWS OF ONE DELETE, with everything that goes along: the one place they are written, for a delete asked for here
 * and for one that came from another computer (`elsewhere`). One instant for all of them, which is how an undo names it.
 * Of a memory already held, it is one more delete, which takes along all that the first did. Inside a write.
 */
export function placeHold(store: Store, id: string, ask: { readonly at: number; readonly actor: string; readonly why: string; readonly elsewhere?: boolean }): void {
  const end = ask.elsewhere === true ? ELSEWHERE : "";
  const held = (memoryId: string, reason: string): void => addAsk(store, memoryId, ask.at, reason, ask.actor);
  const copies = [...new Set([...exactCopiesOf(store, id).filter((c) => store.holdState(c) === null), ...heldCopies(store, id)])];
  held(id, `${ask.why}${end}`);
  // ITS JOINED EXACT COPIES GO WITH IT (2026-12-23, `store/joined-copies.ts`): the same sentence, saved twice.
  for (const c of copies) held(c, `${WITH}${id}`);
  // WHAT A PERSON'S CARD SAYS FROM IT GOES THE SAME WAY (2026-12-23): it is this memory's words again. Held for another
  // memory already, it is held for this one too, so that an undo of either leaves it to the other.
  for (const fact of new Set([id, ...copies].flatMap((x) => store.cardFactsCiting(x, true)))) {
    const was = store.holdState(fact);
    if (was === null || (was.claims === 0 && syncIsOn(store))) held(fact, HOLD_WHY);
  }
}

/** A delete an undo took back: when it was asked, and whether on another computer (then by that one's clock). */
export interface UndidOne {
  readonly at: number;
  readonly elsewhere: boolean;
}

export type ReleaseOutcome =
  | { readonly ok: true; readonly reason: "released"; readonly id: string; /** The joined copies that came back with it. */ readonly copies: readonly string[]; readonly title: string; /** The deletes of it that were undone, when there were several or one came from another computer. */ readonly undid?: readonly UndidOne[]; /** Sync is off here, and the person's other computers heard of the delete: what they do about it. */ readonly others?: "will-erase" | "may-have-erased" }
  | { readonly ok: false; readonly reason: "unknown-id" | "not-held" | "already-removed" | "already-erasing" | "deleted-with-its-handoff"; readonly id: string }
  /**
   * ASKED FOR, AND NOT DONE (Mike, 2027-01-01): another computer may have heard of this delete, so the undo counts once
   * it reaches the account, if that is still inside the 24 hours (`until`). Never "released": that answer is final.
   */
  | { readonly ok: false; readonly reason: "waits-for-account"; readonly id: string; readonly until: number; readonly undid?: readonly UndidOne[] };

/**
 * UNDO A HOLD before the erase: `released`, and the memory is back as it was —
 * nothing about it was touched while it was held, and the store re-indexes its
 * words. After the erase it is `already-removed`, and nothing brings it back.
 *
 * ATOMIC AGAINST THE SWEEP (fix round R1, 2026-11-04): the "still held, not
 * claimed" check runs inside the same write transaction as the `released` row
 * (`appendRemovalRecord`'s `unless`), and the sweep's claim does the same, so
 * of an undo and an erase that meet, exactly one lands. Once the sweep has
 * claimed it the undo is refused (`already-erasing`): an undo that answers
 * "released" is never erased afterwards.
 */
export function releaseHold(store: Store, id: string, opts: { actor?: string } = {}): ReleaseOutcome {
  if (store.row(id) === undefined && store.removalRecord(id).length === 0) return { ok: false, reason: "unknown-id", id };
  if (heldWithHandoff(store, id) !== null) return { ok: false, reason: "deleted-with-its-handoff", id };
  // One write (2026-12-23): a sweep landing between the memory's undo and its copy's would erase the copy an undo had
  // just called back. With sync on, whether the delete has left is asked inside it too.
  return store.removalStep(() => {
    if (!syncIsOn(store)) {
      const now = store.holdState(id);
      const others = now === null || !wasTold(store, id) ? null : store.now() < countsFrom(store, { id, at: now.at }) + REMOVAL_HOLD_MS ? ("will-erase" as const) : ("may-have-erased" as const);
      const out = releaseTogether(store, id, opts);
      // Sync was on here and is off: a delete made elsewhere meanwhile comes when it is on again, and then the person hears so too.
      if (out.ok && store.syncRead((t) => t.computer()) != null) store.syncStep((t) => t.set(`${DELETE_KEY.UNDID}${id}`, String(store.now())));
      return out.ok && others !== null ? { ...out, others } : out;
    }
    if (store.isHeld(id) && heardElsewhere(store, id)) return askUndo(store, id);
    // Hidden here only, and nobody was told.
    const undone = likeOf(store, id) === null ? undoneBy(store, id) : [];
    const undid = undidOf(store, id);
    return store.withAction(
      () => {
        const out = releaseTogether(store, id, opts);
        if (!out.ok) return out;
        store.syncStep((t) => {
          neverSay(t, undone, store.now());
          // A delete of it made elsewhere and not heard of yet will hide it again: then the person hears so.
          t.set(`${DELETE_KEY.UNDID}${id}`, String(store.now()));
        });
        return undid.length === 0 ? out : { ...out, undid };
      },
      // On the account itself a computer may hold its delete and never have had its words.
      (out) => (out.ok ? [...undone.flatMap((u) => releaseDrafts(store, u.id, u.asks)), ...(onAccount(store) ? wordsAgain(store, undone) : [])] : []),
    );
  });
}

/** What to tell the person an undo took back: nothing for the one plain delete asked for here. */
function undidOf(store: Store, id: string): UndidOne[] {
  const all = causedBy(store, id).map((c) => ({ at: c.at, elsewhere: c.reason.endsWith(ELSEWHERE) }));
  return all.length > 1 || all.some((u) => u.elsewhere) ? all : [];
}

/**
 * Each as it stands, sent after its undo, the way a first merge would: a card as a card, a handoff as a handoff. The ids
 * are the merge's own with the undone delete's moment in them: the plain ones may have been sent and emptied long ago,
 * and would say nothing now. Made twice for one undo they are the same, and nothing is sent twice.
 */
export function wordsAgain(store: Store, undone: readonly Undone[]): ActionDraft[] {
  const computer = store.syncRead((t) => t.computer());
  if (computer == null) return [];
  return undone.flatMap((u) => {
    const mark = `u${u.asks.join("-")}_`;
    return draftsOf(store, u.id, { computer }).map((d): ActionDraft => (d.id === undefined ? d : { ...d, id: d.id.replace(/^(mrg_cmp_[A-Za-z0-9-]+_[a-z]+_)/, `$1${mark}`) }));
  });
}

/** What undoing the deletes of `id` that stand brings back, each with those of its own that go: the ones of that name. */
export function undoneBy(store: Store, id: string): Undone[] {
  const asks = asksOf(store, id).standing;
  const going = new Set(asks);
  const along = oneDelete(store, id).map((x) => ({ id: x, asks: asksOf(store, x).standing.filter((at) => going.has(at)) }));
  const back = [id, ...along.map((a) => a.id)];
  return [
    { id, asks },
    ...along.filter((a) => a.asks.length > 0),
    ...factsOf(store, back).flatMap((f) => {
      const keep = factKeeps(store, f, (s) => asksOf(store, s).standing.filter((at) => !(back.includes(s) && going.has(at))));
      const drop = asksOf(store, f).standing.filter((at) => !keep.has(at));
      return drop.length === 0 ? [] : [{ id: f, asks: drop }];
    }),
    // It has no delete of its own, and an erase of the handoff names it by the handoff's.
    ...store.earlierHandoffs(id).filter((e) => store.holdState(e.id) === null).map((e) => ({ id: e.id, asks })),
  ];
}

/** The held card facts written from any of these. */
const factsOf = (store: Store, ids: readonly string[]): string[] => [...new Set(ids.flatMap((x) => store.cardFactsCiting(x, true)))].filter((f) => store.holdState(f) !== null);

/** The deletes a card's fact stays hidden for: those of the memories it came from that stand (`standing`), and its own. */
function factKeeps(store: Store, fact: string, standing: (source: string) => readonly number[]): Set<number> {
  const sources = (cardFactOf(store.row(fact))?.sources ?? []).flatMap((s) => [s, store.row(s)?.superseded_by ?? null]).filter((s): s is string => s !== null);
  const theirs = new Set(sources.flatMap((s) => ((a) => [...a.standing, ...a.undone])(asksOf(store, s))));
  return new Set([...asksOf(store, fact).standing.filter((at) => !theirs.has(at)), ...sources.flatMap((s) => (store.holdState(s) === null ? [] : standing(s)))]);
}

/** The card facts written from these that no other deleted memory keeps away, once these are back. */
function factsBack(store: Store, back: readonly string[]): string[] {
  const facts = new Set(back.flatMap((x) => store.cardFactsCiting(x, true)));
  if (facts.size === 0) return [];
  const coming = new Set(back);
  const denied = new Set(store.deniedIds().filter((x) => !coming.has(x)));
  return [...facts].filter((fact) => !(cardFactOf(store.row(fact))?.sources ?? []).some((s) => denied.has(s) || denied.has(store.row(s)?.superseded_by ?? "")));
}

/** An undo that waits: each delete it is for, and the entry that asks. */
export interface WaitingUndo {
  readonly log: string | null;
  readonly actions: readonly { readonly action: string; readonly id: string; readonly heldAt: number }[];
}
export function readUndo(json: string | undefined): WaitingUndo {
  return json === undefined ? { log: null, actions: [] } : (JSON.parse(json) as WaitingUndo);
}

/** Queue the undo, once, and say that it waits. The memory stays hidden, and the sweep leaves it until the account has answered. */
function askUndo(store: Store, id: string): ReleaseOutcome {
  const key = `${DELETE_KEY.UNDO}${id}`;
  const undid = undidOf(store, id);
  const now = store.holdState(id);
  const until = (now === null ? store.now() : countsFrom(store, { id, at: now.at })) + REMOVAL_HOLD_MS;
  const asked = readUndo(store.syncRead((t) => t.get(key)) ?? undefined);
  // Every delete of it that isn't asked about yet: asked twice, it is one undo; deleted again in between, two.
  const fresh = undoneBy(store, id).flatMap((u) => {
    const asks = u.asks.filter((at) => !asked.actions.some((a) => a.id === u.id && a.heldAt === at));
    return asks.length === 0 ? [] : [{ id: u.id, asks }];
  });
  if (fresh.length > 0) {
    store.withAction(
      () => undefined,
      () => {
        const made = fresh.map((u) => ({ id: u.id, drafts: releaseDrafts(store, u.id, u.asks) }));
        const actions = [...asked.actions, ...made.flatMap((m) => m.drafts.map((d) => ({ action: d.id as string, id: m.id, heldAt: d.payload.heldAt })))];
        store.syncStep((t) => t.set(key, JSON.stringify({ log: t.log(), actions })));
        return made.flatMap((m) => m.drafts);
      },
    );
  }
  return { ok: false, reason: "waits-for-account", id, until, ...(undid.length === 0 ? {} : { undid }) };
}

/**
 * `undoing`: only these of its deletes are undone (an undo from another computer, which knew of those); one it didn't
 * know of stands, and the memory stays hidden. Absent: all of them. What went with one of them comes back from that one,
 * and stays hidden for any other, whether or not the memory itself does.
 */
export function releaseTogether(store: Store, id: string, opts: { actor?: string; undoing?: ReadonlySet<number> }): ReleaseOutcome {
  const doc = store.heldProse(id);
  const copies = oneDelete(store, id);
  const actor = opts.actor ?? "self";
  const likes = likesOf(store, id);
  const named = opts.undoing ?? (syncIsOn(store) ? new Set(asksOf(store, id).standing) : undefined);
  const letGo = (x: string, going: ReadonlySet<number> | undefined): "released" | "stands" | "no" => {
    if (!store.isHeld(x)) return "no";
    if (going === undefined) return store.appendRemovalRecord({ memoryId: x, stage: "released", actor, reason: HOLD_WHY }, { unless: () => !store.isHeld(x) }) === 0 ? "no" : "released";
    const { standing } = asksOf(store, x);
    const gone = standing.filter((at) => going.has(at));
    if (gone.length > 0) dropAsks(store, x, gone, actor);
    return gone.length < standing.length ? "stands" : "released";
  };
  return store.removalStep((): ReleaseOutcome => {
    const went = letGo(id, named);
    if (went === "no") {
      if (store.holdState(id) !== null) return { ok: false, reason: "already-erasing", id };
      return { ok: false, reason: store.deniedIds().includes(id) ? "already-removed" : "not-held", id };
    }
    // The copies its delete took come back with it. One deleted on its own before stays deleted.
    for (const x of copies) letGo(x, named);
    // And what was only hidden for being like it. `id` itself, hidden so, is kept by this undo.
    if (went === "released") {
      for (const x of likes) dropAsks(store, x, asksOf(store, x).standing, actor);
      letTravel(store, [id, ...likes]);
    }
    // Its card facts come back with it, unless another memory they came from is still held.
    if (named === undefined) for (const x of factsBack(store, [id, ...copies])) letGo(x, undefined);
    else for (const f of factsOf(store, [id, ...copies])) {
      const keep = factKeeps(store, f, (s) => asksOf(store, s).standing);
      const { standing } = asksOf(store, f);
      // Held for a memory deleted since, and not said so until now.
      for (const at of keep) addAsk(store, f, at, HOLD_WHY, actor);
      letGo(f, new Set(standing.filter((at) => !keep.has(at))));
    }
    if (!onAccount(store)) leftOut(store, [id, ...copies, ...store.cardFactsCiting(id, true)].filter((x) => store.holdState(x) === null));
    if (went === "stands") return { ok: false, reason: "not-held", id };
    return { ok: true, reason: "released", id, copies: copies.filter((x) => store.row(x) !== undefined), title: doc === null ? id : heldTitle(doc) };
  });
}

/**
 * HOW LONG A CLAIM STANDS before another sweep may take the hold again (R1,
 * R8): an erase that threw keeps its claim, and the memory stays hidden, so a
 * failure is tried again only after a backoff — an hour after the first
 * claim, doubling per try, at most a day — never every tick. A claim whose
 * process died mid-erase is taken again the same way. An erase runs seconds;
 * an hour is never a live eraser's.
 */
export const CLAIM_LEASE_MS = 60 * 60 * 1000;
export function claimRetryAfter(claims: number): number {
  return Math.min(CLAIM_LEASE_MS * 2 ** Math.max(0, claims - 1), REMOVAL_HOLD_MS);
}

/** When the sweep may next act on one active hold: its window's end, or a failed claim's backoff. */
export function holdNextAt(h: { at: number; claims: number; claimedAt: number | null; /** Another computer erased it. */ now?: boolean }): number {
  // The first `erasing` is only what the other computer said; after it come this one's own tries.
  if (h.now === true) return h.claims <= 1 || h.claimedAt === null ? (h.claimedAt ?? h.at) : h.claimedAt + claimRetryAfter(h.claims - 1);
  return h.claims === 0 || h.claimedAt === null ? h.at + REMOVAL_HOLD_MS : h.claimedAt + claimRetryAfter(h.claims);
}

/**
 * THE SWEEP'S CLAIM ON ONE HOLD (R1, fix round 2026-11-04): in ONE write
 * transaction, re-check that the id is still on its hold (not released, not
 * taken dark), that its time has come (`holdNextAt <= now`: the window passed,
 * or a failed claim's backoff), and append `erasing`. True: this caller, and
 * only this caller, erases it now. False: another eraser has it, it was
 * undone, or it is gone — the caller does nothing.
 *
 * `console`: the owner's `--confirm` finishing a hold at once — no window,
 * and only a claim older than `CLAIM_LEASE_MS` stands aside for it.
 */
export function claimHold(store: Store, id: string, now: number, opts: { actor?: string; console?: boolean } = {}): boolean {
  const claimable = (): boolean => {
    const held = store.holdState(id);
    if (held === null || (opts.console !== true && likeOf(store, id) !== null)) return false;
    const h = { ...held, at: countsFrom(store, held), now: erasedElsewhere(store, held) };
    if (h.now && (opts.console !== true || h.claims <= 1)) return holdNextAt(h) <= now;
    // Asked here too: an undo may have been asked for since the sweep made its list.
    if (opts.console !== true && !askedNow(store, held) && (undoWaits(store, id) || mayBeUndone(store, held, now))) return false;
    if (opts.console === true) return h.claims === 0 || h.claimedAt === null || now - h.claimedAt >= CLAIM_LEASE_MS;
    return holdNextAt(h) <= now;
  };
  return store.appendRemovalRecord(
    // A claim says why, as the last one did: cut short, it goes on by the same rule.
    { memoryId: id, stage: "erasing", actor: opts.actor ?? "self", reason: opts.console === true || askedNow(store, store.holdState(id)) ? ASKED_NOW : (saidElsewhere(store, store.holdState(id)) ?? HOLD_WHY) },
    { unless: () => !claimable(), at: now },
  ) > 0;
}

/** Was it asked for now, and cut short? By then no undo is taken, so no account is waited for: it goes at the next sweep. */
export function askedNow(store: Store, h: { id: string; claims: number } | null): boolean {
  return h !== null && h.claims > 0 && store.removalRecord(h.id).filter((r) => r.stage === "erasing").at(-1)?.reason === ASKED_NOW;
}

/** Was it erased on another computer? Then nothing is left to wait for, however often this one's own erase was cut short. */
const erasedElsewhere = (store: Store, h: { id: string; claims: number }): boolean => saidElsewhere(store, h) !== null;

/** That reason as it is on the record: of the end of a delete's 24 hours, or for good (`ELSEWHERE_FOR_GOOD`). */
export function saidElsewhere(store: Store, h: { id: string; claims: number } | null): string | null {
  const why = h === null || h.claims === 0 ? undefined : store.removalRecord(h.id).filter((r) => r.stage === "erasing").at(-1)?.reason;
  return why?.startsWith(ERASED_ELSEWHERE) === true ? why : null;
}

/** Its undo was asked for here and waits for the account: nothing erases it meanwhile. */
export function undoWaits(store: Store, id: string): boolean {
  return store.syncRead((t) => t.get(`${DELETE_KEY.UNDO}${id}`) !== undefined) === true;
}

/** An erase that began and never reached the memory's words (`unfinishedErases`), or nothing after them (`chasedUnsaid`). */
export interface UnfinishedErase {
  readonly id: string;
  readonly actor: "owner" | "self";
  /** The reason it was erased for, as its record has it. */
  readonly reason: string;
  /** How often a sweep has taken it up. */
  readonly tries: number;
  /** When it went dark, and the last thing its record says. */
  readonly at: number;
  readonly last: number;
  /** When the sweep may take it up. */
  readonly nextAt: number;
}

/**
 * ERASES CUT SHORT (2027-01-01): the id went dark, and the process died, or the
 * chase failed, before the row was blanked. The memory is out of every reader's
 * reach by then, so nobody asks for it again, and its hold is over, so no list
 * of holds has it: its words stayed in the database for good. What tells is the
 * row: dark, and still holding words. Blanking and `chased` are one write.
 *
 * Nothing here decides that a memory goes. Only the console's own removal writes
 * `dark`, after the owner's yes or a hold that ran out.
 *
 * It may also be an erase that is running now, so it is left alone for as long
 * as a claimed hold is (`CLAIM_LEASE_MS` from the last thing its record says,
 * longer after each try). The self page is never one: it is cleared, not erased.
 */
export function unfinishedErases(store: Store): UnfinishedErase[] {
  const rows = store["ops"].all<{ id: string; actor: string; reason: string | null; at: number; last: number; tries: number }>(
    `SELECT d.memory_id AS id, d.actor AS actor, d.reason AS reason, d.at AS at,
            (SELECT MAX(r.at) FROM removal_record r WHERE r.memory_id = d.memory_id) AS last,
            (SELECT COUNT(*) FROM removal_record r WHERE r.memory_id = d.memory_id AND r.stage = 'erasing' AND r.seq > d.seq) AS tries
       FROM removal_record d JOIN memories m ON m.id = d.memory_id
      WHERE d.stage = 'dark' AND (m.body <> '' OR m.content_hash <> '')
        AND d.seq = (SELECT MIN(x.seq) FROM removal_record x WHERE x.memory_id = d.memory_id AND x.stage = 'dark'
                       AND x.seq > COALESCE((SELECT MAX(y.seq) FROM removal_record y WHERE y.memory_id = d.memory_id AND y.stage = 'restored'), 0))
      ORDER BY d.seq`,
  );
  return rows.flatMap((r): UnfinishedErase[] => {
    const row = store.row(r.id);
    // One brought back since (an undo another computer took in time) is a memory again.
    if (row === undefined || isPageRow(row) || !store.isErased(r.id)) return [];
    return [{ id: r.id, actor: r.actor === "self" ? "self" : "owner", reason: r.reason ?? "", tries: r.tries, at: r.at, last: r.last, nextAt: r.last + claimRetryAfter(r.tries + 1) }];
  });
}

/** An erase whose row is blank and whose record hasn't come to `complete` (`chasedUnsaid`). */
export interface ChasedUnsaid extends UnfinishedErase {
  /** What its `chased` says wasn't reached, and can't be any more: it goes on the record's last line too. */
  readonly missed: string | null;
}

/**
 * Deletes of a memory that never was here, erased, and not said to be complete: its id is barred, and what hung on it here
 * or sync kept of it is out of the rows and maybe still in the files. The sweep that folds them says so (`deletes.ts#barId`).
 * Not one that is still to be chased, or that nobody who had its words has spoken of yet.
 */
export function absentUnsaid(store: Store): { readonly id: string; readonly reason: string }[] {
  return store["ops"].all<{ id: string; reason: string | null }>(
    `SELECT r.memory_id AS id, (SELECT d.reason FROM removal_record d WHERE d.memory_id = r.memory_id AND d.stage = 'dark' ORDER BY d.seq DESC LIMIT 1) AS reason
       FROM removal_record r LEFT JOIN memories m ON m.id = r.memory_id
      WHERE m.id IS NULL AND r.stage IN ('dark', 'chased') AND r.seq = (SELECT MAX(x.seq) FROM removal_record x WHERE x.memory_id = r.memory_id)`,
  ).filter((r) => store.syncRead((t) => t.get(`${DELETE_KEY.HANGS}${r.id}`) !== undefined || Number(t.get(`${DELETE_KEY.UNHEARD}${r.id}`) ?? 0) > store.now()) !== true)
    .map((r) => ({ id: r.id, reason: r.reason ?? "" }));
}

/**
 * DONE BUT FOR THE WRITE-AHEAD FILE (2027-01-01): what the record says of an erase whose every step was done, except that
 * the `-wal` could not be emptied, somebody having a read open on it. Beside a backup that is always so. It is a second
 * `chased` row, because a build from before this knows that stage and takes it as what it is: erased, not complete. Its
 * reason is these words and, for each file, the round its `-wal` was in (`store/write-ahead.ts`).
 */
const BESIDE = "done but for the write-ahead file: ";
export type BesideRounds = Readonly<Record<string, string>>;

/**
 * DONE BUT FOR WRITING ITS FILES ANEW (2027-01-02): every row is clear, and its words may still lie in pages no row points
 * at. A server has that done by a process of its own, a little later (`hosted/src/rewrite.ts`). A second `chased` row as
 * well, for the same reason. A build from before this does every step again.
 */
const FILES_DUE = "done but for writing its files anew";

/** An erase that waits for nothing but that. */
export interface BesideWait extends Omit<ChasedUnsaid, "nextAt"> {
  /** By the file's name in the store ("store", "index"). */
  readonly rounds: BesideRounds;
}

/** Say that this one waits for that alone. Nothing of it is done a second time. */
export function noteBeside(store: Store, id: string, actor: "owner" | "self", rounds: BesideRounds, opts: { unless: () => boolean; at: number }): void {
  store.appendRemovalRecord({ memoryId: id, stage: "chased", actor, reason: `${BESIDE}${Object.entries(rounds).map(([file, round]) => `${file} ${round}`).join(", ")}` }, opts);
}

/** Say that this one waits for its files to be written anew, and for nothing else. */
export function noteFilesDue(store: Store, id: string, actor: "owner" | "self", opts: { unless: () => boolean; at: number }): void {
  store.appendRemovalRecord({ memoryId: id, stage: "chased", actor, reason: FILES_DUE }, opts);
}

/** The erases waiting for that, oldest first. `seq`: of the line that says so; what was written anew after it is clear of this one. */
export function filesWaiting(store: Store): (Omit<ChasedUnsaid, "nextAt"> & { readonly seq: number })[] {
  return chasedRows(store).flatMap(({ beside, ...u }) => (beside === FILES_DUE ? [u] : []));
}

/** The note that the files are owed though no erase waits for it (`store/reflection-words.ts#FILES_OWED_KEY`), or null. */
export const filesOwed = (store: Store): string | null => store.getMeta(FILES_OWED_KEY) ?? null;

/** Words that left what sync keeps, or a row it changed, and are in the files still (`sync/delete-state.ts#owesFiles`): what it says, or null. One that waits for a `-wal` alone has nothing to write anew. */
export const owingToSync = (said: string | null | undefined): string | null => (said == null || said.startsWith(SYNC_BESIDE) ? null : said);

/** What a writing anew that begins now will have done. */
export interface FilesMark {
  /** The newest line of the removal record. */
  readonly seq: number;
  /** `FILES_OWED_KEY`. */
  readonly owed: string | null;
  /** What sync says the files are owed for, if anything (`owingToSync`). */
  readonly sync: string | null;
}
/** Read from the database itself: no store is opened, and no day is lived. */
export function filesMark(database: string): FilesMark {
  const db = openDb(database, { busyTimeoutMs: 100 });
  try {
    return {
      seq: db.get<{ seq: number | null }>("SELECT MAX(seq) AS seq FROM removal_record")?.seq ?? 0,
      owed: db.get<{ value: string }>("SELECT value FROM meta WHERE key = ?", FILES_OWED_KEY)?.value ?? null,
      sync: owingToSync(peek(db, DELETE_KEY.RECLAIM)),
    };
  } finally {
    db.close();
  }
}

/** The erases waiting for that alone, oldest first. `at` is since when. */
export function besideWaiting(store: Store): BesideWait[] {
  return chasedRows(store).flatMap(({ beside, seq: _, ...u }) => (beside === null || beside === FILES_DUE ? [] : [{ ...u, rounds: Object.fromEntries(beside.slice(BESIDE.length).split(", ").map((x) => x.split(" ") as [string, string])) }]));
}

/**
 * Erases whose row is blank and whose record hasn't come to `complete`: the process died, or a step that follows the
 * blanking could not be done (the console's `AFTER`). Words of theirs may be anywhere those steps clean, so a
 * sweep does every one of them again before it says `complete`, for the reason and the actor of the erase. This is the
 * record alone, so one a build from before this left at `chased` is among them, however long ago. One running now looks
 * the same, and is left alone as long as an unfinished one is. One that waits only for the write-ahead file isn't here:
 * there is no step to do again (`besideWaiting`).
 */
export function chasedUnsaid(store: Store): ChasedUnsaid[] {
  return chasedRows(store).flatMap(({ beside, seq: _, ...u }) => (beside === null ? [{ ...u, nextAt: u.last + claimRetryAfter(u.tries + 1) }] : []));
}

/** Every erase past the blanking and short of `complete`. `beside`: its last row (`seq`), when that says what alone it waits for. */
function chasedRows(store: Store): (Omit<ChasedUnsaid, "nextAt"> & { readonly beside: string | null; readonly seq: number })[] {
  return store["ops"]
    .all<{ id: string; actor: string; reason: string | null; missed: string | null; beside: string | null; seq: number; at: number; last: number; tries: number }>(
      `WITH s AS (SELECT memory_id AS id, MAX(at) AS last,
                         MIN(CASE WHEN stage = 'dark' THEN seq END) AS dark,
                         MAX(CASE WHEN stage = 'chased' AND substr(COALESCE(reason, ''), 1, ${String(BESIDE.length)}) <> '${BESIDE}' AND COALESCE(reason, '') <> '${FILES_DUE}' THEN seq END) AS chased,
                         MAX(seq) AS newest,
                         MAX(CASE WHEN stage = 'complete' THEN seq END) AS said
                    FROM removal_record GROUP BY memory_id)
       SELECT s.id AS id, c.actor AS actor, d.reason AS reason, c.reason AS missed, s.last AS last,
              CASE WHEN n.stage = 'chased' AND n.seq > c.seq THEN n.reason END AS beside, s.newest AS seq,
              CASE WHEN n.stage = 'chased' THEN n.at ELSE c.at END AS at,
              (SELECT COUNT(*) FROM removal_record r WHERE r.memory_id = s.id AND r.stage = 'erasing' AND r.seq > s.chased) AS tries
         FROM s JOIN memories m ON m.id = s.id JOIN removal_record c ON c.seq = s.chased JOIN removal_record d ON d.seq = s.dark
              JOIN removal_record n ON n.seq = s.newest
        WHERE m.body = '' AND m.content_hash = '' AND s.chased > COALESCE(s.said, 0)
        ORDER BY c.seq`,
    )
    .map((r) => ({ id: r.id, actor: r.actor === "self" ? "self" : "owner", reason: r.reason ?? "", missed: r.missed, beside: r.beside, seq: r.seq, tries: r.tries, at: r.at, last: r.last }));
}

/** Take up one erase cut short: true for one caller only, as `claimHold` is. */
export function claimUnfinished(store: Store, id: string, now: number): boolean {
  return store.appendRemovalRecord(
    { memoryId: id, stage: "erasing", actor: "self", reason: "an erase cut short, taken up again" },
    { unless: () => ![...unfinishedErases(store), ...chasedUnsaid(store)].some((u) => u.id === id && u.nextAt <= now), at: now },
  ) > 0;
}

export interface HeldItem {
  readonly id: string;
  readonly title: string | null;
  readonly heldAt: number;
  readonly erasableAt: number;
}

/**
 * The holds waiting, with their titles and when each may be erased: the
 * `deleted` handle's list. A person card's fact held with the memory it came
 * from isn't one of them: it goes and comes back with that memory. One deleted
 * on its own is, without its words (`dream/cards.ts`). A joined copy held with
 * its memory isn't one either (`heldWith`). `title` null: it was deleted without
 * being named, so it isn't named here, in this chat or another.
 */
export function heldList(store: Store): HeldItem[] {
  const denied = new Set(store.deniedIds());
  return store.pendingHolds().flatMap((h): HeldItem[] => {
    // Nor one that was never here: there is nothing to show of it, and its undo is where it was deleted.
    if (heldWith(store, h.id) !== null || store.row(h.id) === undefined || likeOf(store, h.id) !== null) return [];
    const at = { heldAt: h.at, erasableAt: countsFrom(store, h) + REMOVAL_HOLD_MS };
    const fact = cardFactOf(store.row(h.id));
    if (fact !== null) return fact.sources.some((s) => denied.has(s) || denied.has(store.row(s)?.superseded_by ?? "")) ? [] : [{ id: h.id, title: "a fact on a person's card", ...at }];
    if (heldUnnamed(store, h.id)) return [{ id: h.id, title: null, ...at }];
    const doc = store.heldProse(h.id);
    return [{ id: h.id, title: doc === null ? h.id : heldTitle(doc), ...at }];
  });
}

export interface LikeItem {
  readonly id: string;
  readonly title: string;
  /** The deleted memory it says nearly the same as. */
  readonly like: string;
  readonly hiddenAt: number;
  /** It was being sent when the delete came: another computer may have it, and show it. */
  readonly maybeSent: boolean;
}

/** What is hidden on this computer for saying nearly what a deleted memory did, until the person keeps it or lets it go. */
export function likeList(store: Store): LikeItem[] {
  return store.pendingHolds().flatMap((h): LikeItem[] => {
    const like = likeOf(store, h.id);
    const doc = like === null ? null : store.heldProse(h.id);
    return like === null || doc === null ? [] : [{ id: h.id, title: heldTitle(doc), like, hiddenAt: h.at, maybeSent: store.syncRead((t) => t.whyHere(h.id)) === LIKE_MAYBE }];
  });
}

/**
 * The holds the sweep may try at `now`, oldest first: the window passed, or a
 * failed claim's backoff did. Only a LIST — each id is claimed again, in its
 * own transaction, right before its erase (`claimHold`); between this read and
 * that claim an undo may land, and then the claim finds nothing.
 */
export function dueHolds(store: Store, now: number): { id: string; at: number; claims: number }[] {
  // A copy held with another goes in that one's erase, never on its own: an undo that lands between would keep half.
  return ownHolds(store)
    .filter((h) => {
      const gone = erasedElsewhere(store, h);
      return holdNextAt({ ...h, at: h.from, now: gone }) <= now && (gone || askedNow(store, h) || (!undoWaits(store, h.id) && !mayBeUndone(store, h, now)));
    })
    .map((h) => ({ id: h.id, at: h.at, claims: h.claims }));
}

/** The deletes this computer doesn't finish by its own clock: others have heard of them, and it may not have heard of an undo. */
export const deletesThatWait = (store: Store): string[] => (syncIsOn(store) ? ownHolds(store).filter((h) => h.claims === 0 && mayBeUndone(store, { id: h.id, at: h.at }, store.now())).map((h) => h.id) : []);

/**
 * HOW LATE AN ERASE MAY RUN BEFORE IT IS SAID OUT LOUD (ROADMAP 11:55): a hold
 * still active this long after its 24 hours is overdue — the sweep never ran
 * (local: no session since), or its erase keeps failing. Doctor names it on
 * local; hosted logs a codes-only line once per hold.
 */
export const REMOVAL_OVERDUE_MS = 48 * 60 * 60 * 1000;

/** How long an erase may wait for the write-ahead file alone before that is said out loud. */
export const BESIDE_OVERDUE_MS = 24 * 60 * 60 * 1000;

/**
 * Active holds that are OVERDUE at `now`, oldest first: more than
 * `REMOVAL_OVERDUE_MS` past their erase time, or CLAIMED and not finished
 * past the claim's lease (an erase that failed, or whose process died) —
 * a claimed hold has left the `deleted` list and the wake's count, so this is
 * where it is still seen (review of 474db3cf, R1-a). A claim younger than the
 * lease is an erase running now, and is not.
 *
 * And erases cut short or failing (`unfinishedErases`, and `blanked` the ones
 * that got past the row: `chasedUnsaid`), which are on no hold: once a sweep has
 * taken one up, or its time to be taken up is here. One that waits only for the write-ahead file (`beside`) is as it
 * should be next to a backup, and is told once that has lasted more than `BESIDE_OVERDUE_MS`.
 */
export function overdueHolds(store: Store, now: number): { id: string; at: number; claims: number; unfinished?: true; blanked?: true; beside?: true }[] {
  const due = (u: UnfinishedErase): boolean => u.tries > 0 || now - u.last >= CLAIM_LEASE_MS;
  const cut = unfinishedErases(store).filter(due);
  const behind = chasedUnsaid(store).filter(due);
  const beside = [...besideWaiting(store), ...filesWaiting(store)].filter((w) => now - w.at > BESIDE_OVERDUE_MS);
  const late = ownHolds(store)
    .filter(
      (h) =>
        (h.from + REMOVAL_HOLD_MS + REMOVAL_OVERDUE_MS <= now && !mayBeUndone(store, h, now)) ||
        (h.claims > 0 && h.claimedAt !== null && now - h.claimedAt >= CLAIM_LEASE_MS),
    )
    .map((h) => ({ id: h.id, at: h.at, claims: h.claims }));
  return [...late, ...cut.map((u) => ({ id: u.id, at: u.at, claims: u.tries + 1, unfinished: true as const })), ...behind.map((u) => ({ id: u.id, at: u.at, claims: u.tries + 1, unfinished: true as const, blanked: true as const })), ...beside.map((w) => ({ id: w.id, at: w.at, claims: w.tries, unfinished: true as const, beside: true as const }))];
}

/** Recall's handle for the holds waiting (HD1): each by title, with when it goes, to undo one. */
export const DELETED_HANDLE = "deleted";

/**
 * The wake's count of a chat's deletes still on their hold (HD1): a count,
 * never titles — titles would show again what was asked gone. Null at none.
 * The line both wakes carry: the MCP `wake` and Claude Code's session start.
 */
export function heldWakeLine(n: number): string | null {
  if (n <= 0) return null;
  return `${n === 1 ? "1 memory" : `${String(n)} memories`} deleted in chat ${n === 1 ? "is" : "are"} waiting to be erased: recall "${DELETED_HANDLE}" to see or undo.`;
}
