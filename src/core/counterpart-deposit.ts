/** `Counterpart`'s deposit: the gate's record, the update guard, and carrying facts, reminders and threads onto what is written (bodies moved out of `counterpart.ts`, 2026-10-11; the class keeps a delegate for each). */
import { batteryGate } from "./bridge.js";
import { CLAIMED_DEFAULT_META_KEY, mintProposal, NOT_CARRIED_REMIND_META, settlesWhenOf, THREAD_MOVED_TO_META_KEY, THREAD_REOPENED_BY_META_KEY, UNRESOLVED_META_KEY } from "./mint.js";
import { nightClosedOf, reopenNightClosed } from "./open-close.js";
import type { MintResult } from "./mint.js";
import { BROUGHT_BACK_EVENT, bringBackForgotten, higherSalience, inItsPlace, whyNotBroughtBack } from "./bring-back.js";
import { rowToSalience } from "./store/operational.js";
import { screenTags } from "./tag-screen.js";
import { lineOf } from "./fit/index.js";
import { CUE_MODE_META, RECURRING_META, cueModeOf, recurrenceOf, dateWasPatch, DATE_FROM_META, DATE_LINEAGE_MAX, DATE_MOVED_TO_META, QUIETED_SAID_BY_META } from "./prospective/index.js";
import type { ReminderEnd } from "./prospective/index.js";
import { OCCURRENCE_OF_META } from "./store/index.js";
import { MADE_OF_ONLY_HERE, ONLY_HERE, isOnlyHere } from "./sync/made-from.js";
import { cameSaying } from "./sync/came-saying.js";
import { contentHashOf, errCode, OWN_PLUMBING_META_KEY, ownPlumbingCue, prepareProposal, settleProposal } from "./remember/index.js";
import type { OwnPlumbingCue, Proposal, SubmitContext, SubmitResult, ProposalSource } from "./remember/index.js";
import {
  settleMovedReminder,
  expireUnanswerableSlots,
  detectSlot,
  detectRetelling,
  proposeSlot,
  settle as settlePair,
  RETELL_SOURCE,
  closeSameness,
  updateRelatedness,
  guardBar,
  heldView,
  CONTRADICTION_HELD_EVENT,
  REMINDER_SPENT_BY_META,
} from "./reconsolidation.js";
import type { SlotOutcome, HeldUpdate } from "./reconsolidation.js";
import { isDay, localDate, occurrenceOnOrAfter, parseCalendarDate } from "./time.js";
import type { Recurrence } from "./time.js";
import { markWakeBehind } from "./self/index.js";
import { ownerNames } from "./sleep/index.js";
import { isBeliefRow } from "./recall/index.js";
import { headOf, notCurrent } from "./recall/standing.js";
import { noteCloseHintTaken } from "./close-hint.js";
import { dateLeftOnOf, doneCarried, holdsUntilOf, livedOn } from "./types.js";
import { relayHolds, sameMemoryOf } from "./same-links.js";
import { TUNABLES as REMEMBER_TUNABLES } from "./remember/tunables.js";
import { namedOtherDays } from "./date-hint.js";
import { HOST_META_KEY, READER_US_META_KEY, isCounterpartIdentityRow, isReaderHostRow, readerSelfOfRow, readerUsOfMeta, readerUsOfRow } from "./reader-note.js";
import { PLAN_STATUSES, statusOf, inheritFrom, occurredOnOf, saidByOf } from "./store/index.js";
import type { AboutMark, MemoryRow, Inherited, MemoryStatus, PutInput, SaidBy } from "./store/index.js";
import type {
  DepositContext,
  SessionEndDepositContext,
  DepositResult,
  DepositReason,
  SentFacts,
  DepositFacts,
  DepositTags,
  DepositPerson,
  FactField,
  ThreadRefusal,
  ReminderCarryPlan,
  DepositReminder,
  DepositOccurrence,
} from "./counterpart-types.js";
import { GATE_DEPOSIT_EVENT, gateDepositRecord } from "./counterpart-events.js";
import type { Counterpart } from "./counterpart.js";
import { TUNABLES as SCHEMAS_TUNABLES } from "./schemas/index.js";
import { placeTaken, sayOnCard } from "./dream/cards.js";
import type { CardSaid } from "./dream/cards.js";
import { firstLine, reflectedTitle } from "./dream/reflect.js";

/** A proposal without its `how`: its declaration links and settles nothing (`revision.ts`). */
function withoutHow(p: Proposal): Proposal {
  const { how: _how, ...rest } = p;
  void _how;
  return rest as Proposal;
}

/** A proposal without its `updates` (a held one, `Counterpart#guardUpdate`): a new memory, linked to nothing. */
function withoutUpdates(p: Proposal): Proposal {
  return { ...withoutHow(p), updates: null };
}

/** Did a mint that threw leave its memory? The row names its proposal in `origin_ref`. Never throws. */
function mintLanded(cp: Counterpart, proposalId: string): boolean {
  try {
    return mintedFrom(cp, proposalId).length > 0;
  } catch {
    return false;
  }
}

/**
 * ONE `gate.deposit` ROW PER DEPOSIT THAT REACHED THE BATTERY — the authored
 * door's half of the gate log (replay INTERFACE-GAPS §2a).
 *
 * WHEN NOTHING IS WRITTEN, and why that is the honest answer rather than a
 * hole: `records` is empty exactly when no battery ran. An observer stood
 * down, intake found the draft malformed, the content was already deposited,
 * or the gate itself threw — all four are decided before or instead of the
 * battery (`remember/` NOTES §7's rejection ordering), and a row claiming five
 * clear gates for a draft no gate ever saw would be worse than no row (scar
 * §2.4). Those outcomes keep the in-process `counterpart.deposit.refused`
 * event they have always had.
 *
 * **NO `dedupKey`, AND THAT IS THE WHOLE DIFFERENCE FROM `gate.chunk`.**
 * `store.pruneEvents` exempts a latched row by construction — a latch is the
 * replay anti-double-append, so sweeping one would let a replayed day re-record
 * what the store already accounted for. That price is right for `gate.chunk`,
 * whose writer is the crash fallback and whose ordinary rate is zero rows a
 * day. It is wrong here: the authored door fires at every session end and
 * every jot, so a latch would put a permanently un-sweepable row on the
 * busiest write path in the system. Unlatched, this row is the same class as
 * `recall.decision`, which made exactly this call for exactly this reason
 * (replay INTERFACE-GAPS §7, "no retention rule was added").
 *
 * **AND THE HONEST HALF, NOW CLOSED: the events table IS swept.** When this
 * row was added, `Store.pruneEvents()` existed, was tested, and had NO caller
 * anywhere in `src/` — "unlatched" bought eligibility, not deletion (filed as
 * `src/core/sleep/NOTES.md` §13). Since 2026-09-05 sleep's `log` phase calls
 * it as the cycle's last step: this row leaves the log once it is older than
 * the store's window (90 lived days by default), at most `BUDGETS.log` rows a
 * pass (`sleep/CONTRACT.md` §5 G16, `sleep/NOTES.md` §15).
 *
 * What the latch would have bought is bought elsewhere anyway: an accepted
 * deposit cannot repeat, because `remember/`'s content ledger refuses a second
 * deposit of the same text in the same scope before the battery is called. A
 * refused one CAN repeat, and two refusals are honestly two events.
 */
export function recordDeposit(
  cp: Counterpart,
  result: SubmitResult,
  ctx: DepositContext,
  source: ProposalSource,
  mint: { id: string } | null,): void {
  // `records` is non-empty exactly when the battery ran, and the battery runs
  // only after intake has parsed a kind — so this is a NARROWING, not a
  // default. A null here would mean the two facts disagreed.
  if (cp.observer || result.records.length === 0 || result.kind === null) return;
  const day = cp.store.livedDay();
  const secrets = result.records.find((r) => r.gate === "secrets");
  const contentHash = secrets !== undefined && secrets.gate === "secrets" ? secrets.contentHash : null;
  // TELEMETRY NEVER BREAKS THE DOOR. This runs AFTER the mint on the accept
  // arm, so a throwing log write would turn a memory that is already on disk
  // into a failed deposit the caller retries — the worst possible trade for a
  // row whose only job is to be readable later. The failure is emitted, not
  // swallowed silently (scar §2.4 again: a missing row must be explainable).
  try {
    cp.store.appendEvent({
      name: GATE_DEPOSIT_EVENT,
      day,
      ref: contentHash,
      payload: gateDepositRecord(result.records, result.channels, {
        source,
        session: ctx.session,
        scope: ctx.scope,
        day,
        // THE GATE'S VERDICT, not the deposit's fate. With records in hand
        // the only reachable reasons are ACCEPTED, GATE_REJECTED and
        // IO_FAILED — and IO_FAILED is a clean gate whose ledger write then
        // failed. Deriving this from `mint !== null` instead recorded that
        // case as `refused: 1` with an empty `blockedBy` and no rejecting
        // gate: a refusal with no reason, which is the one shape a refusal
        // distribution must never contain. `accepted: 1, memoryId: null` is
        // the IO-failed signature, and it is legible as exactly that.
        accepted: result.reason !== "GATE_REJECTED",
        memoryId: mint?.id ?? null,
        kind: result.kind,
        // The refusal arm's WHOLE list, not just the first reason — the exact
        // thing the old `{gate, reason}` seam could not carry.
        blockedBy: result.blockedBy,
      }),
    });
  } catch (err) {
    cp["emit"]("counterpart.deposit.record.failed", undefined, {
      source,
      accepted: mint !== null,
      error: errCode(err),
    });
  }
}

/** What the secrets gate took out, by family, from its own record: never a second scan, never a value. */
function redactedOf(result: SubmitResult): { redacted?: readonly string[] } {
  const secrets = result.records.find((r) => r.gate === "secrets");
  const families = secrets !== undefined && secrets.gate === "secrets" ? [...new Set(secrets.findings.map((f) => f.family))] : [];
  return families.length === 0 ? {} : { redacted: families };
}

/**
 * The authored path, end to end: intake → the encode battery (per proposal,
 * via `bridge.batteryGate()`) → `updates:` resolution against the real store →
 * coverage → mint, with the channel engine-set to `authored`.
 */
