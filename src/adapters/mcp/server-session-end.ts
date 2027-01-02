/** `McpServer`'s `session_end` and `chapter` tools: the deposit, the write-up, what the session drew on, and the handoff (bodies moved out of `server.ts`, 2026-10-11; the class keeps a delegate for each). */
import { CLAIM_NOTHING_NEW, claimUnwritten } from "../../core/coverage/index.js";
import { DREW_ON_MAX_PER_BOUNDARY, RECALL_CREDIT_EVENT } from "../../core/counterpart.js";
import type { ChapterResult, Counterpart, DepositResult } from "../../core/counterpart.js";
import { CONTRADICTION_TUNABLES, NEIGHBOURS_HINT } from "../../core/reconsolidation.js";
import type { Neighbour } from "../../core/reconsolidation.js";
import { conditionOf } from "../../core/said-line.js";
import { UNBOUND_SESSION } from "../../core/types.js";
import { CLAUDE_AI_HOST } from "../hosts.js";
import { installedVersion, isSessionId, markNothingNew, readSession, sameScope } from "../sessions.js";
import { writeUpDoor } from "./write-up.js";
import { WRITE_UP_SETTLED_BY_META, writeUpCheck, writeUpMaybeNote, writeUpSettledNote, writeUpSkippedDetail } from "../../core/write-up-check.js";
import { memoryClosedTo } from "../../core/dream/slices.js";
import { redactSecrets } from "../../core/encode/index.js";
import type { MemoryRow } from "../../core/store/index.js";
import type { ToolResult } from "./server-options.js";
import {
  readDimensions,
  readAbout,
  readWriteFacts,
  doneDateAsOccurred,
  readRelayedFrom,
  readTags,
  relayDiffers,
  MEMORY_KINDS,
  reminderEcho,
  quietedEcho,
  saidByUnread,
  ownPlumbingEcho,
  titleEcho,
  factsEcho,
  tagsEcho,
  broughtBackEcho,
  readPeople,
  peopleEcho,
  cardEcho,
  threadOf,
  holdsEcho,
} from "./server-args.js";
import { MEMORIES_SAVED_NOTE, NEXT_CHAPTER_NOTE, TITLE_ASKED_NOTE, chatWordsFor, conditionNote, threwDetail } from "./server-words.js";
import {
  WriteNotes,
  dropDimensions,
  factsDropped,
  isHow,
  isKind,
  normalizeMemoryFields,
  LEVEL_HINT,
  allAtDefault,
  noneEndedEcho,
  noneEndsOf,
  readNoneWords,
  removedOf,
  readAboutLoose,
  readMemoriesList,
  readFeelingsLoose,
  readReminderLoose,
  readTraitsLoose,
} from "./server-args.js";
import type { FeelingsRead, ReminderRead, AboutRead, TraitsRead, FactsRead, TagsRead } from "./server-args.js";
import type { McpServer } from "./server.js";

/** What a wordless entry is told (review of #822): every entry needs its words, a close too. */
export const ENTRY_CONTENT_REQUIRED =
  "Every entry needs `content` (or `text`): the memory in words. To close one that is done, send `updates` with its id, `unresolved: false` or `eventDate: \"none\"`, and a line saying it is done.";

/**
 * `session_end` — the MEMORIES half of the Stop ask's return channel.
 *
 * Per-entry failure isolation (scar E1): one refused entry announces itself
 * and its siblings still land. A single bad item failing the whole dump is
 * how a session's memory becomes all-or-nothing at exactly the moment there
 * is no second chance to write it.
 */
