/**
 * WHAT STILL SAYS IT AFTER A DELETE (2026-12-23). A night's merge or summary keeps the memories it was made from, on
 * purpose (`dream/index.ts`: a merge's originals stay live), so deleting it leaves them, and deleting one of them
 * leaves it. Nothing here takes any of those along: the words differ, and each may say more. A delete's answer, in
 * chat and at the console, says they're there, so the person can decide about them in the same conversation.
 *
 * NAMED, OR ONLY COUNTED. A title is given with its id, a few at most. One in a folder that is switched off, or one
 * told in confidence or that a later request may cover (`confided.ts`), is only counted, with no title and no id.
 *
 * Reads only. Never throws: a store that won't answer counts everything and names nothing.
 */
import { Confidences, soundsConfided, tellingWords } from "./confided.js";
import type { FolderOn } from "./dream/slices.js";
import { memoryClosedTo } from "./dream/slices.js";
import { CardChecks, Requests, aboutWhom, confidenceRow, ownerWords, wordsOf } from "./person-card.js";
import { heldTitle } from "./removal-hold.js";
import type { MemoryRow, Store } from "./store/index.js";
import { otherWordsOf, writtenFrom } from "./store/joined-copies.js";
import type { OtherWords } from "./store/joined-copies.js";

/** Named at most, of each kind; the rest are counted. */
export const NAMED_AT_MOST = 3;

export interface StillSaid {
  /** The sentences, or null when nothing else says it. */
  readonly said: string | null;
  readonly named: readonly { readonly id: string; readonly title: string; readonly how: OtherWords["how"] }[];
  /** Still here too, and not named. */
  readonly unnamed: number;
}

export interface StillSaidOptions {
  /** Which folders are switched on; absent, none is closed. */
  readonly on?: FolderOn;
  /** The folder the asker is in: its own is never closed to it. */
  readonly here?: string;
}

const NOTHING: StillSaid = { said: null, named: [], unnamed: 0 };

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
  const parts: string[] = [];
  for (const how of ["source", "made-from", "same", "joined"] as const) {
    const all = others.filter((o) => o.how === how);
    if (all.length === 0) continue;
    const open = all.flatMap((o) => {
      const row = store.row(o.id);
      if (row === undefined || (opts.on !== undefined && memoryClosedTo(store, row, opts.on, opts.here)) || hidden(row)) return [];
      return [{ id: o.id, title: heldTitle(row), how }];
    });
    const few = open.slice(0, NAMED_AT_MOST);
    named.push(...few);
    parts.push(`${lead(how, all.length, writtenFrom(store, [id, ...taken]).length)}${list(few, open.length - few.length, all.length - open.length)}.`);
  }
  const one = others.length === 1;
  parts.push(one ? "It may say the same thing or more." : "They may say the same thing or more.");
  return { said: parts.join(" "), named, unnamed: others.length - named.length };
}

function lead(how: OtherWords["how"], n: number, of: number): string {
  const one = n === 1;
  switch (how) {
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

function list(few: readonly { id: string; title: string }[], more: number, hidden: number): string {
  const why = "in a folder that is switched off, or told in confidence";
  if (few.length === 0) return `, but not named here (${why})`;
  const items = few.map((f) => `"${f.title}" (${f.id})`);
  if (more > 0) items.push(`${String(more)} more`);
  if (hidden > 0) items.push(`${String(hidden)} not named here (${why})`);
  return items.length < 2 ? `: ${items.join("")}` : `: ${items.slice(0, -1).join(", ")} and ${items.at(-1)!}`;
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
  for (const m of store.memoryTextsForCards()) {
    if (!confidenceRow(m)) continue;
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