export async function deposit(
  cp: Counterpart,
  draft: unknown,
  source: ProposalSource,
  ctx: SessionEndDepositContext,): Promise<DepositResult> {
  const none = (reason: DepositReason, gate: string | null = null): DepositResult => ({
    deposited: false,
    reason,
    memoryId: null,
    proposal: null,
    mint: null,
    gate,
    covers: [],
  });

  // SAID AGAIN AFTER A DELETE (1c, 2026-12-16): a prior whose memory the
  // person deleted (held, or erased) is no repeat, for an awake write. A
  // write-up or the night's catch-up still treats those words as said: a
  // batch retelling an old transcript is not the person saying it again, and
  // a night must never bring back what they erased. Built once, on the first
  // matching prior, from the deny side (`deniedIds` → the row's `origin_ref`:
  // an erase keeps lineage). Only an id actually denied frees its proposal: a
  // row that is not there (a mint that failed) still reads as a repeat.
  const awakeWrite = ctx.writeUp === undefined && ctx.night !== true;
  let deleted: ReadonlySet<string> | null = null;
  const deletedPrior = (proposalId: string): boolean => {
    if (!awakeWrite) return false;
    deleted ??= deletedProposals(cp);
    return deleted.has(proposalId);
  };
  const forgotten: { id: string; proposal: string }[] = [];
  let repeated: string | null = null;
  let overNewer = false;
  const came: string[] = [];
  // ONE RULE for words said before, here or on another computer: are the memories of theirs (`ids`) a repeat still?
  const saidBefore = (ids: readonly string[], proposal: string, hash: string): boolean => {
    const id = forgottenOf(cp, ids);
    if (id !== null) forgotten.push({ id, proposal });
    if (id !== null) return false;
    const freed = freedOfNewer(cp, ids, draft);
    if (freed === "named") overNewer = true;
    if (freed !== null) return false;
    repeated = hash;
    return true;
  };
  const submit: SubmitContext = {
    session: ctx.session,
    scope: ctx.scope,
    source,
    gate: batteryGate(cp["vectors"]),
    ...(ctx.ownSpanHash === undefined ? {} : { ownSpanHash: ctx.ownSpanHash }),
    ...(ctx.cover === undefined ? {} : { cover: ctx.cover }),
    resolveUpdates: (declared, content) => cp["resolveUpdatesFor"](ctx.scope, declared, content),
    // A READER'S NOTE NEVER BLOCKS THE COUNTERPART'S OWN WRITE (option B,
    // 2026-11-10): the same words from the counterpart's host land as its own.
    // The other way round (a reader repeating the counterpart) stays a repeat.
    // NOR DOES ANOTHER DATE FOR THE SAME WORDS (2026-12-26, `redates`): `updates` names the memory that holds them.
    // Not from a reader host: it doesn't change what the counterpart knows.
    // NOR DO WORDS WHOSE MEMORY WAS FORGOTTEN (2027-01-02, `bring-back.ts`), said again awake by the counterpart's own
    // host: that memory comes back below, in the mint's place. Asked after the delete, whose words make a new one.
    // A reader host brings back its own note the same way, and no memory of the counterpart's.
    // NOR OLD WORDS SAID AGAIN ONCE THEIR REPLACEMENT IS GONE, or said over it (2027-01-02, `freedOfNewer`).
    repeats: (prior: { id: string; contentHash: string }) => {
      if (deletedPrior(prior.id)) return false;
      if (ctx.host !== undefined ? !mintedByHost(cp, prior.id, ctx.host) : mintedReaderNote(cp, prior.id) || redates(cp, draft, ctx.facts?.occurredOn, prior)) return ctx.host !== undefined;
      if (!awakeWrite) return true;
      return saidBefore(mintedFrom(cp, prior.id), prior.id, prior.contentHash);
    },
    // NOR IS A MEMORY FROM ANOTHER COMPUTER NEWS HERE (2027-01-02): this one has it, though nobody said it here. The
    // same rule, one by one. Put away with nothing in its place, or deleted: new, as the others will have it.
    known: (content) => {
      try {
        const hash = contentHashOf(content);
        return cameFromElsewhere(cp, content, draft, ctx).filter((id) => {
          came.push(id);
          if (!awakeWrite) return true;
          if (isDenied(cp, id) || goneWithNothing(cp, id)) return false;
          // A reader host brings back its own note, and repeats any other.
          if (ctx.host !== undefined && !hostsOwn(cp, id, ctx.host)) return true;
          return saidBefore([id], claimedUnder(cp, id), hash);
        }).length > 0;
      } catch {
        return false;
      }
    },
  };
  // The claim waits for the memory (`settleProposal`, below the mint).
  let result = await prepareProposal(cp.spans, draft, submit);

  if (!result.accepted || result.proposal === null) {
    const reason: DepositReason =
      result.reason === "OBSERVER"
        ? "observer"
        : result.reason === "MALFORMED"
          ? "malformed"
          : result.reason === "DUPLICATE_CONTENT"
            ? "duplicate-content"
            : result.reason === "GATE_REJECTED"
              ? "gate-rejected"
              : result.reason === "GATE_FAILED"
                ? "gate-failed"
                : "io-failed";
    cp["emit"]("counterpart.deposit.refused", undefined, {
      source,
      reason,
      gate: result.gate,
      malformed: result.malformed,
    });
    cp["recordDeposit"](result, ctx, source, null);
    const replaced = reason === "duplicate-content" && repeated !== null ? replacedOf(cp, ctx.scope, repeated, came) : null;
    return { ...none(reason, result.gate), malformed: result.malformed, ...redactedOf(result), ...(replaced === null ? {} : { replaced }) };
  }

  // THE FORGOTTEN MEMORY THESE WORDS BRING BACK, the latest said, while it still holds them (compared as the ledger does,
  // or another capital would make a second memory beside the one another computer still has live; a gate that reads them
  // otherwise today, or a revise, left other words there: then these are a new memory). The claim goes under the
  // proposal that minted it: removal finds these words by it, and the next repeat finds the memory. An `updates` at
  // the memory itself says the same as none; one at another memory stands.
  const back = forgotten.reverse().find((f) => contentHashOf(cp.store.row(f.id)?.body ?? "") === contentHashOf(result.proposal?.content ?? "")) ?? null;
  if (back !== null) {
    const own = result.proposal.updates?.resolved === back.id || (draft as { updates?: unknown }).updates === back.id;
    result = { ...result, proposal: { ...(own ? withoutUpdates(result.proposal) : result.proposal), id: back.proposal } };
  }
  if (result.proposal === null) return none("io-failed");
  let broughtBack: NonNullable<DepositResult["broughtBack"]> | null = null;

  // THE UPDATE GUARD (2026-10-09), before anything reads the address: a
  // `changed` or `corrected` at a memory that looks unrelated is HELD. The
  // proposal goes on without its `updates`, so nothing is linked, carried
  // over, closed or settled; the hold is recorded and handed back.
  // A READER HOST NEVER REVISES THE COUNTERPART'S IDENTITY (option B,
  // 2026-11-10): an `updates` at a memory about me or us, a core one or a
  // belief goes on without it, so nothing is linked, carried, closed, faded or
  // settled; the new memory is the reader's own note, and the result says why.
  const readerHeld = ctx.host === undefined ? null : readerIdentityTarget(cp, result.proposal);
  // Nor held: old words sent over the memory that took their place are about the same thing, however few words they share.
  const held = readerHeld === null && !overNewer ? await cp["guardUpdate"](result.proposal, ctx) : null;
  let carry = cp["carryReminder"](held === null && readerHeld === null ? result.proposal : withoutUpdates(result.proposal), ctx.facts?.status ?? null, ctx.at ?? null);
  // v12: the writer's three fields, a revision's carried over where unsent.
  // A plan status is dropped by a close in words at a DATED memory (its reminder, or a repeat's occurrence),
  // or at an OPEN ITEM, dated or not (W1, 2026-12-20): there the flag can only close it.
  const targetDated = carry.from !== null || carry.occurrence !== undefined;
  const closesInWords = closesInWordsAt(cp, carry.proposal, targetDated);
  const carried = cp["carryFacts"](carry.proposal, ctx.facts, targetDated || closesInWords, ctx.writeUp?.happenedOn);
  // A READER HOST NEVER WRITES `said_by = self` (CX2 fix round, `reader-note.ts`):
  // in this store `self` is the counterpart, so not even one a revision would carry.
  const facts = carried !== null && ctx.host !== undefined && carried.saidBy === "self" ? { ...carried, saidBy: null } : carried;
  // WHO SAID IT DECIDES HOW IT SPEAKS (P8 lane W): after the carry, so a
  // revision that leaves `saidBy` out is judged by the speaker it carries.
  // The memory it revises, after the update guard (a held `updates` names none).
  const revised = carry.proposal.updates?.resolved ?? null;
  if (carried?.dateLeft !== undefined) carry = { ...carry, proposal: { ...carry.proposal, dateLeft: carried.dateLeft } };
  const quieted = speakerQuiets(cp, carry, facts?.saidBy ?? null, ctx.saidByUnread === true, revised);
  if (quieted) carry = { ...carry, proposal: { ...carry.proposal, remind: "quiet", remindQuieted: true } };
  // NOT CONFIRMED STAYS NOT CONFIRMED (review of #960): a revision of a quieted
  // item that stays quiet carries the mark, unless the owner said it. Only the
  // owner clears it: a `self` revision doesn't clear the assistant's own inference.
  else if (carriedQuietMark(cp, carry, revised, facts?.saidBy ?? null)) carry = { ...carry, proposal: { ...carry.proposal, remindQuieted: true } };
  const withFacts: Proposal = facts === null ? carry.proposal : { ...carry.proposal, facts: { ...(facts.occurredOn === null ? {} : { occurredOn: facts.occurredOn }), ...(facts.saidBy === null ? {} : { saidBy: facts.saidBy }), ...(facts.status === null ? {} : { status: facts.status }) } };
  // Its title, a revision's carried over when none was sent — unless this
  // write closes a dated memory (2026-10-14).
  // A `done` revision closes too, for the title (review of #493): "Plan: X"
  // on the memory that says X was done reads as still open.
  // A repeat's occurrence closed in words (`unresolved: false`, 2026-11-19)
  // closes too: "Sweep the kiln room" on the memory that says it was swept
  // this time reads as the reminder itself, as it does after a `done`.
  // A MOVED occurrence (2026-12-04) closes nothing for the title: the one-off
  // on the new day is the reminder, this once, and keeps its words.
  // A date left behind because the words name another day is no close (DB4): the title carries.
  // A close in words with no status sent (W1, 2026-12-20) closes too, where
  // it drops a plan status (a dated memory, or an open item dated or not):
  // "X waits on Y" on the memory that says "Done: X" reads as still waiting.
  // A status sent beside the flag is the writer's word.
  const closes =
    (carry.from !== null && carry.proposal.eventDate === null && carry.namedOther === undefined) ||
    (carry.occurrence !== undefined && carry.occurrence.movedTo === undefined) ||
    ctx.facts?.status === "done" ||
    (closesInWords && (ctx.facts?.status === undefined || ctx.facts.status === null));
  const titled = carryTitle(cp, withFacts, closes);
  const titledProposal: Proposal = titled.carried === undefined && titled.own === undefined ? withFacts : { ...withFacts, title: titled.carried?.title ?? titled.own ?? null };
  // v14, lane B: its tags, a revision's carried over when none were sent.
  const tags = carryTags(cp, carry.proposal, ctx.tags);
  const tagged: Proposal =
    tags === null || tags.tags.length === 0
      ? titledProposal
      : { ...titledProposal, tags: tags.tags, tagsVia: tags.from === null ? "write" : "carried" };
  // AN OPEN ITEM STAYS OPEN UNLESS THE WRITE CLOSES IT (UR1, 2026-12-06):
  // `unresolved` left out at an open item is carried over, as `about`, the
  // date and the title are; a `done` with no `unresolved` closes it. Read as
  // if sent, so `carrySettles` and `closeThread` below move the thread whole.
  const threadCarry = carryThread(cp, tagged, ctx.facts?.status ?? null, carry.occurrence !== undefined);
  const threaded: Proposal = threadCarry === null ? tagged : threadCarry.proposal;
  // What would settle it, a carried-on thread's kept when none was sent (S1).
  const settles = carrySettles(cp, threaded);
  const settled: Proposal = settles === null ? threaded : { ...threaded, settlesWhen: settles };
  // NO HOLDS-UNTIL ON A CLOSE (FL3, review of #1022, F4): a write that is not
  // open but revises an open item (carried closed, or closed by
  // `unresolved: false`) or says `done` would keep the item's trigger as what
  // it holds until. The phrase is the item's, not a condition on this memory.
  const closesItem = !settled.unresolved && typeof settled.settlesWhen === "string" && (ctx.facts?.status === "done" || threadCarry !== null || revisesOpen(cp, settled));
  const { settlesWhen: _itemTrigger, ...unheld } = settled;
  void _itemTrigger;
  const minting: Proposal = closesItem ? unheld : settled;
  // What it is about, a revision's carried over when none was sent (2026-10-11).
  const carriedAbout = cp["carryAbout"](carry.proposal, ctx.about);
  // THIS SYSTEM'S OWN PLUMBING (2026-11-04, TC1): a subject that is a refused
  // call, a prompt or the session's own limits keeps no date, thread or me/us.
  const plumbing = ownPlumbingOf(cp, minting, carry.from, ctx.about, carriedAbout?.about ?? null);
  const minting2: Proposal = plumbing === null ? minting : plumbing.proposal;
  const unplumbed = plumbing !== null && carriedAbout !== null && plumbing.aboutRefused === carriedAbout.about ? null : carriedAbout;
  const sentAbout = plumbing !== null && plumbing.aboutRefused !== null && plumbing.aboutRefused === ctx.about ? undefined : ctx.about;
  // A READER HOST'S REVISION (2026-11-09, CX2, `reader-note.ts`): a write from a
  // host whose model is not the counterpart never takes `me` from the memory it
  // revises — that would put the reader's words in the counterpart's identity —
  // so an inherited `me` makes it the reader's note about itself, as a sent one
  // does at the door. And a note about itself carries no `me` or `us` at all.
  // A READER'S REVISION OF ITS OWN NOTE stays its own (review of a7c9bd74):
  // the note carries no mark to inherit, so its kind — about itself, or itself
  // and the owner — is read off the note it revises, when no mark was sent.
  const ownTarget =
    ctx.host !== undefined && (ctx.about === undefined || ctx.about === null) && ctx.readerSelf === undefined && readerUsOfMeta(ctx.readerMeta ?? null) === null
      ? (carry.proposal.updates?.resolved ?? null)
      : null;
  const ownRow = ownTarget === null ? undefined : cp.store.row(ownTarget);
  const inheritsSelf = readerSelfOfRow(ownRow) !== null;
  const inheritsUs = !inheritsSelf && readerUsOfRow(ownRow) !== null;
  const readerSelf =
    ctx.readerSelf ??
    (ctx.host !== undefined && (unplumbed?.about === "me" || readerHeld?.about === "me" || inheritsSelf) ? { host: ctx.host, model: ctx.model ?? null } : undefined);
  // And `us` the same way (option B, 2026-11-10): from a reader host it is the
  // owner and THAT model, so an inherited `us` makes the revision the reader's
  // `us` note, as a sent one does at the door. A note about itself wins.
  const readerUs =
    readerSelf !== undefined
      ? undefined
      : (readerUsOfMeta(ctx.readerMeta ?? null) ??
        (ctx.host !== undefined && (unplumbed?.about === "us" || readerHeld?.about === "us" || inheritsUs) ? { host: ctx.host, model: ctx.model ?? null } : undefined));
  const readerMeta: Readonly<Record<string, unknown>> | undefined =
    readerUs === undefined
      ? ctx.readerMeta === undefined || readerSelf === undefined
        ? ctx.readerMeta
        : Object.fromEntries(Object.entries(ctx.readerMeta).filter(([k]) => k !== READER_US_META_KEY))
      : { ...(ctx.readerMeta ?? {}), [READER_US_META_KEY]: { host: readerUs.host, model: readerUs.model } };
  const readerOwn = readerSelf !== undefined || readerUs !== undefined;
  const about = readerOwn && (unplumbed?.about === "me" || unplumbed?.about === "us") ? null : unplumbed;
  const gated: Proposal = result.proposal;
  let claimed = false;
  const itStands = (): boolean => (back === null ? mintLanded(cp, minting2.id) : cp.store.row(back.id)?.archived === 0);
  const claim = (id?: string): void => {
    claimed = true;
    const c = settleProposal(cp.spans, result, submit);
    if (!c.accepted && id !== undefined) cp["emit"]("counterpart.deposit.ledger.failed", id, { source });
  };
  // ONE DOOR, from the mint to the last thing this write changes: nothing below waits for anything.
  let told = false;
  const write = (): DepositResult => cp.store.withAction((): DepositResult => {
    let mint: MintResult;
    try {
      mint = mintProposal(cp.store, minting2, {
        self: cp.self,
        channel: "authored",
        ...(plumbing === null ? {} : { ownPlumbing: plumbing.cue }),
        ...(about !== null
          ? { about: about.about, inheritedAbout: about }
          : sentAbout === undefined || (readerOwn && (sentAbout === "me" || sentAbout === "us"))
            ? {}
            : { about: sentAbout }),
        ...(ctx.model === undefined ? {} : { model: ctx.model }),
        ...(ctx.writeUp === undefined ? {} : { writeUp: ctx.writeUp }),
        ...(ctx.host === undefined ? {} : { host: ctx.host }),
        ...(readerSelf === undefined ? {} : { readerSelf }),
        ...(readerMeta === undefined ? {} : { readerMeta }),
        ...(ctx.relayedFrom === undefined ? {} : { relayed: { from: ctx.relayedFrom, by: ctx.session } }),
        onEvent: (name, data) => cp["emit"](name, undefined, data),
        ...(back === null
          ? {}
          : {
              write: (input: PutInput): string => {
                // Deleted or replaced since the ledger was read: the same words sent again meet it as it is now.
                const changed = (why: string): Error => new Error(`the earlier memory of these words changed meanwhile (${why})`);
                const why = whyNotBroughtBack(cp.store, back.id);
                if (why !== null) throw changed(why);
                // Live LAST: a stop part-way leaves it forgotten, and the same words sent again bring it back whole.
                writeOnto(cp, back.id, input, minting2, draft);
                const out = bringBackForgotten(cp.store, back.id, { via: source, session: ctx.session });
                if (!out.ok) throw changed(out.why);
                broughtBack = { letGoOn: out.letGoOn };
                return back.id;
              },
            }),
      });
    } catch (err) {
      // NOT LOST, AND NOT CLAIMED (2026-11-01). The words stay unwritten and a
      // retry lands. The throw still goes up: each door says it its own way.
      // But `Store#put` commits before it indexes, and the freeze seam runs after
      // it, so a throw can come with the row on disk: that memory stands, and it
      // settles as any other, or a retry would mint its twin. A read that cannot
      // tell says no, the side that keeps the words.
      told = true;
      const landed = !cp.store.recordingNow() && itStands();
      if (landed) claim();
      cp["emit"]("counterpart.deposit.mint.failed", undefined, { source, landed, error: errCode(err) });
      throw err;
    }
    // THE CLAIM, NOW THE MEMORY EXISTS. A ledger that took the probe and not the
    // row costs a repeat a twin, which sleep folds; the memory stands either way.
    // With sync on the memory exists only once the whole door has committed, and a file can't be taken back: claimed then.
    if (!cp.store.recordingNow()) claim(mint.id);
    // RELAYS POINT HOME (S2): the relay and its original, linked "same as" at
    // birth, so the night has nothing to find. Both stay; recall shows both.
    // Only when it IS the same thing (`same-links.ts#relayHolds`): a correction
    // or a later state sent as a relay keeps `relayedFrom` as where it came
    // from, is not linked, and the retelling and the slot detector read it as
    // any write (review of #1068).
    // A host with links off (hosted, by default) keeps the provenance meta only.
    const relay = ctx.relayedFrom === undefined || !cp.sameLinksOn ? null : relayCheck(cp, mint.id, ctx.relayedFrom);
    if (relay !== null && relay.link && !cp.observer) {
      try {
        cp.store.linkSame(mint.id, relay.from, "relay");
      } catch (err) {
        cp["emit"]("counterpart.deposit.relay-link.failed", mint.id, { error: errCode(err) });
      }
    }
    const proposal: Proposal = { ...minting2, covers: gated.covers };
    // BEFORE the revision dispatch: a current-state target is superseded there,
    // and the date must leave the row while it is still the live one.
    // A CLOSE CLOSES THE WHOLE CHAIN (2026-10-14): the date dropped, or spent
    // by a `done` — every other memory the reminder moved through that still
    // holds a date has it cleared too, so one "done" ends one obligation. The
    // chain is read BEFORE the move, which rewrites the holder's forward pointer.
    const chain = carry.from !== null && carry.proposal.eventDate === null && !cp.observer ? reminderChain(cp, carry.from) : [];
    // A series moved or ended takes the one-offs still ahead with it (fix round of #949).
    if (carry.retire !== undefined && !cp.observer) chain.push(...carry.retire.filter((id) => !chain.includes(id)));
    const moved = carry.from === null ? null : cp["moveReminder"](carry, mint.id);
    const ended = moved === null ? { closed: [], skipped: [] } : closeReminderChain(cp, chain, mint.id, carry.done === true ? "done" : "cancelled");
    // Back to its own day (fix round 2 of #949): the occurrence a move had closed
    // is armed again on the memory it was closed on, which the new holder's
    // lineage reads.
    const reopened = carry.reopen !== undefined && carry.from !== null && !cp.observer && cp.prospective.reopenOccurrence(carry.from, carry.reopen) ? carry.reopen : null;
    const reminder =
      moved === null
        ? null
        : {
            ...moved,
            ...(ended.closed.length === 0 ? {} : { alsoClosed: ended.closed }),
            ...(ended.skipped.length === 0 ? {} : { chainSkipped: ended.skipped }),
            ...(reopened === null ? {} : { reopened }),
          };
    const closedThread = cp["closeThread"](proposal, mint.id);
    const thread = closedThread === null || threadCarry === null ? closedThread : { ...closedThread, inherited: threadCarry.inherited };
    cp["emit"]("counterpart.deposit", mint.id, {
      source,
      kind: proposal.kind,
      covers: proposal.covers.length,
      updates: mint.updates,
      lifted: mint.lifted,
      blind: mint.blind,
    });
    // The ACCEPT arm's row. An accepted deposit's gate record is not a
    // formality: a gate that redacted a secret, softened a hedge or dropped an
    // alias ACTED, and those fires are most of what a mix is made of — v1's own
    // "737 gate fires" counted fires on proposals that were accepted.
    cp["recordDeposit"](result, ctx, source, mint);
    cp["creditNamedIn"](proposal.title ?? null, proposal.content, proposal.day, mint.id, source);
    const people = namePeople(cp, ctx.people, mint.id, proposal.day);
    // DONE FOR THIS TIME (2026-10-20): the occurrence open today is closed, and
    // the declared revision does NOT run — the link `mint` wrote is the whole
    // effect. A `changed` settle would fade the reminder ×0.5 under a memory
    // that only says one week was done, and a core reminder would take
    // pressure or leave the core (`revision.ts#fulfil`); one week done must
    // not cost it its standing.
    // The day the write is about: a write-up's own day, else the door's clock (review of #540).
    const doneOn = ctx.writeUp?.happenedOn ?? ctx.at;
    const occurrence = carry.occurrence === undefined ? null : closeOccurrenceFor(cp, carry.occurrence, mint.id, doneOn);
    // AWAKE (lane C3): a write-up or anything the nightly run writes is the
    // night retelling, not the owner speaking now — it presses a belief, it
    // never corrects one at once.
    const awake = ctx.writeUp === undefined && ctx.night !== true;
    const revision = occurrence !== null ? null : cp["applyDeclaredRevision"](proposal, mint, source, ctx.session, awake);
    // A RULE OR FACT REVISED AFTER A WRITE SAID IT MAY NO LONGER HOLD (FL3,
    // `close-hint.ts#holdsHints`): counted, as a close after a close hint is.
    const revisedId = revision?.targetId ?? null;
    if (revisedId !== null && !cp.observer && REMEMBER_TUNABLES.HOLDS_UNTIL) {
      try {
        if (holdsUntilOf(cp.store.readProse(revisedId).meta) !== null) noteCloseHintTaken(cp.store, revisedId, mint.id, "holds");
      } catch {
        /* bookkeeping only */
      }
    }
    // THE MEMORY THE REMINDER LEFT STEPS BACK (2026-10-11, Group 2b; review 07
    // §4.3): after the declared revision, so the writer's own settle (its
    // `how`, its words) comes first; a row of its own only when the two are not
    // a pair already — the reminder came from further along its chain, or the
    // writer said `open`.
    if (reminder !== null && reminder.moved && !cp.observer) {
      try {
        settleMovedReminder(cp.store, { remnant: reminder.from, holder: mint.id, actor: "session", actorId: ctx.session, day: proposal.day }, { retarget: cp["retargetLinks"] });
      } catch {
        /* the reminder moved; the row is bookkeeping */
      }
    }
    if (held !== null) cp["recordHold"](held, mint.id, source, ctx, proposal.day);
    // THE SLOT DETECTOR (2026-10-11, Group 2), after the declared revision:
    // what the writer named is settled first, then arithmetic reads whether
    // this is the newer state of something it did not name.
    // A RETELLING (C1, 2026-12-16), after the declared revision and before the
    // slot detector: the same thing said again is settled `changed` at once,
    // by the engine, through the one door, so every guard holds and it can be
    // undone. Nothing the write already settled or held is read again.
    // What it is about as the door will mark it (the sent mark is written after
    // the deposit, `recordAbout`), so "same about" reads the mark it will have.
    const markedAbout = about !== null ? about.about : sentAbout === undefined || sentAbout === null || (readerOwn && (sentAbout === "me" || sentAbout === "us")) ? null : sentAbout;
    // For a memory that came back too: both read only what was written before it.
    const retold = retellFor(cp, mint.id, proposal, ctx, markedAbout, [
      proposal.updates?.resolved,
      mint.updates,
      revision?.targetId,
      held?.over,
      readerHeld?.over,
      carry.from,
      reminder?.from,
      // A RELAY of the memory it names (S2) is that memory told again, linked "same as":
      // never settled over it, or over any other telling already linked to it, as a later
      // state, by the retelling or the slot detector.
      ...(relay !== null && relay.link ? relay.family : []),
    ]);
    const notLater = relay !== null && relay.link ? [...(ctx.siblings ?? []), ...relay.family] : (ctx.siblings ?? []);
    const slot = cp["proposeSlotFor"](mint.id, proposal, ctx.session, retold === null ? notLater : [...notLater, retold.over]);
    // THE WAKE IS BEHIND EVERY ACCEPTED MEMORY (2026-10-10), whatever door it
    // came through. Only `session_end` marked it before, so a `note` — the
    // most common write mid-session — left Still open, Nearby and Arriving as
    // they were for up to a day, a thread it closed included. The turn-end
    // worker re-renders (`refreshWake`): no model call, ~0.45 s on the
    // owner's store, in the detached worker. A write-up keeps its own name.
    markWakeBehind(cp.store, source === "session-end" ? "write-up" : "memory");
    // The night's own writes (a write-up, a child's note) are not this door's: the cards step is the night's.
    const card = awake ? cardFor(cp, mint.id, proposal.kind, ctx.people, people, [revision?.targetId], retold?.over ?? null) : null;
    return {
      deposited: true,
      reason: back === null ? "minted" : "brought-back",
      memoryId: mint.id,
      proposal,
      mint,
      gate: null,
      covers: proposal.covers,
      ...redactedOf(result),
      ...(broughtBack === null ? {} : { broughtBack }),
      ...(reminder === null ? {} : { reminder }),
      ...(occurrence === null ? {} : { occurrence }),
      ...(revision === null ? {} : { revision }),
      ...(held === null ? {} : { held }),
      ...(thread === null ? {} : { thread }),
      ...(facts === null ? {} : { facts }),
      ...(tags === null ? {} : { tags }),
      ...(people === null ? {} : { people }),
      ...(card === null ? {} : { card }),
      ...(about === null ? {} : { aboutCarried: { mark: about.about, from: about.from } }),
      ...(titled.carried === undefined ? {} : { titleCarried: titled.carried }),
      ...(titled.asked ? { titleAsked: true as const } : {}),
      ...(slot === null ? {} : { slot }),
      ...(retold === null ? {} : { retold }),
      ...(relay === null ? {} : { relay: { linked: relay.link, why: relay.why } }),
      ...(plumbing === null ? {} : { ownPlumbing: { cue: plumbing.cue, dropped: plumbing.dropped, aboutRefused: plumbing.aboutRefused } }),
      ...(readerSelf === undefined ? {} : { readerSelf }),
      ...(readerUs === undefined ? {} : { readerUs }),
      ...(readerHeld === null ? {} : { readerHeld }),
      ...(quieted ? { remindQuieted: true as const } : {}),
    };
  });
  let landed: DepositResult;
  try {
    landed = write();
  } catch (err) {
    // With sync on the door can fail where nothing in it did: the store was busy, or the index threw once all of it was
    // saved. The same answer as for a mint that threw above: what stands is claimed, and the failure leaves its row.
    if (!told && cp.store.syncRead((t) => t.on()) === true) {
      const stands = itStands();
      if (stands && !claimed) claim();
      cp["emit"]("counterpart.deposit.mint.failed", undefined, { source, landed: stands, error: errCode(err) });
    }
    throw err;
  }
  if (claimed || landed.memoryId === null) return landed;
  claim(landed.memoryId);
  return { ...landed, covers: gated.covers };
}

