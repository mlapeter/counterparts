/**
 * WHAT THE PERSON HEARS WHEN TWO OF THEIR COMPUTERS ANSWERED DIFFERENTLY
 * (builder C, 2027-01-01; the rule is `handlers/stands.ts`). Said once, on the
 * computer whose answer gave way, with the way to have it back; and, when the
 * answer that stood is taken back, which one stands now, so that "undone"
 * doesn't read as if the question were open. An undo that couldn't be matched
 * changed nothing, and says so. Ids only: no word of a memory.
 *
 * Asked at the moment it is told: what was settled again since, or is deleted
 * by now, isn't news any more.
 */
import { coreStands, outStands, questionsOn, saidHere, settleStands } from "./handlers/stands.js";
import { saidOf } from "./named.js";
import type { ContradictionRow, Store } from "../store/index.js";
import type { Answer } from "./named.js";
import type { SyncTables } from "./tables.js";
import type { Ref } from "./types.js";

/** In `sync_clashes.what`. */
export const TWO_SETTLES = "two-settles";
export const TWO_REPLACEMENTS = "two-replacements";
/** One that had been beaten stands again. */
export const STANDS_AGAIN = "undo.stands-again";
/** An undo that doesn't say which, or names one that isn't here: nothing was changed. */
export const UNDO_UNNAMED = "undo-unnamed";
export const UNDO_UNKNOWN = "undo-unknown";
const ALL: ReadonlySet<string> = new Set([TWO_SETTLES, TWO_REPLACEMENTS, STANDS_AGAIN, UNDO_UNNAMED, UNDO_UNKNOWN]);
export const isStandNews = (what: string): boolean => ALL.has(what);

const said = (pair: ContradictionRow, a: Answer): string =>
  a.how === "open" || a.holds === null || a.over === null
    ? `${pair.a} and ${pair.b} both stay, as an open question`
    : a.how === "corrected" ? `${a.holds} corrects ${a.over}` : `${a.holds} is how it is now, and ${a.over} how it was`;
const where = (t: SyncTables, a: Answer): string => (saidHere(t, a) ? "given on this computer" : "given on another computer");

/** What stands between the two of a pair, and the one given here that gave way to it. */
function between(t: SyncTables, pair: ContradictionRow): { readonly stands: Answer | null; readonly mine: Answer | null } {
  const all = saidOf(t, pair.a, pair.b);
  const stands = all.find((s) => s.stands) ?? null;
  const mine = all.filter((s) => s.counts && !s.stands && saidHere(t, s)).at(-1) ?? null;
  return { stands, mine };
}

/** The line for one thing noted, or null when it isn't news any more. */
export function standLine(store: Store, t: SyncTables, r: { readonly what: string; readonly stands: string | null; readonly other: string | null }): string | null {
  const gone = (...ids: readonly (Ref | null)[]): boolean => ids.some((x) => x === null || store.isErased(x) || store.holdState(x) !== null);
  if (r.what === TWO_REPLACEMENTS) {
    if (r.stands === null || r.other === null || gone(r.stands, r.other)) return null;
    const pair = store.contradictionBetween(r.stands, r.other);
    if (pair?.state !== "unsettled") return null;
    return `One memory was replaced twice: by ${r.other} on this computer, and by ${r.stands} on another, later, so ${r.stands} took its place. Both are kept, and which is right is open. Ask; if it's the one from here, they can run: counterparts settle --pair ${pair.id} --holds ${r.other} --how corrected`;
  }
  const id = r.stands === null ? null : t.here(r.stands);
  if (r.what === UNDO_UNNAMED || r.what === UNDO_UNKNOWN) {
    const why = r.what === UNDO_UNNAMED ? "didn't say which answer it takes back" : "takes back an answer that never came to this computer";
    return `An undo from another computer ${why}, so nothing was changed here (${r.stands ?? "not named"}). If something should be undone, it has to be asked for again.`;
  }
  const pair = id === null ? undefined : store.contradiction(id);
  if (pair === undefined || gone(pair.a, pair.b)) return null;
  const { stands, mine } = between(t, pair);
  if (stands === null) return null;
  if (r.what === STANDS_AGAIN) return `An answer about ${pair.a} and ${pair.b} was taken back, so the one before it stands again, ${where(t, stands)}: ${said(pair, stands)}.`;
  if (mine === null || saidHere(t, stands) || (mine.how === stands.how && mine.holds === stands.holds)) return null;
  const why = stands.actor === "owner" && mine.actor !== "owner" ? "it was the person's own" : "it was given later";
  return `Two computers answered differently about ${pair.a} and ${pair.b}. Here: ${said(pair, mine)}. On another: ${said(pair, stands)}. The other one stands, because ${why}. The one from here is kept; to have it back, the person runs: counterparts settle --undo ${store.contradictionBetween(pair.a, pair.b)?.id ?? pair.id}`;
}

/**
 * AN ANSWER WAS TAKEN BACK AT THIS KEYBOARD: one it had beaten stands again at
 * once, not at the next round. Answers what stands now, for the person who asked.
 */
export function afterUndo(store: Store, pair: Ref): string | null {
  if (store.observer || store.syncRead((t) => t.on()) !== true) return null;
  return store.syncStep((t) => {
    const p = store.contradiction(pair);
    if (p === undefined || [p.a, p.b].some((x) => store.isErased(x) || store.holdState(x) !== null)) return null;
    settleStands(store, t, p.a, p.b);
    for (const m of [p.a, p.b]) {
      outStands(store, t, m);
      questionsOn(store, t, m);
      coreStands(store, t, m);
    }
    const { stands } = between(t, p);
    return stands === null ? null : `The answer before it stands again, ${where(t, stands)}: ${said(p, stands)}.`;
  }, { applying: true });
}