export async function sessionEndTool(server: McpServer, args: Record<string, unknown>): Promise<ToolResult> {
  if (server.observer) return server["standDown"]("session_end");
  const bound = server["requireBoundSession"](args["session"], "session_end");
  if (bound !== null && !keepsUnnamed(server, args)) return bound;

  // THE WRITE-UP DOOR (roadmap C2) — diverted HERE, after the bind (the
  // WRITING session is this one, bound exactly as always) and before anything
  // else reads the call: a write-up never writes a handoff and never marks
  // "nothing new". Everything it does and refuses is `write-up.ts`'s.
  // ONLY A NON-EMPTY STRING diverts (PR #192 review, m1): a host or model that
  // sends unused optional fields as `null` or `""` must not have every
  // ordinary answer refused as a write-up of nobody.
  //
  // `drewOn` (2026-10-11) is read before the divert (review of #385), so a
  // write-up that names what it drew on is credited as any other answer is:
  // the writing session is this one, and so is the shown set the guard
  // reads. It is credited whatever the rest of the call does, and its
  // outcome rides out on every answer below.
  const drewOn = server["drewOnField"](args["drewOn"], "session_end");
  // `rated` (2026-10-14) is read in the same place and for the same reasons,
  // after `drewOn` so each rating can say whether its id was drawn on — and,
  // in the 2026-10-19 experiment, so a 3 lifts drewOn's engaged credit the
  // same day. It rides out beside it.
  const rated = server["ratedField"](args["rated"], drewOn);
  const extra: Record<string, unknown> = { ...(drewOn === null ? {} : { drewOn }), ...(rated === null ? {} : { rated }) };
  if (typeof args["writeUp"] === "string" && args["writeUp"].length > 0) return server["writeUpField"](args, extra);

  // THE HANDOFF FIRST, and before the memories check on purpose (E1). It is a
  // FIELD on this call and not one of the entries, so a dump whose `memories`
  // array is malformed must not also throw away the one line telling the next
  // session in this directory where the work stands. The outcome rides out on
  // the refusal too, so nothing is lost silently either way.
  //
  // A DESKTOP CALL THAT NAMED NO SESSION leaves and retires no handoff
  // (review of #295, MINOR-4, at the hosts session's ask). It was bound to
  // the most recent live Desktop session, which may be another chat's — and
  // a handoff is keyed by its session, so chat A's would revise or clear
  // chat B's. Both fields are refused by name; the rest of the call, the
  // memories included, goes through as it always did.
  const unnamed = isUnnamed(server);
  const handoff = unnamed ? server["unnamedHandoffField"](args["handoff"]) : server["writeHandoffField"](args["handoff"]);
  // Retiring others' handoffs here by id (2026-09-30) rides the same rules:
  // it lands before the memories check, it counts as landing something, and
  // its outcomes ride out beside the answer.
  //
  // THE HANDOFF THIS CALL JUST WROTE IS NEVER RETIRED BY IT (2026-12-01).
  // A session's write revises its own row in place, so the id stays the same;
  // a model that sent a new `handoff` plus `retireHandoff: [its old id]`
  // ("the old note is done, here is the new one") had the retire archive the
  // note it had just written, and the folder was left with none. That id is
  // answered `kept` instead; every other id retires as before.
  const retiredRaw = args["retireHandoff"];
  const justWritten =
    handoff !== null &&
    handoff["written"] === true &&
    (handoff["reason"] === "created" || handoff["reason"] === "revised") &&
    typeof handoff["id"] === "string"
      ? handoff["id"]
      : null;
  let retired: Record<string, unknown>[] | null = null;
  if (!unnamed) {
    retired = server["retireHandoffField"](retiredRaw, justWritten);
  } else if (!(Array.isArray(retiredRaw) && retiredRaw.length === 0)) {
    const refused = server["unnamedHandoffField"](retiredRaw);
    retired = refused === null ? null : [refused];
  }

  // `memories` not sent as a list (review of #818): one object is a list of
  // one; a JSON string of a list is that list; a plain string is one entry.
  // Said in `readAs`. Anything else is still `memories-required` below.
  const { list: raw, readAs: memoriesReadAs } = readMemoriesList(args["memories"]);
  // NOTHING WORTH KEEPING IS A REAL ANSWER — and until 2026-09-21 it was not
  // one on this door (new-user finding #12). A session that learned nothing
  // durable but is leaving work half-finished sends the handoff and an empty
  // list, and got back an ERROR naming a missing field while the handoff it
  // had just asked for was already on disk. A model that reads its own result
  // learns from that to stop sending handoffs, or to invent a memory.
  //
  // Three cases, and only the first is new:
  //
  //   - A handoff LANDED (written or cleared) and there are no memories →
  //     success, saying so. `deposited` is 0 and `isError` is false, because
  //     something did land.
  //   - A handoff was sent and REFUSED (`no-scope`, `too-large`, `not-text`,
  //     `nothing-to-clear`) with no memories → nothing landed, so the refusal
  //     stands and the handoff's own outcome rides out on it.
  //   - Neither — no handoff and no memories → `memories-required`, as
  //     before. So is a `memories` that is not an array: a caller who sent the
  //     wrong TYPE wants to be told. (The published schema no longer marks
  //     `memories` required — the write-up fetch leaves it out, PR #192 m2 —
  //     so this refusal is where the rule is enforced.)
  //
  // AND A FOURTH, 2026-09-23 (B1, owner's decision 4): `memories: []` is
  // "nothing new" WHATEVER happened to the handoff — accepted, minting
  // nothing, and RECORDED, so an honest empty answer is no longer the same
  // silence as no answer at all. Only an explicit empty ARRAY: a call that
  // left the field out has not answered anything, and stays
  // `memories-required`.
  //
  // A handoff that came with it rides out beside the answer, whatever its
  // outcome (review M2: a refused handoff used to turn the whole call into
  // `memories-required`, naming a field the caller HAD sent — new-user
  // finding #12's mechanism, reopened). `nothing-to-clear` — `handoff: ""`
  // where no pointer stands — is a no-op, not an error: the field's own
  // description invites `""` exactly when the work is finished. Any other
  // refusal (`too-large`, `not-text`, `no-scope`, …) sets `isError`, because
  // something the caller sent did not land and resending it can fix that —
  // but the reason stays `nothing-new` and the answer is recorded either way.
  //
  // The record is a mark on the session's registry entry (`nothingNewAt`),
  // not a durable event row: a new durable event NAME is a core change
  // (`AdapterDurableEventName`), and the registry is where "did this session
  // answer" is already read from. Every success with no memories leaves it,
  // handoff-only included. It does not move pacing and does not need to — the
  // pacer advanced when the ask went out (`self/index.ts#openChapter`).
  const session = server.session ?? UNBOUND_SESSION;
  const landed =
    (handoff !== null && handoff["written"] === true) ||
    (retired !== null && retired.some((r) => r["written"] === true));
  const noMemories = raw === undefined || (Array.isArray(raw) && raw.length === 0);
  const emptyList = Array.isArray(raw) && raw.length === 0;
  if ((landed && noMemories) || emptyList) {
    const marked = markNothingNew(server["registryDir"], session, server["nowFn"]()) !== null;
    // "NOTHING NEW" WRITES THE STRETCH UP (2026-09-30): a claim with no
    // proposal behind it, in `coverage.jsonl`, so the ledger reads one file —
    // in THIS project only, as a memory's claim is. A handoff alone claims nothing.
    if (emptyList) claimUnwritten(server.counterpart.spans, { session, scope: server.scope, by: CLAIM_NOTHING_NEW, ref: session });
    const handoffFailed =
      (handoff !== null && handoff["written"] !== true && handoff["reason"] !== "nothing-to-clear") ||
      // `not-here` is the retire's `nothing-to-clear`: an id already
      // retired (by its writer or another session) is not a failure to fix,
      // and neither is `kept`, the id this call's own handoff just replaced.
      (retired !== null && retired.some((r) => r["written"] !== true && r["reason"] !== "not-here" && r["reason"] !== "kept"));
    server["emit"]("mcp.session_end", session, {
      entries: 0,
      deposited: 0,
      refused: 0,
      handoff: landed,
      nothingNew: true,
      recorded: marked,
    });
    return server["result"](
      {
        session,
        entries: 0,
        deposited: 0,
        refused: 0,
        outcomes: [],
        reason: landed ? "handoff-only" : "nothing-new",
        // Whether the answer reached the session's record. `false` means the
        // registry could not be written (or the record was pruned): the
        // answer still stands, and the caller can see it was not kept.
        recorded: marked,
        ...(handoff === null ? {} : { handoff }),
        ...(retired === null ? {} : { retired }),
        ...extra,
        ...memoriesReadAs,
      },
      handoffFailed,
    );
  }
  if (!Array.isArray(raw) || raw.length === 0) {
    return server["refuse"]("session_end", "memories-required", {
      ...(handoff === null ? {} : { handoff }),
      ...(retired === null ? {} : { retired }),
      ...extra,
    });
  }
  // Kept under no chat (`keepsUnnamed`): the shared id's spans are other calls', so it covers none of them.
  const { outcomes, deposited, duplicates, entries, notes } = await server["depositEntries"](raw, session, server.session === null ? false : undefined);
  const remote = server.host === CLAUDE_AI_HOST;
  server["emit"]("mcp.session_end", session, {
    entries: entries.length,
    deposited,
    refused: entries.length - deposited,
    handoff: handoff === null ? false : handoff["written"] === true,
    // PER-ENTRY REASONS (2026-11-13, PR 0 of the tool trim): one flat count per
    // refusal code, and how many fields were dropped — codes only, the log's rule.
    ...refusalCounts(outcomes),
    dropped: notes.reduce((s, n) => s + n.dropped.length, 0),
  });
  const answer = server["result"](
    {
      session,
      entries: entries.length,
      deposited,
      refused: entries.length - deposited,
      outcomes,
      // One line for the whole dump, when any entry came back with neighbours.
      ...(outcomes.some((o) => o["neighbours"] !== undefined) ? { neighboursHint: `${server.settleHint(NEIGHBOURS_HINT)}${conditionNote(outcomes.flatMap((o) => (o["neighbours"] as readonly Neighbour[] | undefined) ?? []))}` } : {}),
      // MW1: once for the dump, when every feeling stored in it was left at its ordinary strength.
      ...(allAtDefault(outcomes) ? { levelHint: LEVEL_HINT } : {}),
      ...(handoff === null ? {} : { handoff }),
      ...(retired === null ? {} : { retired }),
      ...extra,
      ...memoriesReadAs,
      ...(remote && unnamed && deposited > 0 ? { savedNote: MEMORIES_SAVED_NOTE } : {}),
    },
    // On the remote door a call sent again with its id (2026-12-23), every memory saved the first time, is no error.
    deposited === 0 && !(remote && duplicates === entries.length),
  );
  server["noteWrite"]("session_end", answer, notes, outcomes);
  return answer;
}