/** The forgotten one of these memories of one saying, when it may come back and none of them is live. Never throws: unknown reads as none, a repeat as before. */
function forgottenOf(cp: Counterpart, ids: readonly string[]): string | null {
  try {
    if (ids.some((id) => cp.store.row(id)?.archived === 0)) return null;
    return ids.find((id) => whyNotBroughtBack(cp.store, id) === null) ?? null;
  } catch {
    return null;
  }
}

/**
 * OLD WORDS SAID AGAIN AFTER A NEWER MEMORY TOOK THEIR PLACE (2027-01-02, the coordinator's rule, lightly held): are
 * they a new memory? Yes when the newer one was let go or erased since (`gone`), and when this write names it in `updates` (`named`):
 * somebody changing their mind on purpose. While it is alive, or held with its delete still to be undone, they are a
 * repeat, and the answer says of what (`replacedOf`). The old row stays as it is, so the trail shows all three. Never
 * throws: unknown reads as a repeat, null.
 */
function freedOfNewer(cp: Counterpart, ids: readonly string[], draft: unknown): "gone" | "named" | null {
  try {
    const newer = ids.map((id) => inItsPlace(cp.store, id));
    const gone = (h: (typeof newer)[number]): boolean => h !== null && h.held !== true && (h.faded || h.erased === true);
    const named = (h: (typeof newer)[number]): boolean => h !== null && h.held !== true && !gone(h) && (draft as { updates?: unknown }).updates === h.id;
    if (newer.length === 0 || !newer.every((h) => named(h) || gone(h))) return null;
    return newer.some(named) ? "named" : "gone";
  } catch {
    return null;
  }
}

/** What stands in place of the memory these repeated words made, newest telling first; null when they are simply known. `came`: those that say them and came by sync. Never throws. */
function replacedOf(cp: Counterpart, scope: string, contentHash: string, came: readonly string[]): DepositResult["replaced"] | null {
  try {
    const shown = cp.store.asShown();
    const title = (id: string): string => {
      const row = shown.row(id);
      return row === undefined ? "" : (row.title ?? lineOf({ body: row.body }));
    };
    const denied = new Set(cp.store.deniedIds());
    const said = cp.spans
      .proposalRecords<{ id: string; accepted: boolean; contentHash: string }>(scope)
      .filter((p) => p.accepted && p.contentHash === contentHash)
      .flatMap((p) => mintedFrom(cp, p.id));
    const ids = [...new Set([...came, ...said])].filter((id) => !denied.has(id)).reverse();
    const over = ids.map((id) => ({ id, newer: inItsPlace(cp.store, id) }));
    // One of them stands: the words are in recall already.
    if (over.some((x) => x.newer === null && cp.store.row(x.id)?.archived === 0)) return null;
    const it = over.find((x) => x.newer !== null);
    if (it === undefined || it.newer === null) return null;
    // A fold or a near-copy says the same: known, and nothing to set right.
    if (it.newer.same === true) return null;
    const pair = (cp.store.contradictionsOf([it.id]).get(it.id) ?? []).find((p) => p.state === "settled" && p.over === it.id);
    const at = pair === undefined ? undefined : cp.store.contradictionSettles({ pairId: pair.id }).filter((s) => s.action === "settle").pop()?.at;
    // A title carried over says what the old one's said: then its words say what changed.
    const now = (id: string): { id: string; title: string } => ({ id, title: title(id) === title(it.id) ? lineOf({ body: shown.row(id)?.body ?? "" }) : title(id) });
    return { id: it.id, title: title(it.id), on: at === undefined ? null : localDate(at, cp.store.zone()), now: it.newer.held === true ? null : now(it.newer.id) };
  } catch {
    return null;
  }
}

/**
 * WHAT CAME WITH THE WORDS, onto the memory they brought back. What was sent
 * is written as a mint would write it; what was not sent stays as it was, and
 * the words before a change stay as a version (`Store#revise`). The salience is
 * the higher of the two, dimension by dimension, so it is never weaker than
 * the same words said for the first time.
 */
function writeOnto(cp: Counterpart, id: string, input: PutInput, p: Proposal, draft: unknown): void {
  const { store } = cp;
  const row = store.row(id);
  if (row === undefined) return;
  const had = store.readProse(id).meta;
  const sent = input.meta ?? {};
  const claimedNow = sent[CLAIMED_DEFAULT_META_KEY] !== true && (input.salience?.claimed ?? 0) > (row.claimed ?? 0);
  const meta: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(sent)) if (k !== CLAIMED_DEFAULT_META_KEY) meta[k] = v;
  if (had[CLAIMED_DEFAULT_META_KEY] === true && claimedNow) meta[CLAIMED_DEFAULT_META_KEY] = false;
  // A date sent comes with its own manner and repeat; the old ones go with the old date.
  const dated = input.eventDate !== undefined;
  const undated = p.dateIntent?.eventDate === "cleared";
  if (dated || undated) for (const k of [CUE_MODE_META, RECURRING_META, QUIETED_SAID_BY_META]) if (had[k] !== undefined && meta[k] === undefined) meta[k] = null;
  // Said open, it is open here again; said closed, closed. Not said, as it was.
  if (p.unresolved && had[THREAD_MOVED_TO_META_KEY] !== undefined) meta[THREAD_MOVED_TO_META_KEY] = null;
  if (!p.unresolved && p.threadSaid === true && had[UNRESOLVED_META_KEY] === true) meta[UNRESOLVED_META_KEY] = false;
  const changed = Object.fromEntries(Object.entries(meta).filter(([k, v]) => JSON.stringify(had[k]) !== JSON.stringify(v)));
  const patch = {
    ...(input.title === undefined || input.title === row.title ? {} : { title: input.title }),
    ...(dated && input.eventDate !== row.event_date ? { eventDate: input.eventDate } : undated && row.event_date !== null ? { eventDate: null } : {}),
    ...(input.occurredOn === undefined ? {} : { occurredOn: input.occurredOn }),
    ...(input.saidBy === undefined ? {} : { saidBy: input.saidBy }),
    ...(input.status === undefined ? {} : { status: input.status }),
    ...(Object.keys(changed).length === 0 ? {} : { meta: changed }),
  };
  if (Object.keys(patch).length > 0) store.revise(id, { ...patch, reason: BROUGHT_BACK_EVENT });
  const kindSent = (draft as { kind?: unknown }).kind !== undefined && p.kind !== row.kind;
  store.updatePhysics(id, { ...(kindSent ? { kind: p.kind } : {}), salience: higherSalience(rowToSalience(row), input.salience) });
  if (input.tags !== undefined && input.tags.length > 0) store.tagMemory(id, input.tags, input.tagsVia ?? "write");
}

/**
 * THE RETELLING, SETTLED (C1): the older memory this one says again, settled
 * `changed` under it by the detector, or null. Skips what the write itself
 * touched (`touched`) and its siblings. A refused settle (a guard) is no
 * retelling: the result says nothing and the neighbours show the pair as
 * before. Never throws.
 */
function retellFor(cp: Counterpart, id: string, p: Proposal, ctx: SessionEndDepositContext, about: string | null, touched: readonly (string | null | undefined)[]): NonNullable<DepositResult["retold"]> | null {
  if (cp.observer) return null;
  try {
    const exclude = [...touched.filter((x): x is string => typeof x === "string"), ...(ctx.siblings ?? [])];
    const found = detectRetelling(cp.store, { id, exclude, session: ctx.session, about });
    if (found === null) return null;
    const out = settlePair(
      cp.store,
      {
        holds: id,
        over: found.over,
        how: "changed",
        actor: "detector",
        actorId: ctx.session,
        why: `retold: near-copy (cos ${String(found.cosine)}, words ${String(found.words)})`,
        day: p.day,
        ...(ctx.host === undefined ? {} : { readerHost: true }),
      },
      { source: RETELL_SOURCE, retarget: cp["retargetLinks"] },
    );
    if (!out.ok || out.how !== "changed") return null;
    const row = cp.store.asShown().row(found.over);
    const title = row === undefined ? null : (row.title ?? lineOf({ body: row.body }));
    return { pair: out.pair, over: found.over, title, cosine: found.cosine };
  } catch {
    return null;
  }
}

