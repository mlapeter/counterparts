/**
 * WHAT STILL SAYS IT AFTER A DELETE (2026-12-23). A night's merge or summary keeps the memories it was made from, on
 * purpose (`dream/index.ts`: a merge's originals stay live), so deleting it leaves them, and deleting one of them
 * leaves it. Nothing here takes any of those along: the words differ, and each may say more. A delete's answer, in
 * chat and at the console, says they're there, so the person can decide about them in the same conversation.
 *
 * NAMED, OR NOT. A title is given with its id, three at most; the rest by id, ten at most. One in a folder that is
 * switched off, or told in confidence or that a later request may cover (`confided.ts`), has its id and no title, and
 * the answer doesn't say why: always the same words, whichever it was.
 *
 * Reads only. Never throws: a store that won't answer names nothing.
 */
import { Confidences, soundsConfided, tellingWords } from "./confided.js";
import type { FolderOn } from "./dream/slices.js";
import { memoryClosedTo } from "./dream/slices.js";
import { CardChecks, Requests, aboutWhom, confidenceRow, ownerWords, wordsOf } from "./person-card.js";
import { heldTitle } from "./removal-hold.js";
import type { MemoryRow, Store } from "./store/index.js";
import { stemTerm } from "./store/stem.js";
import { otherWordsOf, standsOver, writtenFrom } from "./store/joined-copies.js";
import type { OtherWords } from "./store/joined-copies.js";

/** Named at most, of each kind; the rest are counted. */
export const NAMED_AT_MOST = 3;
/** Given by id only, at most, of each kind. */
export const IDS_AT_MOST = 10;

/** Reminder dates the exact copies carry and the memory itself doesn't: they go too, so the answer says so. */
export function remindersGoing(store: Store, id: string, copies: readonly string[]): string[] {
  const own = store.row(id)?.event_date ?? null;
  return [...new Set(copies.map((c) => store.row(c)?.event_date ?? null))].filter((d): d is string => d !== null && d !== own).sort();
}

export interface StillSaid {
  /** The sentences, or null when nothing else says it. */
  readonly said: string | null;
  readonly named: readonly { readonly id: string; readonly title: string; readonly how: OtherWords["how"] }[];
  /** Still here too, past the few named: their ids. */
  readonly more: readonly string[];
  /** Still here, and not to be named, opened or described: their ids. */
  readonly unnamed: readonly string[];
}

export interface StillSaidOptions {
  /** Which folders are switched on; absent, none is closed. */
  readonly on?: FolderOn;
  /** The folder the asker is in: its own is never closed to it. */
  readonly here?: string;
}

const NOTHING: StillSaid = { said: null, named: [], more: [], unnamed: [] };

/** What still says what `id` says, once it and its exact copies (`taken`) are gone. Asked while its words can be read. */
export function stillSaid(store: Store, id: string, taken: readonly string[], opts: StillSaidOptions = {}): StillSaid {
  const others = otherWordsOf(store, id, taken);
  if (others.length === 0) return NOTHING;
  let hidden: (row: MemoryRow) => boolean;
  try {
    hidden = notToName(store, [id, ...others.map((o) => o.id)]);
  } catch {
    hidden = () => true;
  }
  const named: { id: string; title: string; how: OtherWords["how"] }[] = [];
  const more: string[] = [];
  const unnamed: string[] = [];
  const parts: string[] = [];
  for (const how of ["earlier", "source", "made-from", "same", "joined"] as const) {
    const all = others.filter((o) => o.how === how);
    if (all.length === 0) continue;
    const open = all.flatMap((o) => {
      const row = store.row(o.id);
      if (row === undefined || (opts.on !== undefined && memoryClosedTo(store, row, opts.on, opts.here)) || hidden(row)) return [];
      return [{ id: o.id, title: heldTitle(row), how }];
    });
    const few = open.slice(0, NAMED_AT_MOST);
    const past = open.slice(NAMED_AT_MOST).map((o) => o.id);
    const shut = all.filter((o) => !open.some((x) => x.id === o.id)).map((o) => o.id);
    named.push(...few);
    more.push(...past);
    unnamed.push(...shut);
    parts.push(`${lead(how, all.length, writtenFrom(store, [id, ...taken]).length)}: ${list(few, past, shut)}.`);
    // The rule of today (`owner-op-seam.ts`, S6): said, since nothing else would say it.
    if (how === "earlier") {
      const back = new Set([id, ...taken].flatMap((x) => standsOver(store, x)));
      if (all.every((o) => back.has(o.id))) parts.push(`Once this one is erased, ${all.length === 1 ? "it counts" : "they count"} as current again.`);
    }
    // Deleting that one takes more than what this one said.
    if (how === "made-from" && all.some((o) => writtenFrom(store, [o.id]).length > 1)) parts.push(`${all.length === 1 ? "It also holds" : "They also hold"} what came from other memories, and that would go too.`);
  }
  const one = others.length === 1;
  parts.push(one ? "It may say the same thing or more." : "They may say the same thing or more.");
  return { said: parts.join(" "), named, more, unnamed };
}