/**
 * IS THIS CALL FROM A CHAT NOBODY NAMED? Bound to the most recent one, which may be another's, or (`keepsUnnamed`) to
 * none: nothing keyed by a chat (a handoff, `drewOn`, `rated`) is written for it.
 */
function isUnnamed(server: McpServer): boolean {
  return server["callBoundBy"] === "most-recent" || server.session === null;
}

/** Where an unnamed call was filed, for its refusals; nothing when it was filed under no chat. */
function filedUnder(server: McpServer): string {
  return server.session === null ? "" : `, so it was filed under the most recent ${chatWordsFor(server.host).sessionWords} (${server.session}), which may be another chat's`;
}

/**
 * A `session_end` WITH MEMORIES AND NO ID LOSES NONE OF THEM ON THE REMOTE DOOR (2026-12-23): with no live chat to file
 * them under, they are kept under none, as `remember` keeps one there, and the result says so (`withUnboundReason`).
 * Only when it named no chat, and has memories to keep; a write-up of another session still needs its writer.
 */
function keepsUnnamed(server: McpServer, args: Record<string, unknown>): boolean {
  const { session, writeUp } = args;
  if (server.host !== CLAUDE_AI_HOST || (typeof session === "string" && session.length > 0)) return false;
  if (typeof writeUp === "string" && writeUp.length > 0) return false;
  const { list } = readMemoriesList(args["memories"]);
  return Array.isArray(list) && list.length > 0;
}

/** One flat count per refusal code (`refused.<code>`), for the log line: its values are scalars only. */
function refusalCounts(outcomes: readonly Record<string, unknown>[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const o of outcomes) {
    if (o["stored"] === true || typeof o["reason"] !== "string") continue;
    const code = typeof o["malformed"] === "string" ? `${o["reason"]}.${o["malformed"]}` : o["reason"];
    const key = `refused.${code}`.replace(/[^A-Za-z0-9_.-]/gu, "_").slice(0, 64);
    out[key] = (out[key] ?? 0) + 1;
  }
  return out;
}

/**
 * THE ROAD EVERY `session_end` ENTRY TAKES — a write-up's included (C2):
 * one draft per item, the gate battery through `submitSessionEnd`, and
 * per-entry isolation (scar E1). Extracted, not changed, so the write-up
 * door's memories cannot take a different road from an ordinary answer's —
 * except WHOSE words they cover, which the door says (`cover`).
 */