/**
 * THE QUIETED MARK, CARRIED (review of #960): a dated revision that stays quiet,
 * whose speaker isn't the owner, of a row (the reminder's source, else the
 * memory it updates) that carries `QUIETED_SAID_BY_META` or was said
 * `inferred`. Only the owner clears it (the coordinator's call): a `self`
 * revision doesn't confirm the assistant's own inference. Never throws: an
 * unreadable prior carries nothing.
 */
function carriedQuietMark(cp: Counterpart, carry: ReminderCarryPlan, updated: string | null, saidBy: SaidBy | null): boolean {
  const p = carry.proposal;
  // A done keeps the mark (TH1 fix round): the done is the action, the date is still a guess.
  if (p.eventDate === null || p.remind === "plain" || saidBy === "owner") return false;
  return priorUnconfirmed(cp, carry.from ?? priorOf(cp, updated));
}

/**
 * The row a revision's speaker is judged against when no date was carried
 * (TH1): where the thread named by `updated` now lives, else `updated`.
 */
function priorOf(cp: Counterpart, updated: string | null): string | null {
  return updated === null ? null : (openThreadOf(cp, updated) ?? updated);
}

/**
 * THE ROW A REVISION REVISES IS NOT CONFIRMED (review of #963): quiet, and
 * marked (`QUIETED_SAID_BY_META`) or the assistant's own inference (`said_by:
 * inferred`). Never throws: an unreadable or absent prior is not.
 */
function priorUnconfirmed(cp: Counterpart, prior: string | null): boolean {
  if (prior === null) return false;
  try {
    const doc = cp.store.readProse(prior);
    if (cueModeOf(doc) === "plain") return false;
    return doc.meta[QUIETED_SAID_BY_META] === true || cp.store.row(prior)?.said_by === "inferred";
  } catch {
    return false;
  }
}

/**
 * WHO SAID IT DECIDES HOW IT SPEAKS (P8 lane W, 2026-12-06; narrowed the same
 * day by the coordinator, lightly held, Mike told). A `remind: "plain"` SENT
 * with this write is stored quiet when the speaker the memory ends up with
 * (sent, or carried by a revision) is `inferred`, or when a `saidBy` was sent
 * that could not be read as owner, self or inferred ("them", "the bank"): a
 * letter, a page or a peer does not get to speak on its day. `self` stands as
 * sent: the counterpart's own scheduled checks are plain on the owner's
 * standing rule (33 of 84 plain dated rows in the store were `self`). Never a
 * demotion: a revision of a reminder that is already plain keeps it plain, and
 * a plain carried over (not sent) is not touched. Only a write with a date.
 * And a sent plain that revises an item not yet confirmed (quiet, and marked
 * or `inferred`) is stored quiet unless the owner said it (review of #963): the
 * assistant re-asserting its own inference as `self` doesn't make it speak.
 */
export function speakerQuiets(cp: Counterpart, carry: ReminderCarryPlan, saidBy: SaidBy | null, saidByUnread: boolean, revised: string | null = null): boolean {
  const p = carry.proposal;
  if (p.eventDate === null || p.remind !== "plain" || p.dateIntent?.remind !== "plain") return false;
  // NOT CONFIRMED UNTIL THE OWNER SAYS IT (review of #963): a sent plain from
  // anyone but the owner, revising an item that isn't confirmed (quiet, so
  // this is no demotion), stays quiet and marked. A fresh `self` check is plain as before.
  if (saidBy !== "owner" && priorUnconfirmed(cp, carry.from ?? priorOf(cp, revised))) return true;
  if (saidBy !== "inferred" && !(saidByUnread && saidBy === null)) return false;
  if (carry.from !== null) {
    try {
      if (cueModeOf(cp.store.readProse(carry.from)) === "plain") return false;
    } catch {
      /* unreadable prior: judged as a new write */
    }
  }
  return true;
}

/**
 * THE COUNTERPART'S IDENTITY A READER HOST'S `updates` NAMES (option B,
 * 2026-11-10), or null: a memory marked me or us, a core one (promoted, or in
 * the identity band), or a belief. Any way the address was found — declared or
 * read by content. Never throws: a row it cannot read is not held.
 */
function readerIdentityTarget(cp: Counterpart, p: Proposal): { over: string; about: "me" | "us" | null; why: string } | null {
  const target = p.updates?.resolved ?? null;
  if (target === null) return null;
  try {
    const row = cp.store.row(target);
    if (row === undefined || !isCounterpartIdentityRow(row)) return null;
    const about = row.about === "me" || row.about === "us" ? row.about : null;
    if (about !== null) return { over: target, about, why: `about-${about}` };
    return { over: target, about: null, why: isBeliefRow(row) ? "belief" : "core" };
  } catch {
    return null;
  }
}

/**
 * The proposals whose memory the person deleted (1c): every denied id (held,
 * or erased: the tombstone keeps `origin_ref`) to the proposal that minted
 * it. Never throws: unreadable reads as empty, so the words stay a repeat.
 *
 * So does one that only this computer has, its delete taken back here after the
 * others had erased it (`sync/made-from.ts#ONLY_HERE`): said again, it is a new
 * memory, and that one reaches them.
 */
function deletedProposals(cp: Counterpart): ReadonlySet<string> {
  const out = new Set<string>();
  try {
    const onlyHere = cp.store.syncRead((t) => [...t.keptFor(ONLY_HERE), ...t.keptFor(MADE_OF_ONLY_HERE)]) ?? [];
    for (const id of [...cp.store.deniedIds(), ...onlyHere]) {
      const ref = cp.store.row(id)?.origin_ref ?? null;
      if (ref !== null) out.add(ref);
      out.add(id);
    }
  } catch {
    out.clear();
  }
  return out;
}

/**
 * THE SAME WORDS, ANOTHER DATE (2026-12-26): does this write give a memory a date it doesn't have, naming it in
 * `updates` and saying its words again? That is a change, not a repeat: the reply that names a date left behind asks
 * for exactly this. Only where the one named stands now: naming an earlier version would leave two that hold. Sent
 * twice, the second is a repeat: the earlier write's own memory stands, with that date. Never throws: unknown reads as no.
 */
function redates(cp: Counterpart, draft: unknown, sent: string | null | undefined, prior: { id: string; contentHash: string }): boolean {
  if (sent === undefined || typeof draft !== "object" || draft === null) return false;
  const named = (draft as { updates?: unknown }).updates;
  if (typeof named !== "string" || named.length === 0) return false;
  try {
    const standing = (id: string): MemoryRow | undefined => {
      const row = cp.store.row(id);
      return row !== undefined && row.archived === 0 && row.superseded_by === null && !notCurrent(cp.store, id) ? row : undefined;
    };
    const has = (row: MemoryRow): boolean => occurredOnOf(row.occurred_on ?? null) === occurredOnOf(sent);
    const row = standing(named);
    if (row === undefined || contentHashOf(row.body) !== prior.contentHash || has(row)) return false;
    return !mintedFrom(cp, prior.id).some((id) => {
      const own = standing(id);
      return own !== undefined && has(own);
    });
  } catch {
    return false;
  }
}

/** The memories sync brought here that say this, in this folder (`core/sync/came-saying.ts#cameSaying`), but for the exceptions the ledger's repeats have. Never throws: unknown reads as none. */
function cameFromElsewhere(cp: Counterpart, content: string, draft: unknown, ctx: SessionEndDepositContext): string[] {
  try {
    return cameSaying(cp.store, content, ctx.scope).filter(
      (id) => ctx.host !== undefined || (!isReaderHostRow(cp.store.row(id)) && !redates(cp, draft, ctx.facts?.occurredOn, { id, contentHash: contentHashOf(content) })),
    );
  } catch {
    return [];
  }
}

/** Deleted, or on its 24 hours. */
const isDenied = (cp: Counterpart, id: string): boolean => cp.store.deniedIds().includes(id);

/** Out of recall for good, and nothing stands in its place: a person or a session put it away. */
function goneWithNothing(cp: Counterpart, id: string): boolean {
  return cp.store.row(id)?.archived === 1 && whyNotBroughtBack(cp.store, id) === "not-forgotten" && inItsPlace(cp.store, id) === null;
}

/**
 * What the claim of a memory from another computer goes under once it is brought back here: the proposal it was minted
 * by there, which its row names, as it does for one's own. One that no proposal minted (moved in, a chapter's) goes by
 * its own id (`mintedFrom`).
 */
function claimedUnder(cp: Counterpart, id: string): string {
  const ref = cp.store.row(id)?.origin_ref ?? "";
  return ref.startsWith("prp_") ? ref : id;
}

/** The memories this proposal minted: one, as a rule. Or the one that was claimed under its own id (`claimedUnder`). */
function mintedFrom(cp: Counterpart, proposalId: string): string[] {
  const minted = cp.store.list({ type: "memory", originRef: proposalId });
  return minted.length === 0 && cp.store.row(proposalId)?.type === "memory" ? [proposalId] : minted;
}

/** Did this proposal mint a reader host's own note (`reader-note.ts`)? Never throws: unknown reads as no. */
function mintedReaderNote(cp: Counterpart, proposalId: string): boolean {
  try {
    return mintedFrom(cp, proposalId).some((id) => isReaderHostRow(cp.store.row(id)));
  } catch {
    return false;
  }
}

/** Did this proposal mint this reader host's own note? Another's, or the counterpart's memory: no. Never throws. */
function mintedByHost(cp: Counterpart, proposalId: string, host: string): boolean {
  try {
    return mintedFrom(cp, proposalId).some((id) => hostsOwn(cp, id, host));
  } catch {
    return false;
  }
}

const hostsOwn = (cp: Counterpart, id: string, host: string): boolean => cp.store.readProse(id).meta[HOST_META_KEY] === host;

/** The marks a plumbing memory may not carry: about me, the two of us, or the owner (TC1; owner after review of #751). */
const PLUMBING_REFUSED_MARKS: ReadonlySet<string> = new Set(["me", "us", "owner"]);

/**
 * THIS SYSTEM'S OWN PLUMBING AT THE WRITE (2026-11-04, TC1): when the
 * memory's subject reads as a refused call to this memory's tools or what the
 * session couldn't do (`remember/own-plumbing.ts`; never `saidBy: owner`), it
 * is kept, without the standing a life event has: no date that comes back
 * (`eventDate`, `remind`, a repeat), no open thread (`unresolved`,
 * `settlesWhen`), and no `me`, `us` or `owner` mark (sent, or carried from
 * what it revises; the door's `recordAbout` honours `aboutRefused`). The
 * developer week's "Morning share told to Theo but reflect 'told' call was
 * permission-denied", dated and `us`, led Coming up in every folder for 7
 * wakes; that is what this stops at the source.
 *
 * A REVISION OF A REAL MEMORY keeps only what it carries FROM that memory
 * (review of #751): its date when the reminder is the target's own chain
 * (`carryFrom`, which also covers a redate of it), its thread when the target
 * is open. Dropping those would close the memory it revises
 * (`closeReminderChain`, `closeThread`); a fresh date or thread the target
 * never had is dropped as on a first write, so `updates` cannot bring back
 * what the gate dropped. A revision of a plumbing row is a first write. Null
 * when the subject is not plumbing.
 */
function ownPlumbingOf(
  cp: Counterpart,
  p: Proposal,
  carryFrom: string | null,
  sentAbout: string | null | undefined,
  carriedAbout: string | null,
): { proposal: Proposal; cue: OwnPlumbingCue; dropped: ("eventDate" | "unresolved")[]; aboutRefused: AboutMark | null } | null {
  const cue = ownPlumbingCue({ title: p.title, content: p.content, saidBy: p.facts?.saidBy ?? null });
  if (cue === null) return null;
  const target = p.updates?.resolved ?? null;
  let row: MemoryRow | undefined;
  try {
    row = target === null ? undefined : cp.store.row(target);
  } catch {
    row = undefined;
  }
  const real = row !== undefined && !(row.meta ?? "").includes(`"${OWN_PLUMBING_META_KEY}"`);
  const keepDate = real && carryFrom !== null;
  const keepThread = real && (row?.meta ?? "").includes('"unresolved":true');
  const dropped: ("eventDate" | "unresolved")[] = [];
  let out: Proposal = p;
  if (!keepDate && p.eventDate !== null) {
    out = { ...out, eventDate: null, remind: null, recurring: null };
    dropped.push("eventDate");
  }
  if (!keepThread && p.unresolved) {
    const { settlesWhen: _s, ...rest } = out;
    void _s;
    out = { ...rest, unresolved: false };
    dropped.push("unresolved");
  }
  const mark = typeof sentAbout === "string" ? sentAbout : carriedAbout;
  const aboutRefused = mark !== null && PLUMBING_REFUSED_MARKS.has(mark) ? (mark as AboutMark) : null;
  return { proposal: out, cue, dropped, aboutRefused };
}

/**
 * THE SLOT DETECTOR at the write (2026-10-11): the nearest older memory this
 * one reads as the newer state of, proposed provisionally — never the one
 * it declared in `updates` (settled or held already), nor an earlier entry
 * of the same call. Never throws: a detector that fails costs the proposal,
 * never the write.
 */
export function proposeSlotFor(cp: Counterpart, id: string, p: Proposal, session: string, siblings: readonly string[]): Extract<SlotOutcome, { ok: true }> | null {
  if (cp.observer) return null;
  // With dreaming off, proposals nothing answered go, once a lived day.
  expireUnanswerableSlots(cp.store, p.day);
  try {
    const declared = p.updates?.resolved ?? null;
    const candidate = detectSlot(cp.store, { id, exclude: declared === null ? siblings : [declared, ...siblings], session });
    if (candidate === null) return null;
    const out = proposeSlot(cp.store, { holds: id, candidate, actorId: session, day: p.day });
    return out.ok ? out : null;
  } catch {
    return null;
  }
}

/**
 * THE UPDATE GUARD (2026-10-09): is the memory this write says it changes
 * or corrects the one it is about? The engine fades or archives on the
 * writer's word, and a weaker writer points at the wrong one (a 10-02
 * benchmark read: a Haiku writer, about two thirds of 149 pairs; on the
 * owner's store, Opus, all 10 checked were right). The pair is read by
 * `reconsolidation.ts#updateRelatedness` — by meaning through the local
 * embedder, by shared content words when there is none — and an unrelated
 * one comes back as a hold. Null: the declaration goes on as written.
 *
 * Only where the write would move the old memory on its word alone:
 *
 *   - an AUTHOR's `how` of `changed` (said or defaulted) or `corrected` —
 *     `open` moves nothing and stays as it was (except a close of an open
 *     item, `guardOpenClose`, #245), and a sweep sends no `how`;
 *   - at an address the author DECLARED and the store resolved — a content
 *     match is the engine's own reading, already held to a score floor and a
 *     margin (`remember/updates.ts`);
 *   - and not a CLOSE or a REDATE (`closesOrRedates`), which acts on that
 *     exact memory by id, usually right after recall showed it, and whose
 *     words ("done") need not share anything with what they close.
 *
 * Every door that deposits reaches this, the write-up door and the nightly
 * catch-up's included: a batch writer has nobody to read the reply, so a
 * hold there stays a hold, which is the safe side. Never throws: a guard
 * that cannot read the pair lets the declaration through, as before.
 */