function lead(how: OtherWords["how"], n: number, of: number): string {
  const one = n === 1;
  switch (how) {
    case "earlier":
      return one ? "An earlier memory that this one updated or corrected is still here" : `${String(n)} earlier memories that this one updated or corrected are still here`;
    case "source":
      if (of === 1) return "This memory was written from an earlier one, and that one is still here";
      return `This memory was put together from ${String(of)} earlier ones, and ${n >= of ? "those are" : one ? "one of those is" : `${String(n)} of those are`} still here`;
    case "made-from":
      return one ? "A memory put together from this one is still here" : `${String(n)} memories put together from this one are still here`;
    case "same":
      return one ? "The same words were saved another time, and that memory is still here" : `The same words were saved ${String(n)} other times, and those memories are still here`;
    case "joined":
      return one ? "A memory once joined to this one is still here" : `${String(n)} memories once joined to this one are still here`;
  }
}

function list(few: readonly { id: string; title: string }[], past: readonly string[], shut: readonly string[]): string {
  const ids = (l: readonly string[]): string => `(${l.slice(0, IDS_AT_MOST).join(", ")}${l.length > IDS_AT_MOST ? ` and ${String(l.length - IDS_AT_MOST)} others` : ""})`;
  const items = few.map((f) => `"${f.title}" (${f.id})`);
  if (past.length > 0) items.push(`${String(past.length)} more ${ids(past)}`);
  if (shut.length > 0) items.push(`${String(shut.length)} not named here ${ids(shut)}`);
  return items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)!}`;
}

/** Was this told in confidence, or may something the person said mean it? Errs toward yes. `ids[0]` is the deleted one: when it says so itself, all of them are. */
function notToName(store: Store, ids: readonly string[]): (row: MemoryRow) => boolean {
  const checks = new CardChecks(store);
  // Its own words only: a merge counts as confided (`CardChecks#confided`) when any original was, and each is asked below.
  const root = store.row(ids[0]!);
  if (root === undefined || soundsConfided(wordsOf(root))) return () => true;
  const names = ownerWords(store);
  const about = new Map(ids.map((x) => [x, tellingWords(wordsOf(store.row(x) ?? { title: null, body: "" }), names)]));
  const confidences = new Confidences();
  const requests = new Requests(store, names);
  // READING A TEXT FOR A CONFIDENCE IS WHAT COSTS (about 50 µs, so near a second at 15,000): one told before all of
  // these matters only when it says half of what one of them says; a long one told later, when it shares a word.
  const oldest = Math.min(...ids.slice(1).map((x) => store.row(x)?.created_at ?? 0));
  const looked = ids.slice(1).map((x) => about.get(x) ?? new Set<string>());
  const opens = new Set(looked.flatMap((ws) => [...ws].map((w) => w.slice(0, 2))));
  const shares = (text: string, half: boolean): boolean => {
    // Only a word that opens like one of theirs is worth its stem.
    const has = new Set<string>();
    for (const w of text.toLowerCase().split(/[^\p{L}\p{N}]+/u)) if (opens.has(w.slice(0, 2))) has.add(stemTerm(w));
    return has.size > 0 && looked.some((ws) => [...ws].filter((w) => has.has(w)).length >= (half ? Math.max(1, ws.size * 0.5) : 1));
  };
  for (const m of store.memoryTextsForCards()) {
    if (!confidenceRow(m)) continue;
    const later = (m.created_at ?? m.at) >= oldest;
    // Up to 600 characters it may be a request that says only "that" (`confided.ts#holdAsk`), sharing no word.
    if (!(later && m.body.length <= 600) && !shares(wordsOf(m), !later)) continue;
    const own = soundsConfided(wordsOf(m));
    const at = m.created_at ?? m.at;
    requests.add(m, at, own);
    if (own) confidences.add({ id: m.id, text: wordsOf(m), at, subjects: aboutWhom(store, m.id) });
  }
  return (row) => {
    if (checks.confided(row.id)) return true;
    const words = about.get(row.id) ?? new Set<string>();
    // Whoever it is about; nobody known, a confidence has to share more of its words.
    const people = store.subjectsOf(row.id);
    const since = row.created_at ?? 0;
    if ((people.length === 0 ? [""] : people).some((p) => confidences.givesAway(words, p) || requests.covering([row], p, -1).length > 0)) return true;
    // One told later, in few words ("don't mention the surgery"): most of what it names is here. A card asks for less
    // (`Confidences#mayCover`) and has a night to look again; here every title would go for a word in common.
    return confidences.all.some((h) => {
      if (h.at <= since) return false;
      const says = [...h.words].filter((w) => !names.has(w));
      if (says.length <= 1 && people.some((p) => h.subjects.has(p))) return true;
      const here = says.filter((w) => words.has(w)).length;
      return says.length <= 2 ? here > 0 : here * 2 > says.length;
    });
  };
}