export async function depositEntries(
  server: McpServer,
  raw: readonly unknown[],
  session: string,
  /** Whose words the entries cover (`SessionEndDepositContext.cover`). Absent: this
   *  session's own — every caller but the write-up door. */
  cover?: false | { readonly session: string },
  /** Where the memories are filed. Absent: this server's scope — every caller
   *  but a GRANTED write-up (`sessions.ts#SessionRecord.mayWriteUp`), whose
   *  memories go under the scope the subject was lived in. */
  scope?: string,
  /** A WRITE-UP's memories (2026-10-01): whose stretch they write up and the
   *  day it was lived — carried on each memory, marked second-hand. */
  writeUp?: { readonly session: string; readonly happenedOn: string | null },
  /** THE WRITE-UP CHECK (W2, 2026-12-20, `core/write-up-check.ts`): the part's
   *  last word (UTC ms). Absent: nothing is checked (every caller but a write-up). */
  check?: { readonly since: number },): Promise<{ outcomes: Record<string, unknown>[]; deposited: number; duplicates: number; entries: Record<string, unknown>[]; notes: WriteNotes[] }> {
  const entries: Record<string, unknown>[] = [];
  const feelingsOf: FeelingsRead[] = [];
  const datedOf: ReminderRead[] = [];
  const aboutOf: AboutRead[] = [];
  const traitsOf: TraitsRead[] = [];
  const factsOf: FactsRead[] = [];
  const tagsOf: TagsRead[] = [];
  const peopleOf: (string[] | undefined)[] = [];
  const relayOf: (string | null)[] = [];
  // FAIL OPEN (2026-11-13): each entry is cleaned before any reader sees it
  // (`server-args.ts#normalizeMemoryFields`). An optional field that cannot be read is dropped
  // and said on THAT entry's outcome; the entry itself is refused only for
  // what is wrong with its content (none, a stub, a duplicate, a credential).
  const notesOf: WriteNotes[] = [];
  const today = server["today"]();
  const ctx = server["normalizeContext"]();
  for (const sent of raw) {
    const notes = new WriteNotes();
    notesOf.push(notes);
    // An entry sent as its words alone is that memory.
    let item: unknown = sent;
    if (typeof sent === "string" && sent.trim().length > 0) {
      item = { content: sent };
      notes.read("entry", "(text)", "{content}");
    }
    if (item === null || typeof item !== "object" || Array.isArray(item)) {
      entries.push({ content: "" });
      feelingsOf.push({ inputs: [] });
      datedOf.push({ fields: {}, remindIgnored: false });
      aboutOf.push({ mark: null });
      traitsOf.push({ inputs: [] });
      factsOf.push({ sent: {}, dropped: [], notes: [] });
      tagsOf.push({ dropped: [] });
      peopleOf.push(undefined);
      relayOf.push(null);
      continue;
    }
    let rec: Record<string, unknown>;
    try {
      rec = await normalizeMemoryFields(item as Record<string, unknown>, "content", ctx, notes);
    } catch {
      // The fallback still reads "none" as null (GM2).
      rec = { ...(item as Record<string, unknown>) };
      readNoneWords(rec);
    }
    const draft: Record<string, unknown> = { content: rec["content"] };
    // Only what intake takes reaches it: its refusal would be the entry's loss.
    if (isKind(rec["kind"])) draft["kind"] = rec["kind"];
    else if (rec["kind"] !== undefined && rec["kind"] !== null) notes.drop("kind", "kind-unknown", rec["kind"]);
    if (typeof rec["title"] === "string") draft["title"] = rec["title"];
    if (typeof rec["updates"] === "string") draft["updates"] = rec["updates"];
    if (isHow(rec["how"]) || rec["how"] === null) draft["how"] = rec["how"];
    else if (rec["how"] !== undefined) notes.drop("how", "how-unknown", rec["how"]);
    if (typeof rec["unresolved"] === "boolean") draft["unresolved"] = rec["unresolved"];
    if (rec["settlesWhen"] !== undefined) draft["settlesWhen"] = rec["settlesWhen"];
    const claimed = rec["salience"];
    if (claimed === null || (typeof claimed === "number" && Number.isFinite(claimed) && claimed >= 0 && claimed <= 1)) draft["claimed"] = claimed;
    else if (claimed !== undefined) notes.drop("salience", "not-a-number", claimed);
    // A bad dimension is dropped and said, the entry kept (2026-11-13: it
    // rode to intake, which refused the whole entry).
    const entryDims = readDimensions(rec) ?? dropDimensions(rec, notes);
    if (Object.keys(entryDims).length > 0) draft["salience"] = entryDims;
    // The reminder date (2026-09-26), per entry: one that cannot be read is
    // dropped and said on this entry, which still lands (2026-11-13).
    // A done whose date has passed keeps it as occurredOn instead (SO1 step 2).
    const datedRead = readReminderLoose(rec, notes);
    const factsRead = readWriteFacts(rec, today);
    const doneAt = doneDateAsOccurred(rec, datedRead, factsRead, today);
    const dated = doneAt.dated;
    Object.assign(draft, dated.fields);
    datedOf.push(dated);
    entries.push(draft);
    feelingsOf.push(readFeelingsLoose(rec["feelings"], notes));
    aboutOf.push(readAboutLoose(rec["about"], notes));
    traitsOf.push(readTraitsLoose(rec["traits"], notes));
    factsOf.push(doneAt.facts);
    tagsOf.push(readTags(rec));
    peopleOf.push(readPeople(rec));
    // RELAYS POINT HOME (S2): the original this entry relays, checked; a bad one is dropped and said.
    relayOf.push(readRelayedFrom(rec, server.counterpart.store, session, notes));
  }

  const outcomes: Record<string, unknown>[] = [];
  let deposited = 0;
  let duplicates = 0;
  // The ids this call has written so far, and how many neighbours it listed (M1).
  const batch: string[] = [];
  let listed = 0;
  // One slot past the room per call, for a late answer's ask (review of #1066).
  let reserved = 0;
  const model = server["sessionModel"]();
  const fence = check === undefined ? undefined : writeUpFence(server, scope ?? server.scope);
  for (const [n, draft] of entries.entries()) {
    // Feelings, the date, `about` and traits that could not be read were
    // dropped and said above (2026-11-13); they no longer refuse the entry.
    const feelings = feelingsOf[n] ?? { inputs: [] };
    const dated = datedOf[n] ?? { fields: {}, remindIgnored: false };
    const about = aboutOf[n] ?? { mark: null };
    const traits = traitsOf[n] ?? { inputs: [] };
    const notes = notesOf[n] ?? new WriteNotes();
    if ("refused" in feelings || "refused" in dated || "refused" in about || "refused" in traits) {
      // Unreachable since the loose readers; kept so a type change cannot lose an entry in silence.
      outcomes.push({ stored: false, reason: "threw", detail: "an optional field could not be read", ...notes.payload() });
      continue;
    }
    const sentFacts = factsOf[n] ?? { sent: {}, dropped: [], notes: [] };
    // THE WRITE-UP CHECK (W2, `core/write-up-check.ts`): an entry already saved
    // is not minted again; one that may be settled is minted, and says so. With
    // `SETTLE` on (off until measured), one a newer memory clearly settled is
    // minted as history, not open.
    const checked =
      check === undefined
        ? null
        : writeUpCheck(
            server.counterpart.store,
            {
              title: typeof draft["title"] === "string" ? draft["title"] : null,
              content: typeof draft["content"] === "string" ? draft["content"] : "",
              status: typeof sentFacts.sent.status === "string" ? sentFacts.sent.status : null,
              unresolved: typeof draft["unresolved"] === "boolean" ? draft["unresolved"] : null,
              updates: typeof draft["updates"] === "string" ? draft["updates"] : null,
              eventDate: typeof draft["eventDate"] === "string" ? draft["eventDate"] : null,
              settlesWhen: draft["settlesWhen"],
              remind: typeof draft["remind"] === "string" ? draft["remind"] : null,
              occurredOn: typeof sentFacts.sent.occurredOn === "string" ? sentFacts.sent.occurredOn : null,
              recurring: draft["recurring"],
              about: about.mark,
              kind: typeof draft["kind"] === "string" ? draft["kind"] : null,
              feelings: feelings.inputs.length,
              traits: traits.inputs.length,
            },
            { since: check.since, day: writeUp?.happenedOn ?? null, exclude: batch, elsewhere: server["askFolders"](false, scope ?? server.scope).elsewhere, ...(fence === undefined ? {} : { closed: fence }) },
          );
    if (checked !== null && "skip" in checked) {
      // Counted as landed, as a duplicate is: the store already holds what it says,
      // so a part whose every entry was skipped still closes (`nothing-landed`).
      duplicates += 1;
      outcomes.push({
        stored: false,
        reason: "write-up-saved",
        skippedFor: { id: checked.skip.id, ...(checked.skip.title === null ? {} : { title: checked.skip.title }) },
        detail: writeUpSkippedDetail(checked.skip.id),
        ...notes.payload(factsDropped(sentFacts)),
      });
      continue;
    }
    const settledBy = checked !== null && "settled" in checked ? checked.settled : null;
    let facts = sentFacts;
    if (settledBy !== null) {
      const { status: _open, ...rest } = sentFacts.sent;
      void _open;
      facts = { ...sentFacts, sent: rest };
      delete draft["unresolved"];
      delete draft["settlesWhen"];
    }
    const tags = tagsOf[n] ?? { dropped: [] };
    // A READER HOST'S ENTRY (CX2): its host, and `me` kept as its own note.
    const reader = server["readerDeposit"](about.mark, draft["kind"], model, feelings.inputs, facts.sent);
    const ended = noneEndsOf({ updates: draft["updates"], recurring: draft["recurring"], occurredOn: facts.sent.occurredOn }, (id) => server.counterpart.store.row(id), (id) => server.counterpart["reminderHolder"](id));
    let result: DepositResult;
    try {
      result = await server.counterpart.submitSessionEnd(draft, {
        session,
        scope: scope ?? server.scope,
        // The day this server reads, for a done that closes one occurrence (2026-10-20).
        at: server["today"](),
        facts: reader.facts,
        // Who said it decides how it speaks (P8 lane W): an unreadable saidBy is not the owner.
        ...(saidByUnread(facts) ? { saidByUnread: true } : {}),
        ...(reader.readerMeta === undefined ? {} : { readerMeta: reader.readerMeta }),
        ...(tags.sent === undefined ? {} : { tags: tags.sent }),
        ...(peopleOf[n] === undefined ? {} : { people: peopleOf[n] as string[] }),
        ...(reader.host === undefined ? {} : { host: reader.host }),
        ...(reader.readerSelf === undefined ? {} : { readerSelf: reader.readerSelf }),
        // What it is about sets an unclaimed entry's default floor (2026-10-10).
        about: reader.about,
        // The dump's earlier entries: never read as an earlier state of this one.
        siblings: [...batch],
        ...(relayOf[n] === null || relayOf[n] === undefined ? {} : { relayedFrom: relayOf[n] as string }),
        ...(cover === undefined ? {} : { cover }),
        ...(model === undefined ? {} : { model }),
        ...(writeUp === undefined ? {} : { writeUp }),
        // The nightly run's own writing (lane C3): it never corrects a belief at once.
        ...(server["nightRun"]() ? { night: true } : {}),
      });
    } catch (err) {
      // Isolation, not a lost dump: this entry failed, the rest still run.
      outcomes.push({ stored: false, reason: "threw", detail: threwDetail(err), ...notes.payload(factsDropped(facts)) });
      continue;
    }
    relayDiffers(result, relayOf[n] ?? null, notes);
    if (result.deposited) deposited += 1;
    // A settled entry says by whom, on the row (`SETTLE` on only).
    if (settledBy !== null && result.deposited && result.memoryId !== null) {
      try {
        const id = result.memoryId;
        server.counterpart.store.door(() => server.counterpart.store.revise(id, { meta: { [WRITE_UP_SETTLED_BY_META]: settledBy.id }, reason: "write-up-settled" }));
      } catch {
        /* bookkeeping: the reply still names it */
      }
    }
    if (result.reason === "duplicate-content") duplicates += 1;
    // A refusal names what to fix. `malformed` alone sent the author back to
    // guess (IMPROVEMENTS U11: a kind outside the enum came back as a bare
    // "malformed"); intake's own reason rides out, and an unknown kind lists
    // the kinds that exist.
    const malformed = result.malformed ?? null;
    // Bounded per dump (M1): a long dump shares NEIGHBOURS_PER_CALL between its entries.
    // The open-ask line only for an ask from ANOTHER folder (W2, 2026-12-20).
    // AS1 narrowed (POLISH 12-17) took it off here: it landed as the session
    // closed, where no one acted on it, and this call's own ask already lists
    // this session's open items, with ids to close. That list never holds
    // another folder's ask, and the walk's stale asks were answered in
    // another folder with no `updates`: nothing else names the ask to the
    // one session that knows it is answered.
    // Not on a GRANTED write-up (`scope` given): `remember` is refused to that
    // runner, so a line asking it to settle is a step it can't take, and this
    // server's folder is the runner's, not the subject's.
    const room = Math.min(CONTRADICTION_TUNABLES.NEIGHBOURS, CONTRADICTION_TUNABLES.NEIGHBOURS_PER_CALL - listed);
    const neighbours = server["neighboursOf"](result, batch, room, session, scope === undefined && (room > 0 || reserved < 1) ? "elsewhere" : false);
    if (room <= 0 && neighbours.length > 0) reserved += 1;
    const askShown = neighbours.find((n) => n.openAsk !== undefined)?.id;
    listed += neighbours.length;
    if (result.memoryId !== null) batch.push(result.memoryId);
    outcomes.push({
      stored: result.deposited,
      reason: result.reason,
      ...(result.memoryId === null ? {} : { id: result.memoryId }),
      ...(result.gate === null ? {} : { gate: result.gate }),
      ...removedOf(Object(raw[n]) as Record<string, unknown>, result.deposited, result.gate, result.redacted ?? []),
      ...(malformed === null ? {} : { malformed }),
      ...(malformed === "KIND_UNKNOWN" ? { kinds: [...MEMORY_KINDS] } : {}),
      // Review of #822: an entry with no words (often a close — `{updates, unresolved: false}`
      // alone) is refused; say what to send rather than leave the author to guess.
      ...(malformed === "CONTENT_MISSING" || malformed === "CONTENT_EMPTY" ? { detail: ENTRY_CONTENT_REQUIRED } : {}),
      ...broughtBackEcho(result, (id) => server["folderShut"](id), (id) => conditionOf(server["asksOf"](id))),
      ...server["recordFeelings"](result, reader.feelings, model, false),
      ...server["readerOwnNote"](reader),
      ...server["readerHeldNote"](result),
      ...(server["readerSelfAbout"](result) ?? server["recordAbout"](result, reader.about)),
      ...(traits.inputs.length > 0 && server["readerHost"]() ? server["readerKeeps"](result, "traits") : server["recordTraits"](result, traits.inputs, model)),
      ...reminderEcho(result, dated, server["today"]()),
      ...quietedEcho(result),
      ...noneEndedEcho(result, ended),
      ...titleEcho(result, TITLE_ASKED_NOTE),
      ...server["dateHintOf"](result, dated, draft["title"], draft["content"], facts.sent.status),
      ...server["sameDatedOf"](result, dated, batch, session),
      ...factsEcho(result, facts),
      ...tagsEcho(result, tags),
      ...peopleEcho(result, peopleOf[n]),
      ...cardEcho(result, server.counterpart.store.noCardsHere),
      ...server["settledOf"](result, draft["how"] !== undefined, scope !== undefined),
      ...threadOf(result),
      ...holdsEcho(server.counterpart.store, result),
      ...ownPlumbingEcho(result),
      ...(neighbours.length === 0 ? {} : { neighbours }),
      ...server["slotOf"](result),
      ...server["retoldOf"](result),
      ...server["stillDatedNear"](result, dated, facts.sent.status, batch, session),
      // Not listed twice: an ask shown as this entry's open ask is not also a may-close.
      ...server["mayCloseOf"](result, { title: draft["title"], text: draft["content"], status: facts.sent.status }, askShown === undefined ? batch : [...batch, askShown]),
      ...server["answersReminder"](result, facts.sent, neighbours),
      ...(checked !== null && "maybe" in checked && result.deposited
        ? { maySettle: { id: checked.maybe.id, ...(checked.maybe.title === null ? {} : { title: checked.maybe.title }) }, maySettleNote: writeUpMaybeNote(checked.maybe.id, scope !== undefined) }
        : {}),
      ...(settledBy !== null && result.deposited
        ? { settledBy: { id: settledBy.id, ...(settledBy.title === null ? {} : { title: settledBy.title }) }, settledByNote: writeUpSettledNote(settledBy.id) }
        : {}),
      // What this entry's cleaning dropped or read as something else (2026-11-13).
      ...notes.payload(factsDropped(facts)),
    });
  }
  return { outcomes, deposited, duplicates, entries, notes: notesOf };
}