export async function guardUpdate(cp: Counterpart, p: Proposal, ctx: DepositContext): Promise<HeldUpdate | null> {
  const how = p.how;
  if (how === "open") return guardOpenClose(cp, p, ctx);
  if (how !== "changed" && how !== "corrected") return null;
  const target = p.updates?.method === "declared" ? p.updates.resolved : null;
  if (target === null) return null;
  let row: MemoryRow | undefined;
  try {
    row = cp.store.row(target);
    if (row === undefined || cp["closesOrRedates"](p, target, row, ctx.facts)) return null;
    // THE OWNER'S CORRECTION OF A BELIEF, BY ITS ID (lane C3, 2026-10-21):
    // "that's wrong" need share no word with the belief it answers, and it is
    // the at-once door (`revision.ts`). Anyone else's update of one is read.
    if (isBeliefRow(row) && ctx.facts?.saidBy === "owner" && (ctx as SessionEndDepositContext).writeUp === undefined && ctx.night !== true) return null;
  } catch {
    return null;
  }
  const { overVec, textVec } = await pairVectors(cp, p, row);
  const ignoreNames = ownerNamesOf(cp);
  const read = updateRelatedness({
    over: `${row.title ?? ""}\n${row.body}`,
    text: `${p.title ?? ""}\n${p.content}`,
    overVec,
    textVec,
    ignoreNames,
    // The store's own bar (2026-10-11): what a random pair reads here.
    ...(overVec !== null && textVec !== null ? { bar: guardBar(cp.store) } : {}),
  });
  cp["emit"]("counterpart.update.read", target, {
    related: read.related,
    by: read.by,
    cosine: read.cosine,
    shared: read.shared.length,
    how,
  });
  if (read.related) return null;
  return { over: target, ...heldView(cp.store, row), how, by: read.by, cosine: read.cosine, shared: read.shared.length };
}

/**
 * `how: open` THAT CLOSES AN OPEN ITEM (#245, 2026-12-19). `open` moves
 * nothing and was never read — but since UR1 a `done` (or `unresolved:
 * false`) with `how: open` at an open item closes it. On 12-14 such a write
 * named the wrong id and closed the owner's open question about another
 * thing. Only this shape is read, and only for sameness (`closeSameness`):
 * held when both say a good deal and share essentially nothing. A plain
 * close, a redate and a status change go straight through as before (a
 * review of #1056: a substantive answer to a longer question shares no word
 * with it, "which cache ... latency budget" / "Redis on Upstash, p99 ...").
 * A core memory is left as it was. Vectors are read only when the words
 * alone say unrelated.
 */
async function guardOpenClose(cp: Counterpart, p: Proposal, ctx: DepositContext): Promise<HeldUpdate | null> {
  const target = p.updates?.method === "declared" ? p.updates.resolved : null;
  if (target === null) return null;
  const closes = ctx.facts?.status === "done" || (p.threadSaid === true && p.unresolved === false);
  if (!closes) return null;
  let row: MemoryRow | undefined;
  try {
    row = cp.store.row(target);
    if (row === undefined || row.promoted_identity === 1 || row.band === "identity") return null;
    if (openThreadOf(cp, target) === null) return null;
  } catch {
    return null;
  }
  const words = {
    over: `${row.title ?? ""}\n${row.body}`,
    text: `${p.title ?? ""}\n${p.content}`,
    ignoreNames: ownerNamesOf(cp),
    overTags: tagsOfRow(cp, target),
    textTags: sentTags(ctx.tags),
  };
  let read = closeSameness(words);
  if (!read.related) {
    const { overVec, textVec } = await pairVectors(cp, p, row);
    if (overVec !== null && textVec !== null) read = closeSameness({ ...words, overVec, textVec, bar: guardBar(cp.store) });
  }
  cp["emit"]("counterpart.update.read", target, {
    related: read.related,
    by: read.by,
    cosine: read.cosine,
    shared: read.shared.length,
    how: "open",
    close: true,
  });
  if (read.related) return null;
  return { over: target, ...heldView(cp.store, row), how: "open", by: read.by, cosine: read.cosine, shared: read.shared.length };
}

/** The two memories' vectors, both or neither. Never throws. */
async function pairVectors(cp: Counterpart, p: Proposal, row: MemoryRow): Promise<{ overVec: number[] | null; textVec: number[] | null }> {
  if (cp["vectors"] === undefined) return { overVec: null, textVec: null };
  try {
    // The new memory's vector is the gate's, already in the cache; the old
    // one's is computed here rather than read from box 3, which a backfill
    // may not have reached and which may hold another model's vectors.
    const textVec = await cp["vectors"].vector(p.title, p.content);
    const overVec = await cp["vectors"].vector(row.title, row.body);
    return { overVec, textVec };
  } catch {
    return { overVec: null, textVec: null };
  }
}

/** The owner's names: half the store says them, so sharing one says nothing. */
function ownerNamesOf(cp: Counterpart): string[] {
  try {
    return ownerNames(cp.store);
  } catch {
    return [];
  }
}

/** The tags a memory carries; none when they cannot be read. */
function tagsOfRow(cp: Counterpart, id: string): string[] {
  try {
    return cp.store.asShown().tagsOf(id).map((t) => t.tag);
  } catch {
    return [];
  }
}

/** The tags a write sent, as plain strings. */
function sentTags(tags: readonly string[] | null | undefined): string[] {
  return tags === null || tags === undefined ? [] : tags.filter((t): t is string => typeof t === "string");
}

/**
 * A CLOSE OR A REDATE goes straight through the update guard (2026-10-09):
 * the write acts on something the memory it names HOLDS, so it is that
 * memory the writer means.
 *
 *   - The memory is an OPEN THREAD. A write at one closes it (`unresolved:
 *     false`, `status: "done"`, `eventDate: "none"`) or carries it on
 *     (`carryThread`, UR1: a `how: changed` no longer closes it), and an
 *     answer rarely repeats its question ("which cache?" / "Redis").
 *   - The write sends a reminder field (`eventDate`, a date or null, or
 *     `remind`) and the memory holds a date: a reschedule or a "done".
 *   - The write sends a `status` and the memory has a different one
 *     (planned, now done).
 *
 * A field the memory has nothing for — a date on an undated memory, a
 * status where it had none — dates or describes the NEW memory, and the
 * guard reads the pair as it would any other.
 */
export function closesOrRedates(cp: Counterpart, p: Proposal, target: string, row: MemoryRow, sent: SentFacts | undefined): boolean {
  // NOT FOR A CORE MEMORY (review of #427, 2026-10-11): a `done` over a core
  // plan takes it out of the core in one step (`revision.ts#fulfil`), so the
  // pair is read like any other first. A plan and the memory that says it
  // was done share their subject; an unrelated write that named the id does not.
  if (row.promoted_identity === 1 || row.band === "identity") return false;
  try {
    if (cp.store.readProse(target).meta[UNRESOLVED_META_KEY] === true) return true;
  } catch {
    // Unreadable prose: no thread this can see.
  }
  // Or where its thread moved on to (TH1): a write naming the first id of an
  // open item that closes it or sends a date is read as one naming the row
  // the thread lives on. A text-only change at x is read as before.
  const intent = p.dateIntent;
  const closesOrDates = (p.threadSaid === true && p.unresolved === false) || sent?.status === "done" || (intent !== undefined && (intent.eventDate !== "absent" || intent.remind !== null));
  if (closesOrDates && openThreadOf(cp, target) !== null) return true;
  if (intent !== undefined && (intent.eventDate !== "absent" || intent.remind !== null) && cp["reminderHolder"](target) !== null) return true;
  const now = sent?.status ?? null;
  // A `done` at a memory holding a REPEATING date (2026-10-20): "backup ran"
  // closes "back up every Tuesday" while sharing few words with it, and costs
  // the reminder one occurrence at most. A one-off keeps the relatedness read
  // (review of #540): there a done drops the date and settles the memory, so a
  // careless one must not spend an unrelated appointment.
  if (now === "done") {
    const holder = cp["reminderHolder"](target);
    let priorRule = null;
    try {
      priorRule = holder === null ? null : recurrenceOf(cp.store.readProse(holder));
    } catch {
      priorRule = null;
    }
    if (priorRule !== null) return true;
  }
  const was = statusOf(row.status ?? null);
  return now !== null && was !== null && now !== was;
}

/** The hold's durable row and its in-process event. Telemetry never breaks the door. */
export function recordHold(cp: Counterpart, held: HeldUpdate, holds: string, source: ProposalSource, ctx: SessionEndDepositContext, day: number): void {
  const payload = {
    holds,
    over: held.over,
    how: held.how,
    by: held.by,
    cosine: held.cosine,
    shared: held.shared,
    source,
    writeUp: ctx.writeUp !== undefined,
    actor: "session",
    actorId: ctx.session,
    day,
  };
  cp["emit"]("counterpart.update.held", holds, { over: held.over, how: held.how, by: held.by, cosine: held.cosine, shared: held.shared, source });
  try {
    cp.store.appendEvent({ name: CONTRADICTION_HELD_EVENT, day, ref: holds, payload });
  } catch (err) {
    cp["emit"]("counterpart.update.held.record.failed", holds, { error: errCode(err) });
  }
}

/**
 * WHAT A REVISION IS ABOUT WHEN ITS WRITER DID NOT SAY (2026-10-11; decided
 * by random-06, 2026-10-11, lightly held): the mark of the memory it revises
 * — an address the author declared and the store resolved, as `carryFacts`
 * reads it — through `store/index.ts#inheritFrom`, so its default floor
 * reads by it: an owner memory revised without restating `about` stays the
 * owner's (0.40), not the unmarked 0.25. A mark that was sent always wins
 * (the door records it after the mint, as before); null and absent are the
 * same here, since the doors read both as none sent. Null: a mark was sent,
 * this is no declared revision, or the memory it revises is unmarked.
 */
export function carryAbout(cp: Counterpart, p: Proposal, sent: string | null | undefined): (NonNullable<Inherited["about"]>) | null {
  if (sent !== undefined && sent !== null) return null;
  const target = p.updates?.method === "declared" ? p.updates.resolved : null;
  if (target === null) return null;
  let row: MemoryRow | undefined;
  try {
    row = cp.store.row(target);
  } catch {
    return null;
  }
  return row === undefined ? null : inheritFrom([row]).about;
}

/**
 * The memory a write revises is only on this computer since its delete was taken back (`sync/made-from.ts#ONLY_HERE`).
 * The new wording goes to the others, who erased that one: its title, tags and trigger would take its words there again,
 * and nobody said those. So they aren't carried, and the writer sends what still holds.
 */
function staysWithIt(cp: Counterpart, target: string): boolean {
  try {
    return isOnlyHere(cp.store, target);
  } catch {
    return false;
  }
}

/**
 * A REVISION'S TITLE WHEN ITS WRITER SENT NONE (2026-10-14, Group 1 check-in,
 * lightly held): 5 of 7 untitled live memories since 10-05 were revisions
 * that carried `about`, `saidBy`, `status` and the date but not the title.
 * Now the title of the memory it revises (declared and resolved, as
 * `carryFacts` reads it) is carried — EXCEPT when the write closes something
 * (a dated memory's date dropped or spent, any `status: done`, or a close
 * in words with no status sent at a dated memory or an open item, W1): "Pay
 * taxes by the 15th" on the memory that says it was paid reads as still
 * open, so nothing is carried and the reply asks for a title. A sent title
 * always wins. The old title passed the gate when stored.
 *
 * A REFLECTION'S OWN AUTOMATIC TITLE is the first line of its text (2027-01-02), whoever it quotes there, and not a name
 * somebody gave it: what replaces it gets one the same way, from its own text (`own`), and nobody is asked.
 */
export function carryTitle(cp: Counterpart, p: Proposal, closes: boolean): { carried?: { title: string; from: string }; own?: string; asked: boolean } {
  if (p.title !== null && p.title.trim().length > 0) return { asked: false };
  const target = p.updates?.method === "declared" ? p.updates.resolved : null;
  if (target === null) return { asked: false };
  if (closes) return { asked: true };
  try {
    const row = cp.store.row(target);
    const title = row?.title ?? null;
    if (row === undefined || title === null || title.trim().length === 0) return { asked: false };
    if (row.source === "reflection" && title === reflectedTitle(firstLine(row.body))) return { own: firstLine(p.content), asked: false };
    if (staysWithIt(cp, target)) return { asked: false };
    // A night's title that says a memory just deleted is not carried into a new one.
    if (cp.store.asShown().row(target)?.title !== title) return { asked: true };
    return { carried: { title, from: target }, asked: false };
  } catch {
    return { asked: false };
  }
}

/**
 * THE WRITER'S THREE FIELDS FOR A NEW MEMORY (v12, 2026-10-03): what the
 * writer sent, field by field, and — for a revision of a memory the author
 * addressed by `updates:` (declared and resolved, as `carryReminder` reads
 * it) — what it left out, taken from the memory it revises. A field sent as
 * null carries nothing. Unlike the reminder nothing MOVES: the old memory
 * keeps its own three, which describe its words truly. Null when nothing
 * was sent, carried or left behind.
 */
export function carryFacts(cp: Counterpart, p: Proposal, sent: SentFacts | undefined, targetDated = false, livedDay: string | null = null): DepositFacts | null {
  const target = p.updates?.method === "declared" ? p.updates.resolved : null;
  let row: MemoryRow | undefined;
  try {
    row = target === null ? undefined : cp.store.row(target);
  } catch {
    row = undefined;
  }
  const inherited: FactField[] = [];
  const pick = <T extends string>(field: FactField, given: T | null | undefined, prior: T | null): T | null => {
    if (given !== undefined) return given;
    if (prior !== null) inherited.push(field);
    return prior;
  };
  // A LATER UPDATE HAS ITS OWN DAY (2026-12-26): `changed` says both were true at their time, so an update
  // told on a later day than the memory it revises did not happen on that memory's date. Carried, it hid "fixed"
  // under the day of "broke". A correction is of the same event, and one told the same day is a detail of it: both
  // carry it. Not carried, the reply names it (`dateDropped`); the old memory keeps it. The days compared are the
  // ones lived: a write-up made the next morning tells the day before (`livedDay`, `livedOn`).
  const priorOn = occurredOnOf(row?.occurred_on ?? null);
  const told = livedDay ?? (Number.isFinite(p.at) && p.at > 0 ? localDate(p.at, cp.store.zone()) : cp.store.today());
  const dateDropped = sent?.occurredOn === undefined && priorOn !== null && p.how !== "corrected" && row !== undefined && livedOn(row) < told ? priorOn : null;
  const occurredOn = pick("occurredOn", sent?.occurredOn, dateDropped === null ? priorOn : null);
  const saidBy = pick("saidBy", sent?.saidBy, saidByOf(row?.said_by ?? null));
  // A CLOSE IN WORDS CARRIES NO PLAN (2026-11-19, follow-up of #854): a
  // revision that sends `unresolved: false` and no date of its own says the
  // thing is closed, so a `planned`, `proposed` or `asked` it would inherit
  // reads it as still a plan — `owedOf` kept a quiet dated one overdue, and
  // the handoff's plans and the night's plan checks list it. The status is
  // not carried, and the reply says so (`planDropped`); a sent one still
  // wins. Only at a DATED memory (`targetDated`), past or ahead, quiet or
  // plain, or at an OPEN ITEM dated or not (W1, 2026-12-20, the caller's
  // `closesInWordsAt`): an undated plan that was never open, revised with
  // the flag, keeps its status. A write that sends a new date beside the flag
  // is a moved plan, and keeps it.
  const priorStatus = statusOf(row?.status ?? null);
  const closesInWords = p.threadSaid === true && p.unresolved === false && p.dateIntent?.eventDate !== "set" && targetDated;
  const planDropped = sent?.status === undefined && closesInWords && priorStatus !== null && PLAN_STATUSES.includes(priorStatus) ? priorStatus : null;
  const status = pick("status", sent?.status, planDropped === null ? priorStatus : null);
  const dropped = { ...(planDropped === null ? {} : { planDropped, from: target as string }), ...(dateDropped === null ? {} : { dateDropped, from: target as string }) };
  // Where the date is, for the reader (`DATE_LEFT_ON_META_KEY`): here, or where an undated memory revised here left it.
  const left = occurredOn !== null || row === undefined || sent?.occurredOn === null ? null : dateDropped !== null ? (target as string) : dateLeftOnOf(row);
  // Its `done` is the old date's only where that date is left behind, or was already: a `done` sent since is this time's.
  // A date taken off ("none") leaves it behind too, with nothing to name (2026-12-27): undated, it quieted a reminder due.
  const dateGone = dateDropped !== null || (sent?.occurredOn === null && priorOn !== null);
  const carriedDone = sent?.status === undefined && status === "done" && (dateGone || (row !== undefined && doneCarried(row)));
  const dateLeft = left === null && (!carriedDone || occurredOn !== null) ? {} : { dateLeft: { ...(left === null ? {} : { on: left }), doneCarried: carriedDone } };
  if (occurredOn === null && saidBy === null && status === null && inherited.length === 0) {
    return (sent === undefined || Object.keys(sent).length === 0) && planDropped === null && dateDropped === null && left === null ? null : { occurredOn, saidBy, status, inherited, from: null, ...dropped, ...dateLeft };
  }
  return { occurredOn, saidBy, status, inherited, from: inherited.length > 0 ? (target as string) : null, ...dropped, ...dateLeft };
}

