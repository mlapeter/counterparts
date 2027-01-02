/**
 * WHAT STILL SAYS IT AFTER A DELETE (2026-12-23). A night's merge or summary keeps the memories it was made from, on
 * purpose (`dream/index.ts`: a merge's originals stay live), so deleting it leaves them, and deleting one of them
 * leaves it. Nothing here takes any of those along: the words differ, and each may say more. A delete's answer, in
 * chat and at the console, says they're there, so the person can decide about them in the same conversation.
 *
 * ONE LIST: titles and ids, three titles of a kind at most, then ids, ten at most. A few words go beside an id only
 * where a yes or a no needs them: an earlier version, one that was corrected and is no longer shown, and one that
 * holds what came from other memories too. One in a folder that is switched off, or told in confidence or that a
 * later request may cover (`confided.ts`), has its id and no title, and the answer doesn't say why: always the same
 * words, whichever it was. A yes to the others doesn't cover it: nobody can agree to what they weren't told.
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
import { otherWordsOf, writtenFrom } from "./store/joined-copies.js";
import type { OtherWords } from "./store/joined-copies.js";

/** Named at most, of each kind; the rest are given by id. */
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
  /** Three or more others share a phrase of it, which alone doesn't get them listed: said in one sentence (`SHARED_WORDS`). */
  readonly shared: boolean;
}

/** That sentence. No phrase, and nothing to look up: it would say what the rest of the answer may hold back. */
export const SHARED_WORDS = "Several other memories use some of the same words.";

/** Where the words stand, for one that says it only there. */
const BESIDE = { feels: "in the words beside a feeling", settles: "in what would settle it" } as const;

export interface StillSaidOptions {
  /** Which folders are switched on; absent, none is closed. */
  readonly on?: FolderOn;
  /** The one deleted wasn't named either: nothing beside it is. */
  readonly quiet?: boolean;
  /** The folder the asker is in: its own is never closed to it. */
  readonly here?: string;
}

const NOTHING: StillSaid = { said: null, named: [], more: [], unnamed: [], shared: false };

/** What still says what `id` says, once it and its exact copies (`taken`) are gone. Asked while its words can be read. */
export function stillSaid(store: Store, id: string, taken: readonly string[], opts: StillSaidOptions = {}): StillSaid {
  let sharing: readonly string[] = [];
  const others = otherWordsOf(store, id, taken, (ids) => void (sharing = ids));
  if (others.length === 0 && sharing.length === 0) return NOTHING;
  const closed = (row: MemoryRow): boolean => opts.on !== undefined && memoryClosedTo(store, row, opts.on, opts.here);
  let hidden: (row: MemoryRow) => boolean;
  try {
    // The deleted one twice: once as what these are asked about, once to be asked about itself.
    hidden = notToName(store, [id, ...(sharing.length === 0 ? [] : [id, ...sharing]), ...others.map((o) => o.id)]);
  } catch {
    hidden = () => true;
  }
  // Only when it and every one of them could be named: one told in confidence isn't hinted at either.
  const shared = opts.quiet !== true && sharing.length > 0 && [id, ...sharing].every((x) => {
    const row = store.row(x);
    return row !== undefined && !closed(row) && !hidden(row);
  });
  if (others.length === 0) return { ...NOTHING, shared };
  const named: { id: string; title: string; how: OtherWords["how"] }[] = [];
  const more: string[] = [];
  const unnamed: string[] = [];
  const items: string[] = [];
  const kind = (o: OtherWords): string => {
    if (o.how === "corrected" || o.how === "replaced") return o.how === "corrected" ? "corrected, and no longer shown" : "an earlier version, no longer shown";
    if (o.how === "earlier") return "an earlier version";
    if (o.how === "feels" || o.how === "settles") return BESIDE[o.how];
    return o.how === "made-from" && writtenFrom(store, [o.id]).length > 1 ? "deleting it also removes what came from other memories" : "";
  };
  const kinds = new Map<string, OtherWords[]>();
  for (const o of others) kinds.set(kind(o), [...(kinds.get(kind(o)) ?? []), o]);
  // Those with nothing to add first; the rest of the list reads on from them.
  for (const [note, all] of [...kinds].sort((x, y) => Number(x[0] !== "") - Number(y[0] !== ""))) {
    const open = all.flatMap((o) => {
      const row = store.row(o.id);
      if (opts.quiet === true || row === undefined || closed(row) || hidden(row)) return [];
      return [{ id: o.id, title: heldTitle(store.asShown().row(o.id) ?? row), how: o.how }];
    });
    const few = open.slice(0, NAMED_AT_MOST);
    const past = open.slice(NAMED_AT_MOST).map((o) => o.id);
    const shut = all.filter((o) => !open.some((x) => x.id === o.id)).map((o) => o.id);
    named.push(...few);
    more.push(...past);
    unnamed.push(...shut);
    const beside = note === "" ? "" : `, ${note}`;
    items.push(...few.map((f) => `"${f.title}" (${f.id}${beside})`));
    if (past.length > 0) items.push(`${String(past.length)} more (${someIds(past)}${beside})`);
    if (shut.length > 0) items.push(`${String(shut.length)} not named here (${someIds(shut)}${beside})`);
  }
  const one = others.length === 1;
  // No door changes only those words: a later feeling goes beside the first, and an update keeps the earlier version.
  const partly = [...new Set(others.flatMap((o) => (o.how === "feels" || o.how === "settles" ? [BESIDE[o.how]] : [])))];
  const whole = partly.length === 0 ? "" : ` Where it is only ${partly.join(" or ")}, deleting removes that whole memory, not just those words.`;
  return { said: `What it said may also be in ${one ? "another memory" : "other memories"}, and isn't gone from here or from the backups until ${one ? "that one is" : "those are"} deleted too: ${items.join("; ")}.${whole}`, named, more, unnamed, shared };
}

function someIds(l: readonly string[]): string {
  return `${l.slice(0, IDS_AT_MOST).join(", ")}${l.length > IDS_AT_MOST ? ` and ${String(l.length - IDS_AT_MOST)} others` : ""}`;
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
    return has.size > 0 && looked.some((ws) => [...has].filter((w) => ws.has(w)).length >= (half ? Math.max(1, ws.size * 0.5) : 1));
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
    // One told later, in few words ("don't mention the surgery"): most of what it names is here.
    return confidences.all.some((h) => {
      if (h.at <= since) return false;
      const says = [...h.words].filter((w) => !names.has(w));
      if (says.length <= 1 && people.some((p) => h.subjects.has(p))) return true;
      const here = says.filter((w) => words.has(w)).length;
      return says.length <= 2 ? here > 0 : here * 2 > says.length;
    });
  };
}