/**
 * `session_end` with `writeUp` — the next-session write-up's door (C2). The
 * decisions are `write-up.ts#writeUpDoor`'s; this only binds it to this
 * server's store, scope, registry and bound session, and renders the answer.
 */
export async function writeUpField(server: McpServer, args: Record<string, unknown>, extra: Record<string, unknown>): Promise<ToolResult> {
  const session = server.session as string;
  // What the write-up's entries left out, for the durable `mcp.write` row (2026-11-13).
  const notes: WriteNotes[] = [];
  const written: Record<string, unknown>[] = [];
  const out = await writeUpDoor({
    counterpart: server.counterpart,
    registryDir: server["registryDir"],
    scope: server.scope,
    session,
    now: server["nowFn"](),
    args,
    deposit: async (raw, cover, scope, writeUp, check) => {
      const done = await server["depositEntries"](raw, session, cover, scope, writeUp, check);
      notes.push(...done.notes);
      written.push(...done.outcomes);
      return done;
    },
  });
  if (written.length > 0) server["noteWrite"]("session_end", server["result"]({}, false), notes, written);
  const body = out.body;
  // The ref is the ENDED session's id only when it is one this registry
  // knows: the argument is model-typed, and a word shaped like an id is
  // still a word (store §5 G10; review of #286).
  const ended = args["writeUp"];
  const known = isSessionId(ended) && readSession(server["registryDir"], ended) !== null;
  server["emit"]("mcp.write_up", known ? ended : undefined, {
    reason: out.reason,
    part: typeof body["part"] === "number" ? body["part"] : null,
    of: typeof body["of"] === "number" ? body["of"] : null,
    deposited: typeof body["deposited"] === "number" ? body["deposited"] : 0,
    marked: typeof body["marked"] === "boolean" ? body["marked"] : null,
    // Parts a fetch passed over, every word in them already written up
    // (2026-10-11): what makes a fast run of empty parts legible in the log.
    skipped: typeof body["skipped"] === "number" ? body["skipped"] : 0,
  });
  if (out.isError && body["stored"] === false && out.reason !== "nothing-landed") {
    server["emit"]("mcp.refused", undefined, { tool: "session_end", reason: out.reason });
  }
  // `drewOn` and `rated`, when sent, ride out beside the write-up's answer.
  return server["result"](Object.keys(extra).length === 0 ? body : { ...body, ...extra }, out.isError);
}