/**
 * A NEW MEMORY'S TAGS (v14, lane B, 2026-10-21): what the writer sent, or —
 * for a revision of a memory the author addressed by `updates:` (declared and
 * resolved, as `carryFacts` reads it) and sent no tags — the tags of the
 * memory it revises, every one whatever found it (as `about` is carried).
 * Sent as `null` or empty: none, nothing carried. Sent tags pass the one
 * screen (`tag-screen.ts#screenTags`); a list that keeps none is read as not
 * sent. Nothing MOVES: the old memory keeps its own. Null when nothing was
 * sent, dropped or carried.
 */
export function carryTags(cp: Counterpart, p: Proposal, sent: readonly string[] | null | undefined): DepositTags | null {
  if (sent === null || (sent !== undefined && sent.length === 0)) return { tags: [], from: null };
  // THE ONE SCREEN, at the core's own seam (review of #570): an embedder's
  // tags pass what the MCP door's do. All dropped or blank: not sent.
  const screened = sent === undefined ? null : screenTags(sent);
  const dropped = screened === null || screened.dropped.length === 0 ? {} : { dropped: screened.dropped };
  if (screened !== null && screened.kept.length > 0) return { tags: [...screened.kept], from: null, ...dropped };
  const target = p.updates?.method === "declared" ? p.updates.resolved : null;
  const none = screened === null || screened.dropped.length === 0 ? null : { tags: [], from: null, ...dropped };
  if (target === null || staysWithIt(cp, target)) return none;
  let prior: string[];
  try {
    prior = cp.store.asShown().tagsOf(target).map((t) => t.tag);
  } catch {
    return none;
  }
  return prior.length === 0 ? none : { tags: prior, from: target, ...dropped };
}

/**
 * A CARRIED-ON THREAD KEEPS WHAT WOULD SETTLE IT (2026-10-27, S1). A revision
 * that `updates` an open item and says `unresolved: true` moves the thread to
 * itself (`closeThread`); left without a `settlesWhen`, the new row would show
 * no trigger on the very thread that had one. So the old one's is carried,
 * as a title or tags are. Sent (a phrase, or `null` to drop it): what was
 * sent stands. Only for an address the author declared and the store
 * resolved. Null: nothing to carry.
 */
export function carrySettles(cp: Counterpart, p: Proposal): string | null {
  if (!p.unresolved || p.settlesWhen !== undefined || p.threadSaid !== true) return null;
  const target = p.updates?.method === "declared" ? p.updates.resolved : null;
  if (target === null || staysWithIt(cp, target)) return null;
  try {
    const meta = cp.store.readProse(target).meta;
    // A thread the night closed and this write carries on keeps its trigger too (SO1 step 1).
    if (meta[UNRESOLVED_META_KEY] === true || nightClosedOf(meta) !== null) return settlesWhenOf(meta);
    // A CHAIN (review of #665): `updates` named an item the thread already
    // moved on from (a → b, then c updates a). The thread lives where the
    // chain now ends — the memory that holds over it (`recall/standing.ts#headOf`,
    // as a reminder is found where it now lives, `reminderHolder`).
    const head = headOf(cp.store, target);
    if (head === null || head === target) return null;
    const at = cp.store.readProse(head).meta;
    return at[UNRESOLVED_META_KEY] === true ? settlesWhenOf(at) : null;
  } catch {
    return null;
  }
}

/**
 * A REVISION OF AN OPEN ITEM THAT DOES NOT SAY `unresolved` (UR1, 2026-12-06).
 * It made a head without the flag, and the default `how: changed` settled the
 * old row out of every lane, so the item left Still open with nothing to close
 * it (found by the #958 review). Now, like `about`, the date and the title, the
 * flag is carried from the open item it revises (declared and resolved, as
 * `carryFacts` reads it), whatever `how` is sent — the item stays open until a
 * write closes it in one of the three ways the tools teach:
 *
 *   - `unresolved: false` (sent, so not carried at all);
 *   - `status: "done"`, read as `unresolved: false` (`closes` reads done the
 *     same way for the title, `carryReminder` spends a date on it, and the
 *     firing path tells nothing for a done one-off);
 *   - `eventDate: "none"` (null; `dateIntent` "cleared"), read the same way.
 *
 * Anything else carries it on, read as `unresolved: true`, so the thread moves
 * to the new row with its `settlesWhen` (`carrySettles`, `closeThread`). A
 * `how: changed` or `corrected` does not close it (coordinator's call on the
 * review of #962): no model-facing text says it does, and a wrong "still open"
 * stays visible where a silent drop does not.
 *
 * The open item (`openThreadOf`) is the row named, while it is live and
 * flagged, or the row the thread moved on to from it (`threadHeadOf`). Not
 * carried: a sent `unresolved` (it wins); `how: open` with no close (both rows
 * stay live, so the old one keeps its own flag and nothing is lost); a row the
 * night or a close left with its flag off; a row settled over while flagged
 * (the shape revisions left before UR1 — a bare revision must not reopen it);
 * a protected or archived item (`closeThread` would refuse, leaving two open
 * rows); a repeat's occurrence closed or moved (the declared revision does not
 * run, the reminder keeps its standing). Null: nothing to carry.
 */
export function carryThread(cp: Counterpart, p: Proposal, sentStatus: MemoryStatus | null, occurrence: boolean): { proposal: Proposal; inherited: "open" | "done" | "dateless" } | null {
  if (p.threadSaid === true || occurrence) return null;
  const closes: "done" | "dateless" | null = sentStatus === "done" ? "done" : p.dateIntent?.eventDate === "cleared" ? "dateless" : null;
  if (p.how === "open" && closes === null) return null;
  const named = p.updates?.method === "declared" ? p.updates.resolved : null;
  if (named === null) return null;
  const target = openThreadOf(cp, named);
  if (target === null) return null;
  try {
    const row = cp.store.row(target);
    if (row === undefined || row.protected === 1 || row.archived === 1) return null;
  } catch {
    return null;
  }
  return closes !== null
    ? { proposal: { ...p, unresolved: false, threadSaid: true }, inherited: closes }
    : { proposal: { ...p, unresolved: true, threadSaid: true }, inherited: "open" };
}

/**
 * A CLOSE IN WORDS (2026-11-19; W1, 2026-12-20): `updates` with
 * `unresolved: false` sent and no new date beside it, at a DATED memory
 * (`targetDated`: its reminder, or a repeat's occurrence) or at an OPEN ITEM,
 * dated or not (declared, resolved, as `carryThread` finds it). There the flag
 * closes it, so neither its plan status (`carryFacts`) nor, with no status
 * sent, its title (`carryTitle`) is carried. At an undated memory that was
 * never open the flag may only say "not a thread", and a plan revised that
 * way keeps both (2026-11-19).
 */
function closesInWordsAt(cp: Counterpart, p: Proposal, targetDated: boolean): boolean {
  return p.threadSaid === true && p.unresolved === false && p.dateIntent?.eventDate !== "set" && (targetDated || revisesOpen(cp, p));
}

/** Whether a proposal names (declared, resolved) an open item, as `carryThread` finds it (FL3, F4). */
function revisesOpen(cp: Counterpart, p: Proposal): boolean {
  const named = p.updates?.method === "declared" ? p.updates.resolved : null;
  return named !== null && openThreadOf(cp, named) !== null;
}

/** Live: not archived, superseded or settled over (`recall/standing.ts#headOf` finds nothing past it). */
function liveThreadRow(cp: Counterpart, id: string): boolean {
  const row = cp.store.row(id);
  return row !== undefined && row.archived !== 1 && row.superseded_by === null && !notCurrent(cp.store, id);
}

/**
 * THE OPEN ROW A WRITE NAMING `id` REACHES (UR1): `id` itself while it is
 * live and flagged, else where the thread moved on to (`threadHeadOf`). Null:
 * no open thread there.
 */
export function openThreadOf(cp: Counterpart, id: string): string | null {
  try {
    if (cp.store.readProse(id).meta[UNRESOLVED_META_KEY] === true && liveThreadRow(cp, id)) return id;
  } catch {
    return null;
  }
  return threadHeadOf(cp, id);
}

/**
 * THE OPEN ROW A THREAD MOVED ON TO (UR1 fix round, 2026-12-06): the
 * `threadMovedTo` pointers `closeThread` writes when a thread is carried on,
 * followed from `id`, and nothing else — not a settle and not a later write
 * that raised a different question over a closed one. The first live, flagged
 * row on the way; null when `id` never moved, or the chain ends closed.
 */