/**
 * THE `drewOn` FIELD on `session_end` and `chapter` (2026-10-11): the ids of
 * memories this session was shown that shaped what it did or said, each
 * credited at the engaged tier by `Counterpart#creditDrewOn`, which owns
 * every rule (the shown-this-session guard, the refusals by name, the cap).
 * Null when the field was not sent or sent empty. A value that is not a list
 * of strings credits nothing and says so.
 *
 * One durable `recall.credit` row per call that named anything, beside the
 * boundary's own: `source: "drewOn"`, `via` the tool, `how` aligned with
 * `ids`, `refused` as counts by reason (what `fired.ts` reads) and the
 * refused ids apart. The doctor's Credit line counts these rows.
 */
export function drewOnField(server: McpServer, raw: unknown, via: "session_end" | "chapter"): Record<string, unknown> | null {
  if (raw === undefined || raw === null) return null;
  if (!Array.isArray(raw) || !raw.every((id) => typeof id === "string")) {
    return { credited: [], reason: "drewOn-malformed", detail: "drewOn is a list of memory ids, as strings." };
  }
  if (raw.length === 0) return null;
  // A DESKTOP CALL THAT NAMED NO SESSION credits nothing (review of #385),
  // as it leaves no handoff: it was bound to the most recent live Desktop
  // session, which may be another chat's, and the guard would read THAT
  // chat's shown set and spend its boundary's cap.
  if (isUnnamed(server)) {
    return {
      credited: [],
      reason: "session-unnamed",
      detail: `Name your session to say what you drew on: session: <the id wake gave this chat>. This call named none${filedUnder(server)}.`,
    };
  }
  const session = server.session as string;
  let out: ReturnType<Counterpart["creditDrewOn"]>;
  try {
    // The calendar day, so a dated memory drawn on stops coming back as a
    // footnote this window (`Prospective#actedOn`, 2026-10-11).
    out = server.counterpart.creditDrewOn(session, raw as string[], { at: server["today"](), opened: handedTo(server, session) });
  } catch (err) {
    return { credited: [], reason: "threw", detail: String((err as Error).message ?? err) };
  }
  const byReason: Record<string, number> = {};
  for (const r of out.refused) byReason[r.reason] = (byReason[r.reason] ?? 0) + 1;
  if (out.capped.length > 0) byReason["capped"] = out.capped.length;
  server["telemetry"](() => {
    server.counterpart.noteAdapterEvent(RECALL_CREDIT_EVENT, {
      source: "drewOn",
      via,
      reason: out.credited.length > 0 ? "credited" : "nothing-to-credit",
      session,
      date: server["today"](),
      day: out.day,
      considered: out.named,
      credited: out.credited.length,
      refused: byReason,
      ids: out.credited.slice(0, 64),
      how: out.credited.slice(0, 64).map(() => "drewOn"),
      idsTotal: out.credited.length,
      refusedIds: out.refused.slice(0, 64).map((r) => redactSecrets(r.id)),
      capped: out.capped.slice(0, 64),
      // Pairs of named memories sent to be linked as one co-use (Group 4 item 1).
      linked: out.linked,
    });
  });
  return {
    credited: out.credited,
    ...(out.refused.length === 0 ? {} : { refused: out.refused }),
    ...(out.capped.length === 0
      ? {}
      : { capped: out.capped, cap: `At most ${String(DREW_ON_MAX_PER_BOUNDARY)} per boundary, the first named; these were not credited.` }),
    ...(out.actedOn.length === 0
      ? {}
      : { actedOn: out.actedOn, actedOnNote: "Dated memories you acted on: they will not come back as footnotes around this date again." }),
    // F6b (2026-10-20): replaced by this session, so counted all the same.
    ...(out.replacedHere === undefined ? {} : { replacedHere: out.replacedHere }),
  };
}

/** What this server's tools handed the session, by id (`seenBySession`): `rated` and `drewOn` read an id by the same set. */
function handedTo(server: McpServer, session: string): Set<string> {
  const seen = server["seenBySession"];
  return new Set<string>([...(seen.get(server["seenKey"]()) ?? []), ...(seen.get(session) ?? [])]);
}

/**
 * THE `rated` FIELD on `session_end` (2026-10-14; Mike's call, lightly held;
 * since 2026-10-19 an experiment counts the scores as use — `rateShown`): the
 * session scores the memories it was shown, 0–3. Every
 * rule is `Counterpart#rateShown`'s and `core/recall/rated.ts`'s; this binds
 * the session and supplies what only this server knows — what its tools
 * handed the session (`seenBySession`: by-address opens, question answers,
 * a `remember` result's neighbours), which the core files under `opened`
 * unless an ambient lane or an `asked` record has it first.
 *
 * `drewOn` is the same call's `drewOn` outcome: only the ids it CREDITED mark
 * a rating as drawn on (review of #492) — a refused id, a capped one or a
 * malformed field marks nothing. The core adds what was credited as drawn on
 * at this boundary by `chapter`.
 *
 * Null when the field was not sent or sent empty. A value that is not a list
 * rates nothing and says so; a refused rating never fails its siblings or the
 * call. What the scores do is the core's (`Counterpart#rateShown`).
 */