export function threadHeadOf(cp: Counterpart, id: string): string | null {
  const seen = new Set<string>([id]);
  let at = id;
  try {
    for (let hop = 0; hop < DATE_LINEAGE_MAX; hop++) {
      const next: unknown = cp.store.readProse(at).meta[THREAD_MOVED_TO_META_KEY];
      if (typeof next !== "string" || seen.has(next) || cp.store.row(next) === undefined) return null;
      seen.add(next);
      if (cp.store.readProse(next).meta[UNRESOLVED_META_KEY] === true && liveThreadRow(cp, next)) return next;
      at = next;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * CLOSING AN OPEN THREAD (2026-10-01, lane 8). A memory flagged
 * `unresolved` is in the wake's "Still open:" lane until something closes
 * it, and nothing could: no write tool set the flag, so no tool cleared it.
 * Now a deposit that DECLARES `updates:` an unresolved memory and SAYS
 * `unresolved` clears the old row's flag — `false`: it is answered; `true`:
 * this memory carries the thread on, so it lives on one row, the newest
 * (the reminder's rule, `moveReminder`). Left out, it is carried over
 * (`carryThread`, UR1): open, or closed by a `done` or a dropped date. A
 * `how: changed` or `corrected` settles the old row (`settledOver` takes it
 * out of every lane but identity) and closes nothing: the thread goes on, on
 * the new row (coordinator's call on the review of #962). A thread carried on
 * leaves `threadMovedTo` on the old row, so a later write naming it reaches
 * the new one (`openThreadOf`).
 *
 * Only for an address the author declared and the store resolved, as for
 * the reminder. `Store#revise` keeps the old meta in the version it writes.
 * A failed clear does not fail the deposit; it is emitted and reported.
 */
export function closeThread(cp: Counterpart, p: Proposal, successor: string): { from: string; closed: boolean; refused?: ThreadRefusal } | null {
  if (p.threadSaid !== true) return null;
  const named = p.updates?.method === "declared" ? p.updates.resolved : null;
  if (named === null || named === successor) return null;
  // WHERE THE THREAD NOW LIVES (UR1): a revision carried it on from the id
  // named (`carryThread`), so a close sent at that id reaches the head.
  const moved = openThreadOf(cp, named);
  const target = moved !== null && moved !== successor ? moved : named;
  let refused: ThreadRefusal | null = null;
  try {
    const row = cp.store.row(target);
    if (row === undefined) return null;
    const meta = cp.store.readProse(target).meta;
    if (meta[UNRESOLVED_META_KEY] !== true) {
      // A TOUCH ON AN ITEM THE NIGHT CLOSED (2026-11-07, SO1 step 1): a write
      // that `updates` it and says `unresolved: true` carries the thread on,
      // on this new row, open; that reopening is recorded, and the new row is
      // marked (`threadReopenedBy`) so no night closes the thread again on its own.
      if (p.unresolved === true && nightClosedOf(meta) !== null && row.protected !== 1 && row.archived !== 1) {
        try {
          reopenNightClosed(cp.store, target, { by: "updates", successor, restoreFlag: false });
          cp.store.revise(successor, { meta: { [THREAD_REOPENED_BY_META_KEY]: `night:${target}` }, reason: "thread-reopened" });
        } catch {
          /* the new row is open either way */
        }
      }
      return null;
    }
    // THE REVISION STEP'S CHECKS, FIRST (review of #313): a flag is state
    // like any other, so what refuses a revision refuses this — the owner's
    // protection and an archived row, in `revision.ts`'s own words. Any
    // session closes a thread by its id, whatever folder wrote it (the
    // yours/guest split, and its other-directory refusal, was removed
    // 2026-10-21).
    if (row.protected === 1) refused = "protected-refuses-revision";
    else if (row.archived === 1) refused = "target-archived";
  } catch {
    return null;
  }
  if (refused !== null) {
    cp["emit"]("counterpart.thread.refused", target, { successor, reason: refused });
    return { from: target, closed: false, refused };
  }
  let closed = false;
  try {
    // Carried on: the old row points at the new one, so a later write naming
    // the old id finds the thread (`threadHeadOf`, UR1 fix round).
    cp.store.revise(target, { meta: { [UNRESOLVED_META_KEY]: false, ...(p.unresolved === true ? { [THREAD_MOVED_TO_META_KEY]: successor } : {}) }, reason: "thread-closed" });
    closed = true;
  } catch (err) {
    cp["emit"]("counterpart.thread.close.failed", target, { successor, error: errCode(err) });
  }
  // A close that followed a write's close hint is counted (SO1 step 1b,
  // `close-hint.ts`): hints shown against closes made. Answered, not carried on.
  if (closed && p.unresolved !== true && !cp.observer) noteCloseHintTaken(cp.store, target, successor);
  cp["emit"]("counterpart.thread.closed", target, { successor, closed, carried: p.unresolved });
  return { from: target, closed };
}

/**
 * A REVISION OWNS THE REMINDER (review N7, 2026-09-26). A `note` or a
 * `session_end` entry that revises a DATED memory (`updates:`) and leaves the
 * date out would otherwise mint an undated successor — and because a revision
 * of an ordinary memory is link-only (`revision.ts`), the old row would keep
 * its date and keep coming back beside the new one; a reschedule would leave
 * the old day firing too. So, field by field: what the author sent wins,
 * `eventDate: null` drops the date, and anything left out is carried over from
 * the memory being revised. `moveReminder` then clears the old row's date.
 *
 * Only for an address the AUTHOR declared and the store resolved (`declared`).
 * A content match is the engine's guess, and moving a date off a guessed row
 * would be a wrong write; leaving it where it is loses nothing. The sweep
 * builds its proposals without a `dateIntent`, so it carries nothing either
 * (it never dates a memory — `applySweep`).
 *
 * The reminder is found where it NOW lives (`reminderHolder`): the old id
 * stays live after a move, so "cancel it" or "it moved to the 20th" sent
 * against the id the model first saw must reach the memory holding the date,
 * not answer from a row whose date already left (review of #247). An
 * ARCHIVED holder carries nothing, as `revision.ts` refuses `target-archived`:
 * a reminder that faded or was put away is not revived onto a live row by a
 * revision that did not ask for it.
 */
// Two exceptions to "carried field by field", both per occurrence of a REPEAT:
// a `done` with no date closes the one open (2026-10-20), and a new day with no
// `recurring` moves one occurrence (2026-12-04). Both are below.
export function carryReminder(cp: Counterpart, p: Proposal, sentStatus: MemoryStatus | null = null, writerDay: string | null = null): ReminderCarryPlan {
  const intent = p.dateIntent;
  const target = p.updates?.method === "declared" ? p.updates.resolved : null;
  const none: ReminderCarryPlan = { proposal: p, from: null, inherited: [] };
  if (intent === undefined || target === null) return none;
  // A `how: open` write keeps both rows live (TH1 fix round): it does not
  // reach through a moved-on thread to take its date.
  const from = cp["reminderHolder"](target, p.how !== "open");
  // Nothing dated to carry or to move: the author's own fields stand as sent —
  // but a date sent with no `remind` at a memory left undated for another day
  // takes back the mode it was not carried with (DB4, review of #991): a
  // missed field doesn't silently stop a plain reminder.
  const resumed = (): ReminderCarryPlan => {
    // A done is dated quietly (UR1): it takes no plain mode back.
    if (p.how === "open" || sentStatus === "done" || intent.eventDate !== "set" || p.eventDate === null || intent.remind !== null) return none;
    try {
      const mode = cp.store.readProse(target).meta[NOT_CARRIED_REMIND_META];
      if (mode === "plain" || mode === "quiet") return { proposal: { ...p, remind: mode }, from: null, inherited: ["remind"] };
    } catch {
      // Unread: as sent.
    }
    return none;
  };
  if (from === null) return resumed();
  const priorDate = cp.store.row(from)?.event_date ?? null;
  if (priorDate === null) return resumed();
  let priorMode: "plain" | "quiet" = "quiet";
  let priorRule: Recurrence | null = null;
  // A one-time move's one-off (fix round 2 of #949): the repeat and the time it
  // stands in for, carried onto its revision so later writes at the reminder still reach it.
  let priorOccurrenceOf: { reminder: string; occurrence: string } | null = null;
  try {
    const prior = cp.store.readProse(from);
    priorMode = cueModeOf(prior);
    priorRule = recurrenceOf(prior);
    const o = prior.meta[OCCURRENCE_OF_META] as { reminder?: unknown; occurrence?: unknown } | undefined;
    if (o !== undefined && o !== null && typeof o.reminder === "string" && typeof o.occurrence === "string") priorOccurrenceOf = { reminder: o.reminder, occurrence: o.occurrence };
  } catch {
    // Unreadable prose: the date still carries, at the default mode, once.
  }
  // A `done` SPENDS IT (review of #427, 2026-10-11): a write that says the
  // dated thing is done, and sends no date, does not inherit one to fire on
  // a plan already carried out — the rule the one door keeps for a settle.
  // CLOSED IN WORDS SPENDS A REMINDER TOO (2026-11-18): `unresolved: false`
  // sent at a plain or repeating reminder, with no date of its own, is the
  // close the tools teach ("its id with `eventDate: \"none\"` or `unresolved:
  // false`"; "none" is read as null before this, GM2). It carried the date and the plain mode over before, so the
  // "closed" reminder stayed owed. Now it reads as a `done`: a one-off's date
  // drops, a repeat's occurrence closes. A quiet dated item keeps its date:
  // there the date is often when the thing happened, and it reads "Was".
  // The mode is the prior's OR the one sent (2026-11-19, follow-up of #854):
  // `remind: "plain"` sent beside the close at a quiet thread would otherwise
  // carry its date over as a plain reminder, overdue from the day it was
  // closed. A plain reminder sent `remind: "quiet"` still closes, as before.
  // A ONE-OFF STILL AHEAD IS SPENT TOO, AND SAID LOUDLY (2026-11-19,
  // coordinator's call on #855's review): "done early" closed in words is the
  // close the tools teach, and keeping the date would fire a plain line on a
  // done thing and leave it overdue. A date wrongly dropped is said at write
  // time (`droppedAhead`, the reply's note) and can be put back.
  const aReminder = priorMode === "plain" || intent.remind === "plain" || priorRule !== null;
  const closedInWords = p.threadSaid === true && p.unresolved === false && aReminder;
  const today = writerDay !== null && isDay(writerDay) ? writerDay : cp.store.today();
  const first = parseCalendarDate(priorDate)?.first ?? null;
  // A `done` sent with it is done early, not a guess: no "if it still stands".
  const droppedAhead = intent.eventDate === "absent" && closedInWords && sentStatus !== "done" && priorRule === null && first !== null && first > today;
  const spent = intent.eventDate === "absent" && (sentStatus === "done" || closedInWords);
  // AN `open` WRITE CARRIES NO DATE ONTO ITSELF (DB4, 2026-12-11, OM22 review
  // §4b): a disagreement keeps both rows live, so the date stays on the memory
  // it disputes ("I never took that course" held the course's start date; 10
  // of 83 open writes on the OM-19 stores moved one). Its own `eventDate`, if
  // sent, stands as sent and the disputed memory keeps its own. An open write
  // that explicitly ENDS the date still does, as before (review of #991): a
  // `done` or a close in words spends it, `eventDate: "none"` clears it.
  if (p.how === "open" && !spent && intent.eventDate !== "cleared") return none;
  // DONE FOR THIS TIME (2026-10-20, Mike's go, an experiment, lightly held):
  // a `done` at a REPEATING reminder, with no date and no `recurring: null`
  // sent, is this occurrence done — the backup ran this Tuesday — not the
  // repeat ended. Nothing is carried or moved: the new memory is undated, the
  // reminder keeps its date, its repeat and its standing, and the deposit
  // closes the occurrence open today (`Prospective#closeOccurrence`). Ending
  // the repeat is still `eventDate: null` (or `recurring: null`).
  if (spent && priorRule !== null && intent.recurring !== "cleared") {
    return {
      proposal: { ...p, eventDate: null, remind: null, recurring: null },
      from: null,
      inherited: [],
      occurrence: { holder: from, recurring: priorRule },
    };
  }
  // MOVED, THIS TIME ONLY (2026-12-04, lightly held): a new DAY sent at a
  // REPEATING reminder, with no `recurring` sent beside it and no `done`, moves
  // one occurrence — "this week's backup is Thursday" — not the series. It used
  // to re-anchor the repeat on the new day (the date carried as sent, the repeat
  // inherited, `moveReminder` clearing the old anchor), so every later
  // occurrence shifted with it. Now the reminder keeps its anchor, its repeat
  // and its standing, as for a `done`; the occurrence the move is about
  // (`Prospective#movedOccurrence`) is closed `why: moved`, and the new memory
  // is a ONE-OFF on the new day, which arrives once under a one-off's brakes.
  // MOVING THE SERIES is still a path: restate `recurring` beside the new date
  // (the same word, or another) and the repeat re-anchors there as before.
  // A month or a range is left as it was (the repeat drops, `recurringDropped`).
  // A DAY ON THE RULE IS NOT A MOVE (fix round of #949): the anchor resent, or
  // any day the series already comes round on, is an ordinary revision — the
  // words change, the date is carried as before — not a one-off beside it.
  const sentDay = intent.eventDate === "set" && typeof p.eventDate === "string" && isDay(p.eventDate) ? p.eventDate : null;
  const onRule = sentDay !== null && priorRule !== null && (sentDay === priorDate || occurrenceOnOrAfter(priorDate, priorRule, sentDay)?.date === sentDay);
  if (sentDay !== null && !onRule && priorRule !== null && intent.recurring === null && sentStatus !== "done") {
    const occ = cp.prospective.movedOccurrence(from, today, sentDay);
    if (occ !== null) {
      // TAGGED ONLY WHILE IT STANDS IN FOR A TIME A MOVE OWNS (fix round 3 of
      // #949): the occurrence still open, or one a live one-off already stands
      // in for (a second move). One closed any other way — a done — gets an
      // untagged one-off, so nothing later reopens a done time.
      const tag = !occ.closed || oneOffsOf(cp, from).some((o) => o.occurrence === occ.occurrence);
      return {
        proposal: { ...p, remind: intent.remind ?? priorMode, recurring: null, ...(tag ? { occurrenceOf: { reminder: from, occurrence: occ.occurrence } } : {}) },
        from: null,
        inherited: intent.remind === null ? ["remind"] : [],
        occurrence: { holder: from, recurring: priorRule, movedTo: sentDay, occurrenceDate: occ.occurrence },
      };
    }
  }
  // A DIFFERENT DAY NAMED IS NOT INHERITED OVER (DB4, OM22 review §4b): "the
  // deadline moved to May 10", sent with no date, took the old day and fired
  // on it. When the new words name a day ahead outside the old date (and the
  // old words do not name it already), the new memory is left undated, the
  // old date goes to its version as on any move, and the reply points at the
  // day (`dateHint`); the writer decides. A one-off only: a repeat's next
  // occurrence named in words is not a move. A revision naming no other day
  // still carries (N7).
  let namedOther: string[] = [];
  if (intent.eventDate === "absent" && !spent && priorRule === null) {
    let priorTitle: string | undefined;
    let priorBody: string | undefined;
    try {
      const prose = cp.store.readProse(from);
      priorTitle = prose.title;
      priorBody = prose.body;
    } catch {
      // Unread: only the new words are weighed.
    }
    namedOther = namedOtherDays({ title: p.title, text: p.content }, { date: priorDate, title: priorTitle, text: priorBody }, today).map((d) => d.day);
  }
  const eventDate =
    intent.eventDate === "set" ? p.eventDate : intent.eventDate === "cleared" || spent || namedOther.length > 0 ? null : priorDate;
  // A DONE IS NOT A PLAIN REMINDER (UR1, 2026-12-06): a `done` that sends a
  // date at a plain one-off ("PR opened", the follow-up's day restated) does
  // not inherit `plain` — it would be told on that day, or read as due and
  // not said. It is dated quietly; a `remind` sent with it still wins. A
  // repeat keeps its mode: a done there re-anchors the series.
  const doneQuiet = sentStatus === "done" && priorRule === null && intent.remind === null;
  const remind = eventDate === null ? null : intent.remind ?? (doneQuiet ? "quiet" : priorMode);
  // HOW OFTEN, field by field like the rest (2026-10-09): what the author
  // sent, `null` for "no longer repeats", else the revised memory's. Only a
  // day repeats, so a revision that moves the date to a month or a range
  // leaves it once — the same occurrence keys are what `lineage` counts.
  const sentRule = intent.recurring ?? null;
  const wanted = eventDate === null || sentRule === "cleared" ? null : sentRule ?? priorRule;
  const recurring = wanted !== null && isDay(eventDate) ? wanted : null;
  // THE SERIES MOVES OR ENDS (fix round of #949): a one-off a move wrote for one
  // of its occurrences, still ahead, goes with the series it stood in for —
  // otherwise it fires beside the re-anchored repeat, or after the repeat ended.
  // A revision on the rule (the words, the same days) keeps them.
  const seriesChanged = priorRule !== null && (sentRule !== null || eventDate === null || (eventDate !== priorDate && !onRule));
  const offs = priorRule === null ? [] : oneOffsOf(cp, from);
  // BACK TO ITS OWN DAY (fix round 2 of #949): a day on the rule sent for an
  // occurrence a move took away ("never mind, stays Tuesday") reopens that
  // occurrence and retires the one-off that stood in for it.
  const backTo = onRule && sentDay !== null ? offs.filter((o) => o.occurrence === sentDay) : [];
  const retire = [...(seriesChanged ? offs.filter((o) => o.eventDate >= today) : []), ...backTo].map((o) => o.id).filter((id, i, all) => all.indexOf(id) === i);
  const inherited: ("eventDate" | "remind" | "recurring")[] = [];
  if (eventDate !== null && intent.eventDate === "absent") inherited.push("eventDate");
  if (eventDate !== null && intent.remind === null && !doneQuiet) inherited.push("remind");
  if (recurring !== null && sentRule === null) inherited.push("recurring");
  return {
    proposal: {
      ...p,
      eventDate,
      remind,
      recurring,
      reminderFrom: from,
      ...(namedOther.length > 0 ? { notCarriedRemind: priorMode } : {}),
      // A one-off revised by its own id stays the stand-in for its time (fix round 2).
      ...(priorOccurrenceOf !== null && eventDate !== null && recurring === null ? { occurrenceOf: priorOccurrenceOf } : {}),
    },
    from,
    inherited,
    ...(eventDate === null && (sentStatus === "done" || spent) ? { done: true as const } : {}),
    ...(wanted !== null && recurring === null ? { recurringDropped: true } : {}),
    ...(droppedAhead ? { droppedAhead: priorDate, droppedRemind: priorMode } : {}),
    ...(namedOther.length > 0 ? { namedOther: { was: priorDate, days: namedOther, remind: priorMode } } : {}),
    ...(retire.length > 0 ? { retire } : {}),
    ...(backTo.length > 0 && sentDay !== null ? { reopen: sentDay } : {}),
  };
}

/**
 * The live one-offs a one-time move wrote for `holder`'s occurrences
 * (`OCCURRENCE_OF_META`) — and for the memories the reminder moved through on
 * its way to `holder` (`DATE_FROM_META`), so a revision that carried the
 * reminder on does not lose them.
 */
export function oneOffsOf(cp: Counterpart, holder: string): { id: string; eventDate: string; occurrence: string }[] {
  const out: { id: string; eventDate: string; occurrence: string }[] = [];
  const seen = new Set<string>();
  let current: string | null = holder;
  for (let hop = 0; current !== null && hop <= DATE_LINEAGE_MAX && !seen.has(current); hop++) {
    seen.add(current);
    try {
      out.push(...cp.store.occurrenceMoves(current));
      const from: unknown = cp.store.readProse(current).meta[DATE_FROM_META];
      current = typeof from === "string" ? from : null;
    } catch {
      current = null;
    }
  }
  return out;
}

/**
 * DONE FOR THIS TIME (2026-10-20, Mike's go, an experiment, lightly held):
 * close the occurrence of a repeating reminder open today
 * (`Prospective#closeOccurrence`), marked as done by `by`, the memory that
 * says so. The reminder memory is not touched: its date, its repeat, its
 * strength and its place stay. When the occurrence had reached nobody yet —
 * no quiet fire, no plain line — the close counts as its delivery, one
 * `surfaced` use (`Counterpart#creditOccurrence`), so a week marked done
 * before it was said keeps the reminder alive as a week that was said does.
 * Never throws: a lost close costs one more mention, never the write.
 */
export function closeOccurrenceFor(cp: Counterpart, occ: { holder: string; recurring: Recurrence; movedTo?: string; occurrenceDate?: string }, by: string, on?: string | null): DepositOccurrence {
  // The day it was done on: the caller's (a write-up's own day, or the door's
  // clock — review of #540: the store's own clock is not the server's), else
  // the store's today.
  const at = on !== undefined && on !== null && isDay(on) ? on : cp.store.today();
  const day = cp.store.livedDay();
  let closed: string | null = null;
  let already = false;
  let next: string | null = null;
  let alsoClosed: string[] = [];
  try {
    // A MOVE (2026-12-04) closes the occurrence it is about — the one of the
    // series nearest the new day (`carryReminder` chose it) — rather than the one open now.
    const moving = occ.movedTo;
    // The new day must have landed on the written memory (`ownPlumbingOf` can
    // drop a date): otherwise closing the old day would lose this time on both.
    if (moving !== undefined && cp.store.row(by)?.event_date !== moving) {
      const anchor = cp.store.row(occ.holder)?.event_date ?? null;
      next = anchor === null ? null : (occurrenceOnOrAfter(anchor, occ.recurring, at)?.date ?? null);
      cp["emit"]("counterpart.reminder.occurrence", occ.holder, { by, closed: null, already: false, next, movedTo: moving, landed: false });
      return { reminder: occ.holder, recurring: occ.recurring, closed: null, next, movedTo: moving };
    }
    const movedOcc = moving === undefined ? null : (occ.occurrenceDate ?? null);
    const open = moving === undefined ? cp.prospective.doneOccurrence(occ.holder, at) : movedOcc === null ? null : cp.prospective.movedOccurrence(occ.holder, at, moving);
    const undelivered = open !== null && !open.closed && cp.prospective.occurrenceUndelivered(occ.holder, open.windowKey);
    const out =
      moving === undefined
        ? cp.prospective.closeOccurrence(occ.holder, at, { by, day })
        : movedOcc === null
          ? null
          : cp.prospective.closeMovedOccurrence(occ.holder, movedOcc, moving, { by, day });
    if (out !== null) {
      closed = out.occurrence;
      already = !out.closedNow;
      next = out.next;
      if (out.closedNow && undelivered) cp["creditOccurrence"](occ.holder, out.windowKey, day, moving === undefined ? "done" : "moved");
    }
    // THE ONE-OFFS A MOVE LEFT (fix round of #949). A second move of the same
    // occurrence at the reminder's id moves its one-off: the earlier one is
    // spent by this one. A `done` at the reminder's id closes the one-off for
    // the occurrence it closed, or one whose own day is open today (done on the
    // moved day), as it closes an occurrence.
    const offs = oneOffsOf(cp, occ.holder).filter((o) => o.id !== by);
    const spent =
      moving !== undefined
        ? offs.filter((o) => o.occurrence === movedOcc)
        : offs.filter((o) => (closed !== null && o.occurrence === closed) || cp.prospective.openOccurrence(o.id, at) !== null);
    if (spent.length > 0) alsoClosed = closeReminderChain(cp, spent.map((o) => o.id), by, moving === undefined ? "done" : "moved").closed;
    if (out === null) {
      const anchor = cp.store.row(occ.holder)?.event_date ?? null;
      next = anchor === null ? null : (occurrenceOnOrAfter(anchor, occ.recurring, at)?.date ?? null);
    }
  } catch (err) {
    cp["emit"]("counterpart.reminder.occurrence.failed", occ.holder, { by, error: errCode(err) });
  }
  cp["emit"]("counterpart.reminder.occurrence", occ.holder, { by, closed, already, next, movedTo: occ.movedTo ?? null, alsoClosed: alsoClosed.length });
  return {
    reminder: occ.holder,
    recurring: occ.recurring,
    closed,
    ...(already ? { already: true } : {}),
    next,
    ...(occ.movedTo === undefined ? {} : { movedTo: occ.movedTo }),
    ...(alsoClosed.length > 0 ? { alsoClosed } : {}),
  };
}

/**
 * The live memory holding the reminder `target` had: `target` itself when it
 * is dated, else the end of its `meta.reminderMovedTo` chain — or, at a hop
 * that never moved a date, its thread's open head (TH1; not when
 * `followThread` is false) — (each hop through
 * `Store#resolve`, since a holder can itself be superseded). Null when there
 * is none, when the chain reaches an archived or removed row, or when it runs
 * past `DATE_LINEAGE_MAX`.
 */
export function reminderHolder(cp: Counterpart, target: string, followThread = true): string | null {
  let current = target;
  const seen = new Set<string>();
  for (let hop = 0; hop <= DATE_LINEAGE_MAX; hop++) {
    if (seen.has(current)) return null;
    seen.add(current);
    const row = cp.store.row(current);
    if (row === undefined || row.archived === 1) return null;
    if (row.event_date !== null) return current;
    let next: unknown;
    try {
      // THE DATE FOLLOWS THE THREAD (TH1, 2026-12-07): a row that never held
      // a date, whose thread a dated revision carried on (`closeThread`'s
      // `threadMovedTo`), reaches the date on the thread's OPEN head
      // (`threadHeadOf`, UR1's rule): never a later, different question raised
      // over a closed one. Not for a `how: open` write (`followThread` false).
      const m = cp.store.readProse(current).meta;
      next = typeof m[DATE_MOVED_TO_META] === "string" ? m[DATE_MOVED_TO_META] : followThread ? threadHeadOf(cp, current) : null;
      if (typeof next !== "string") return null;
      current = cp.store.resolve(next);
    } catch {
      return null;
    }
  }
  return null;
}

/** What became of the date `carry` takes off its memory (`DATE_WAS_META`). */
function movedHow(cp: Counterpart, carry: ReminderCarryPlan): ReminderEnd {
  const next = carry.proposal.eventDate;
  if (next !== null) return next === cp.store.row(carry.from as string)?.event_date ? "carried" : "moved";
  if (carry.done === true) return "done";
  return carry.namedOther === undefined ? "cancelled" : "left";
}

/**
 * The other half of `carryReminder`: the revised row's date is cleared, so the
 * reminder lives on exactly one memory — the newest. The old memory keeps the
 * date it had as a record (`DATE_WAS_META`), for good, and `Store#revise`
 * keeps it in the version it writes (constitution 7). A failed clear does not
 * fail a deposit that is already on disk; it is emitted and reported.
 */
export function moveReminder(cp: Counterpart, carry: ReminderCarryPlan, successor: string): DepositReminder {
  const from = carry.from as string;
  let moved = false;
  try {
    // The forward pointer rides the same revise, so the clear and the address
    // it leaves behind land in one transaction or not at all.
    cp.store.revise(from, {
      eventDate: null,
      meta: { [DATE_MOVED_TO_META]: successor, ...dateWasPatch(cp.store, from, movedHow(cp, carry), successor) },
      reason: "reminder-moved",
    });
    moved = true;
  } catch (err) {
    cp["emit"]("counterpart.reminder.move.failed", from, { successor, error: errCode(err) });
  }
  cp["emit"]("counterpart.reminder.moved", successor, {
    from,
    moved,
    eventDate: carry.proposal.eventDate,
    remind: carry.proposal.remind,
    recurring: carry.proposal.recurring ?? null,
    inherited: carry.inherited.join(",") || null,
  });
  return {
    from,
    eventDate: carry.proposal.eventDate,
    remind: carry.proposal.remind,
    recurring: carry.proposal.recurring ?? null,
    ...(carry.recurringDropped === true ? { recurringDropped: true } : {}),
    ...(carry.droppedAhead === undefined ? {} : { droppedAhead: carry.droppedAhead, droppedRemind: carry.droppedRemind ?? "quiet" }),
    ...(carry.namedOther === undefined ? {} : { namedOther: carry.namedOther }),
    inherited: carry.inherited,
    moved,
  };
}

/**
 * CLOSING A REMINDER CHAIN (2026-10-14, Group 1 check-in, lightly held). One
 * obligation can sit on several memories of one chain — `reminderFrom`
 * backwards, `reminderMovedTo` forwards — and a "done" that `updates` one of
 * them cleared only the holder's date, so the rest kept theirs and kept
 * coming back. This walks both ways from `from` (raw pointer ids, cycle-safe,
 * at most `DATE_LINEAGE_MAX` memories) and returns the chain without `from`;
 * it is read before the move, which rewrites `from`'s forward pointer. Then
 * `closeReminderChain` clears every live one that still holds a date, kept in
 * its version like any revise. Only the chain: a separate memory of the same
 * obligation is listed in the reply for the writer to close, never closed
 * here. Each clear on its own; a failed one is emitted and skipped.
 */
export function reminderChain(cp: Counterpart, from: string): string[] {
  const seen = new Set<string>([from]);
  const chain: string[] = [];
  const queue: string[] = [from];
  // The RAW id each pointer names, never `Store#resolve`d (review of #493):
  // resolving follows supersession and merges, which can land on another
  // obligation's memory. A pointer at a superseded, archived or missing row
  // ends that branch there.
  const pointer = (id: string, key: string): string | null => {
    try {
      const next = cp.store.readProse(id).meta[key];
      if (typeof next !== "string") return null;
      const row = cp.store.row(next);
      return row === undefined || row.superseded_by !== null || row.archived === 1 ? null : next;
    } catch {
      return null;
    }
  };
  while (queue.length > 0) {
    const id = queue.shift() as string;
    for (const next of [pointer(id, DATE_FROM_META), pointer(id, DATE_MOVED_TO_META)]) {
      if (next === null || seen.has(next)) continue;
      if (chain.length >= DATE_LINEAGE_MAX) return chain;
      seen.add(next);
      chain.push(next);
      queue.push(next);
    }
  }
  return chain;
}

/**
 * The other half of `reminderChain`: each of its memories that still holds a
 * date has it cleared, marked spent by the closing memory
 * (`REMINDER_SPENT_BY_META`, as a `done` holder marks the one it spends), and
 * the date it had recorded on it (`DATE_WAS_META`), `how` it ended.
 * `closeThread`'s guard first (review of #493): a protected memory keeps its
 * date and comes back as `skipped`, for the reply to list. An undo of the write's settle puts back the holder's date
 * only, not these (the settle records one reminder).
 */
export function closeReminderChain(
  cp: Counterpart,
  chain: readonly string[],
  successor: string,
  how: ReminderEnd,
): { closed: string[]; skipped: string[] } {
  const closed: string[] = [];
  const skipped: string[] = [];
  for (const id of chain) {
    if (id === successor) continue;
    const row = cp.store.row(id);
    if (row === undefined || row.archived === 1 || row.event_date === null) continue;
    if (row.protected === 1) {
      skipped.push(id);
      continue;
    }
    try {
      cp.store.revise(id, { eventDate: null, meta: { [REMINDER_SPENT_BY_META]: successor, ...dateWasPatch(cp.store, id, how, successor) }, reason: "reminder-spent" });
      closed.push(id);
    } catch (err) {
      cp["emit"]("counterpart.reminder.chain.failed", id, { successor, error: errCode(err) });
    }
  }
  if (closed.length + skipped.length > 0) cp["emit"]("counterpart.reminder.chain.closed", successor, { closed: closed.length, skipped: skipped.length });
  return { closed, skipped };
}

/**
 * A saved memory that names a card anywhere in its title or body counts as a
 * use of that card, so someone talked about every day keeps their card, and
 * one who faded comes back (schemas NOTES §15). Every door that mints calls
 * this: a deposit, a sweep, an episode ingestion. Fail-open: the memory has
 * already landed.
 *
 * A write's WORDS never birth a card (2026-10-11, Group 3 part D; the writer
 * naming a person beside it does, `namePeople` below). The title door
 * that used to (`mentionFromProposal`) passed the memory's title as the name,
 * and an authored title is a sentence that never occurs verbatim in its own
 * body: 84 entity and person memories, 0 births (review 12 §3a). Cards are
 * born at the boundary, from the names the memories keep saying
 * (`Schemas#birthsFromNames`, the sleep cycle's `births` phase).
 */
export function creditNamedIn(
  cp: Counterpart,
  title: string | null,
  body: string,
  day: number,
  memoryId: string,
  door: string,): void {
  if (cp.observer) return;
  try {
    const out = cp.schemas.creditNamedIn({
      text: title === null ? body : `${title}\n${body}`,
      day,
      ref: memoryId,
    });
    if (out.credited.length + out.refused.length + out.revived.length + out.ambiguous === 0) return;
    cp["emit"]("counterpart.mention.named", memoryId, {
      door,
      credited: out.credited.length,
      refused: out.refused.length,
      revived: out.revived.length,
      ambiguous: out.ambiguous,
      day,
    });
  } catch (err) {
    cp["emit"]("counterpart.mention.named.failed", memoryId, { door, code: errCode(err) });
  }
}

/**
 * THE PEOPLE THE WRITER NAMED BESIDE A MEMORY (2026-12-29): each gets a
 * person's record now, or the one it has is re-filed as a person's, and the
 * memory is linked to it (`Schemas#namePerson`). The night's name tally stays
 * the backstop for everyone the writer does not name. Fail-open: the memory
 * has landed, and a name that is refused is said beside it.
 */
function namePeople(cp: Counterpart, names: readonly string[] | undefined, memoryId: string, day: number): DepositPerson[] | null {
  if (names === undefined || names.length === 0 || cp.observer) return null;
  const out: DepositPerson[] = [];
  const seen = new Set<string>();
  for (const raw of names) {
    if (typeof raw !== "string" || raw.trim().length === 0 || seen.has(raw.trim().toLowerCase())) continue;
    seen.add(raw.trim().toLowerCase());
    // Past the limit: not taken, and said.
    if (seen.size > SCHEMAS_TUNABLES.NAMED_PEOPLE_MAX) {
      out.push({ name: raw.trim(), ok: false, reason: "too-many-names", id: null, born: false, refiled: false });
      continue;
    }
    try {
      const r = cp.schemas.namePerson({ name: raw, memoryId, day });
      out.push({ name: r.name, ok: r.ok, reason: r.reason, id: r.id, born: r.born, refiled: r.refiled, ...(r.namedOnly ? { namedOnly: true } : {}), ...(r.joined === null ? {} : { joined: r.joined }), ...(r.near === null ? {} : { near: r.near }) });
    } catch (err) {
      out.push({ name: raw.trim(), ok: false, reason: errCode(err), id: null, born: false, refiled: false });
    }
  }
  return out.length === 0 ? null : out;
}

/**
 * A FACT FOR A PERSON'S CARD, WRITTEN IN A SESSION (2026-12-29, `dream/cards.ts`). Two ways onto a card, both
 * after every settle of this write has landed:
 *   - it settled over a fact a card lists (changed, corrected, or told again): it takes that fact's place;
 *   - it was saved as `kind: person` with exactly one name in `people`: a fact about that person.
 * A save with no `people`, or with several names, is what it always was. Fail-open: the memory has landed.
 */
function cardFor(cp: Counterpart, memoryId: string, kind: string, sent: readonly string[] | undefined, people: readonly DepositPerson[] | null, settled: readonly (string | null | undefined)[], retold: string | null): CardSaid | null {
  if (cp.observer) return null;
  try {
    for (const old of [...settled, retold]) {
      const took = old === null || old === undefined ? null : placeTaken(cp.store, old, old === retold);
      if (took === null) continue;
      const { heir: _heir, ...said } = took;
      return said;
    }
    const names = new Set((sent ?? []).filter((x) => typeof x === "string" && x.trim().length > 0).map((x) => x.trim().toLowerCase()));
    if (kind !== "person" || names.size !== 1 || people === null) return null;
    const who = people[0];
    if (who === undefined || !who.ok || who.id === null) {
      const why =
        who?.reason === "held-as-another-kind"
          ? "that name is a place, a project or another kind of thing here, not a person"
          : who?.reason === "second-self-refused" || who?.reason === "near-the-owners-name"
            ? "that is the owner's name or your own, and their card is not written this way"
            : `nobody's record took that name (${who?.reason ?? "unknown"})`;
      return { on: false, person: null, name: who?.name ?? null, why };
    }
    return sayOnCard(cp.store, memoryId, who.id);
  } catch (err) {
    return { on: false, person: null, why: errCode(err) };
  }
}

/**
 * A relay against the memory it names (S2): linked when it is the same thing
 * (`same-links.ts#relayHolds`). `family`: the original and every telling
 * already linked "same as" to it, so a third copy is never settled over a
 * second. Never throws: a check that cannot read links nothing.
 */
function relayCheck(cp: Counterpart, id: string, from: string): { from: string; link: boolean; why: string; family: string[] } {
  try {
    const persons = new Set(cp.store.subjectsOfKind("person"));
    const relay = sameMemoryOf(cp.store, id, persons);
    const original = sameMemoryOf(cp.store, from, persons, new Set(cp.store.deniedIds()));
    if (relay === null || original === null) return { from, link: false, why: "unreadable", family: [] };
    const d = relayHolds(relay, original);
    const family = [from, ...(cp.store.sameLinksOf([from]).get(from) ?? []).map((l) => l.other).filter((o) => o !== id)];
    return { from, link: d.link, why: d.why, family };
  } catch {
    return { from, link: false, why: "unreadable", family: [] };
  }
}