export function ratedField(server: McpServer, raw: unknown, drewOnOutcome: Record<string, unknown> | null): Record<string, unknown> | null {
  if (raw === undefined || raw === null) return null;
  if (!Array.isArray(raw)) {
    return { rated: 0, reason: "rated-malformed", detail: "rated is a list of {id, score} objects, score an integer 0 to 3." };
  }
  if (raw.length === 0) return null;
  // A DESKTOP CALL THAT NAMED NO SESSION rates nothing, as it credits nothing
  // through `drewOn`: the shown set it would read may be another chat's.
  if (isUnnamed(server)) {
    return { rated: 0, reason: "session-unnamed", detail: "Name your session to rate what you were shown: session: <the id wake gave this chat>." };
  }
  const session = server.session as string;
  try {
    const opened = handedTo(server, session);
    const credited = drewOnOutcome?.["credited"];
    const drewOn = Array.isArray(credited) ? credited.filter((x): x is string => typeof x === "string") : [];
    const out = server.counterpart.rateShown(session, raw, { opened, drewOn, at: server["today"]() });
    return {
      rated: out.rated.length,
      ...(out.refused.length === 0
        ? {}
        : { refused: out.refused.map((r) => (r.id.length === 0 ? { index: r.index, reason: r.reason } : { id: r.id, reason: r.reason })) }),
      ...(out.replaced.length === 0 ? {} : { replaced: out.replaced, replacedNote: "Rated twice in this call: the last score counts." }),
      // Footnotes only: a loud line shows no id, so it is not asked for (review of #492).
      coverage: `${String(out.coverage.rated)} of ${String(out.coverage.shown)} footnotes shown since you last rated`,
      ...(out.drewOnUnrated.length === 0 ? {} : { drewOnUnrated: out.drewOnUnrated }),
      // A call whose every entry was refused writes no row, so its silence is not a lost write.
      ...(out.recorded || out.rated.length === 0 ? {} : { recorded: false }),
    };
  } catch (err) {
    return { rated: 0, reason: "threw", detail: String((err as Error).message ?? err) };
  }
}

/**
 * The optional `handoff` field, written or refused, as the shape the tool
 * result carries back. Null when the caller passed none — which is the
 * ordinary case, and says nothing about this directory either way.
 *
 * **Three answers, and only the first is silence.**
 *
 *   - **Absent** — the ordinary case. Nothing is written and nothing is said:
 *     leaving the field out means "leave what stands", which is right.
 *   - **Present and blank** — `handoff: ""` or `"   "`. This is a CLEAR. It is
 *     the shape a model reaches for when it means "the work here is finished",
 *     and until 2026-09-20 it was total silence while the stale pointer stood
 *     (adversarial review MAJOR-2b). It retires the directory's pointer and
 *     leaves a durable row.
 *   - **Present and not a string** — a named, durable refusal, because a
 *     caller that sent the wrong type wants to know rather than to be ignored.
 *
 * The NO-SCOPE REFUSAL IS NOW DURABLE, which is what MAJOR-2a was: the
 * short-circuit that used to live here emitted a ring-only event and wrote no
 * row, so guarantee 3 was false on the only live door. The rule is asked in
 * two places on purpose and they are not duplicates — `handoff/` refuses an
 * empty scope and a scope that IS the store's directory, as a belt no caller
 * can get past; this file asks `sameScope`, which canonicalises (`/var` →
 * `/private/var` on this host), because it is the side that has the
 * canonicaliser and knows what `scopeSource` said. Either way the durable row
 * is written by `handoff/`, which owns guarantee 3.
 */
export function writeHandoffField(server: McpServer, raw: unknown): Record<string, unknown> | null {
  if (raw === undefined || raw === null) return null;
  let out: ReturnType<Counterpart["writeHandoff"]>;
  try {
    if (typeof raw !== "string") {
      out = server.counterpart.refuseHandoff("not-text", { session: server.session });
    } else if (
      server.scopeSource === "store" ||
      sameScope(server.scope, server.counterpart.store.dir)
    ) {
      out = server.counterpart.refuseHandoff("no-scope", { session: server.session });
    } else if (raw.trim().length === 0) {
      out = server.counterpart.clearHandoff({ scope: server.scope, session: server.session });
    } else {
      // The model rides from host state, as a chapter's does, so the wake
      // can say which session — and which model — left it (2026-09-30).
      out = server.counterpart.writeHandoff(raw, {
        scope: server.scope,
        session: server.session,
        model: server["sessionModel"]() ?? null,
        // The release this server is running (2026-10-01): the wake says
        // "written on 0.3.9, 0.3.10 now" once a newer one is (`staleWords`).
        build: server["identity"]?.build.version ?? installedVersion(),
      });
    }
  } catch (err) {
    return { written: false, reason: "threw", detail: String((err as Error).message ?? err) };
  }
  server["emit"]("mcp.handoff", out.id ?? undefined, {
    written: out.written,
    reason: out.reason,
    bytes: out.bytes,
  });
  return {
    written: out.written,
    reason: out.reason,
    ...(out.id === null ? {} : { id: out.id }),
    bytes: out.bytes,
    ...(out.version === null ? {} : { version: out.version }),
    ...(out.gate === null ? {} : { gate: out.gate }),
    ...(out.redacted === null ? {} : { redacted: true }),
    ...(out.showsForDays === null ? {} : { showsForDays: out.showsForDays }),
    // The other sessions' live handoffs here, so a finished one can be
    // retired in the same call (`retireHandoff`).
    ...(out.others === undefined || out.others.length === 0 ? {} : { others: out.others }),
  };
}

/**
 * A `handoff` or `retireHandoff` field on a Desktop call bound by the
 * most-recent fallback: refused by name, durably (`handoff/` owns the row),
 * with the words that fix it. Null when the field was not sent.
 */
export function unnamedHandoffField(server: McpServer, raw: unknown): Record<string, unknown> | null {
  if (raw === undefined || raw === null) return null;
  const words = chatWordsFor(server.host);
  const detail = `Name your session to leave or retire a handoff: session: <the id wake gave this chat>${words.codeTabClause}. This call named none${filedUnder(server)}.`;
  try {
    const out = server.counterpart.refuseHandoff("session-unnamed", { session: server.session });
    server["emit"]("mcp.handoff", undefined, { written: false, reason: out.reason, bytes: 0 });
    return { written: false, reason: out.reason, bytes: 0, detail };
  } catch (err) {
    return { written: false, reason: "threw", detail: String((err as Error).message ?? err) };
  }
}

/**
 * The optional `retireHandoff` field — ids of handoffs in THIS directory to
 * retire, whoever wrote them (2026-09-30) — as the outcomes the tool result
 * carries back, one per id. Null when the field is absent or an empty list.
 * A lone string is read as a list of one; anything else is one `not-text`
 * refusal. The directory rule is `writeHandoffField`'s, asked the same way.
 *
 * `justWritten` is the id of the handoff this same call wrote, if it wrote
 * one: that id is not retired but answered `kept`. Nothing is touched, so
 * nothing is refused or recorded; the write already replaced the old note.
 */
export function retireHandoffField(server: McpServer, raw: unknown, justWritten: string | null = null): Record<string, unknown>[] | null {
  if (raw === undefined || raw === null) return null;
  const ids = typeof raw === "string" ? [raw] : raw;
  if (Array.isArray(ids) && ids.length === 0) return null;
  const outcome = (id: string | null, out: ReturnType<Counterpart["retireHandoff"]>): Record<string, unknown> => {
    server["emit"]("mcp.handoff.retire", out.id ?? undefined, { written: out.written, reason: out.reason });
    return { ...(id === null ? {} : { id }), written: out.written, reason: out.reason, bytes: out.bytes };
  };
  try {
    if (!Array.isArray(ids) || ids.some((id) => typeof id !== "string")) {
      return [outcome(null, server.counterpart.refuseHandoff("not-text", { session: server.session }))];
    }
    if (server.scopeSource === "store" || sameScope(server.scope, server.counterpart.store.dir)) {
      return [outcome(null, server.counterpart.refuseHandoff("no-scope", { session: server.session }))];
    }
    return [...new Set(ids as string[])].map((id) =>
      justWritten !== null && id.trim() === justWritten
        ? { id, written: false, reason: "kept", bytes: 0, detail: "This call's handoff replaced it already; nothing retired." }
        : outcome(id, server.counterpart.retireHandoff(id, { scope: server.scope, session: server.session })),
    );
  } catch (err) {
    return [{ written: false, reason: "threw", detail: String((err as Error).message ?? err) }];
  }
}

/**
 * `chapter` — the journal's door (self/CONTRACT §3: *which door reaches this?*).
 *
 * It composes, like everything else here: `Counterpart.appendEpisode` runs the
 * gate, `self/` decides whether this append opens a chapter or continues the
 * one already open, and the number that comes back is the number the store
 * WROTE. The ask reads the same counter, so the two sides cannot drift the way
 * they did for a fortnight — the model wrote eleven chapters as notes while
 * the hook's count said seven.
 */
export async function chapterTool(server: McpServer, args: Record<string, unknown>): Promise<ToolResult> {
  if (server.observer) return server["standDown"]("chapter");
  const bound = server["requireBoundSession"](args["session"], "chapter");
  if (bound !== null) return bound;
  // `drewOn` (2026-10-11): credited whatever the chapter does, and its
  // outcome rides out on every answer below, as on `session_end`.
  const drewOn = server["drewOnField"](args["drewOn"], "chapter");
  const withDrewOn = drewOn === null ? {} : { drewOn };

  const text = args["text"];
  if (typeof text !== "string" || text.trim().length === 0) {
    return server["refuse"]("chapter", "text-required", {
      detail: "A chapter has to say something. Nothing worth writing is a real answer — say nothing at all instead.",
      ...withDrewOn,
    });
  }
  const session = server.session as string;
  const title = args["title"];
  // THE CHAPTER'S SUMMARY (2026-10-15): the memory that stands for it, in the
  // session's own words. Optional — the boundary writes an automatic one.
  const summary = args["summary"];
  // WHAT THE SESSION WAS ABOUT (2026-10-01, lane 8), carried to the
  // chapter's memory copy: a malformed one refuses the call before anything
  // is written, as on `remember`.
  const about = readAbout(args["about"]);
  if ("refused" in about) return server["refuse"]("chapter", "about-malformed", { detail: about.refused, ...withDrewOn });
  // The model the hooks last saw answer in this session. A Stop records it
  // before its ask goes out, so the chapter that answers the ask has it.
  const model = readSession(server["registryDir"], session)?.model;
  // A READER HOST'S CHAPTER IS NEVER ABOUT ME OR US (CX2; `us` since option B,
  // 2026-11-10): both are the counterpart's, and a chapter's copy carries no
  // reader label to keep the reader's own sense of them (INTERFACE-GAPS §5).
  const readerDrops = server["readerHost"]() && (about.mark === "me" || about.mark === "us");
  const chapterAbout = readerDrops ? null : about.mark;
  let written: ChapterResult;
  try {
    written = server.counterpart.appendEpisode(session, text, {
      // The project the chapter was written in: what it writes up (`coverage/`).
      scope: server.scope,
      ...(typeof title === "string" && title.length > 0 ? { title } : {}),
      ...(model === undefined ? {} : { model }),
      ...(chapterAbout === null ? {} : { about: chapterAbout }),
      // Which reader host wrote it (option B): the page writer never reads it as the counterpart's day.
      ...(server["readerHost"]() ? { host: server["host"] } : {}),
      ...(typeof summary === "string" && summary.trim().length > 0 ? { summary } : {}),
      // No Stop ask opens a chapter in a remote chat, so a later day does (2026-12-23): its words are that day's.
      ...(server.host === CLAUDE_AI_HOST ? { newDayOpens: true } : {}),
      // As it says, counted as a use or not.
      ...(Array.isArray(args["drewOn"]) ? { drewOn: args["drewOn"].filter((id): id is string => typeof id === "string").map((id) => id.trim()) } : {}),
    });
  } catch (err) {
    // A journal that throws must not look like a journal that refused.
    return server["refuse"]("chapter", "threw", { detail: String((err as Error).message ?? err), ...withDrewOn });
  }
  server["emit"]("mcp.chapter", written.episodeId ?? undefined, {
    session,
    stored: written.appended,
    reason: written.reason,
    chapter: written.chapter,
    created: written.created,
  });
  return server["result"](
    {
      stored: written.appended,
      reason: written.reason,
      session,
      episodeId: written.episodeId,
      // From the STORE, never from the ask count.
      chapter: written.chapter,
      created: written.created,
      ...(written.gate === null ? {} : { gate: written.gate }),
      ...(chapterAbout === null || !written.appended ? {} : { about: chapterAbout }),
      ...(readerDrops && written.appended ? { aboutDropped: { mark: about.mark, reason: "reader-host", note: `Not marked about ${String(about.mark)}: in this memory that is the counterpart's, and this chapter was written from another host.` } } : {}),
      ...(written.summary === null ? {} : { summary: summaryAnswer(written.summary) }),
      ...(server.host === CLAUDE_AI_HOST && written.appended ? { next: NEXT_CHAPTER_NOTE } : {}),
      ...withDrewOn,
    },
    !written.appended,
  );
}

/**
 * What the chapter call says about its summary (2026-10-15): the outcome, the
 * memory's id when one stands, and — when none was given and none stands — that
 * the chapter's opening lines will stand in, so a session can still give one.
 */
function summaryAnswer(s: NonNullable<ChapterResult["summary"]>): Record<string, unknown> {
  const out: Record<string, unknown> = { outcome: s.outcome, chapter: s.chapter };
  if (s.id !== null) out["memoryId"] = s.id;
  if (s.reason !== undefined) out["reason"] = s.reason;
  if (s.outcome === "absent" && s.id === null) {
    out["note"] = "No summary yet: the chapter's opening lines will stand in. Pass `summary` on your next chapter call to write one in your own words.";
  } else if (s.outcome === "kept") {
    out["note"] = "This chapter already has the summary you wrote; a summary is written once.";
  } else if (s.outcome === "refused") {
    out["note"] = "The summary was turned away; the chapter's opening lines will stand in.";
  }
  return out;
}

/**
 * THE WRITE-UP CHECK'S FENCE (W2): a memory in a folder the folder setting has
 * off, paused or observer is never named in this result (`memoryClosedTo`, as
 * `mayCloseOf` asks it), `here` being the folder the entries are filed under.
 * No setting file: none closed.
 */
function writeUpFence(server: McpServer, here: string | null): ((row: MemoryRow) => boolean) | undefined {
  const on = server["folderOn"]();
  if (on === undefined) return undefined;
  const store = server.counterpart.store;
  const at = (here ?? "").trim();
  return (row) => memoryClosedTo(store, row, on, at === "" ? undefined : at);
}
