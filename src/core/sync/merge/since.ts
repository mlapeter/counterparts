/**
 * WHAT WAS DONE HERE SINCE TWO MEMORIES WERE PUT TOGETHER, for the way back
 * (`stores.ts#unmerge`). NO CLOCK IS ASKED: a computer's may be wrong, and what
 * it wrote before and after says nothing of when it came. Right after a merge
 * the store's rows are read and written down (`Noted`): the id of every entry,
 * and a print of each thing a memory has on it. What the rows say later and the
 * note doesn't was done here since; what the note has, the merge brought or was
 * there.
 *
 * Ids and keyed prints, no words. An erased memory's prints are taken out with
 * it (`move-in-merge.ts#dropCopyOfErased`).
 */
import { createHmac } from "node:crypto";

import { needsOf } from "../kinds.js";
import { withoutMark } from "./rows.js";
import type { Store } from "../../store/index.js";
import type { ActionDraft, Instant, MemoryAsWritten, Ref, VersionAsWritten } from "../types.js";

export interface Noted {
  /** Every entry that is not a memory's own, by its id without whose it is. */
  readonly ids: readonly string[];
  /** A memory, card or chapter: a print of its words as they stand, of each wording it had, and of each thing put on it. */
  readonly rows: Readonly<Record<Ref, readonly string[]>>;
}

type Saved = { readonly memory: MemoryAsWritten; readonly earlier?: readonly VersionAsWritten[] };
const savedOf = (d: ActionDraft): Saved | null => (d.kind === "save" || d.kind === "card.save" ? (d.payload as Saved) : null);

/** A night or a reflection is one thing, however far its share got; and a handoff is, deleted and taken back or not. */
export const entryOf = (d: ActionDraft): string => withoutMark((d.id as string).replace(/^mrg_cmp_[A-Za-z0-9-]+_/, "")).replace(/_u\d+(?=_|$)/, "").replace(/^(reflection_[a-z]{3}_[A-Za-z0-9-]+)_[a-z]+$/, "$1");

type Print = (what: string, ...of: readonly unknown[]) => string;
const printer = (key: string): Print => (what, ...of) => `${what}${createHmac("sha256", key).update(JSON.stringify([what, ...of])).digest("hex").slice(0, 20)}`;

const wording = (print: Print, v: { readonly title: string | null; readonly body: string }): string => print("v", v.title, v.body);
const tagOf = (print: Print, tag: string): string => print("t", tag);
function wordsOf(print: Print, m: MemoryAsWritten): string {
  const { salience: _s, confidence: _c, project: _p, tags: _t, feelings: _f, traits: _n, subjects: _l, about: _a, aboutBy: _b, ...words } = m;
  return print("w", words);
}
const aboutOf = (print: Print, m: MemoryAsWritten): string => print("a", m.about);

/** Read right after a merge. `key` is the store's own secret, which its rows are read with. */
export function noteOf(drafts: readonly ActionDraft[], key: string): Noted {
  const print = printer(key);
  const ids: string[] = [];
  const rows: Record<Ref, string[]> = {};
  for (const d of drafts) {
    const s = savedOf(d);
    if (s === null) {
      ids.push(entryOf(d));
      continue;
    }
    const m = s.memory;
    const has = (rows[m.id] ??= [
      wordsOf(print, m), wording(print, m), aboutOf(print, m),
      ...m.tags.map((t) => tagOf(print, t.tag)), ...m.feelings.map((f) => print("f", f)), ...m.traits.map((t) => print("n", t)),
    ]);
    has.push(...(s.earlier ?? []).map((v) => wording(print, v)));
  }
  return { ids, rows };
}

/** Tags a night puts on by itself: no reason to keep a memory that came with the merge. */
const BY_A_NIGHT: ReadonlySet<string> = new Set(["card", "night", "stem"]);

/** Kinds that say something of memories they name and hold none of their own: without the memory there is nothing to say. */
const SAID_OF: ReadonlySet<string> = new Set(["supersede", "supersede.undo", "archive", "same", "flag", "settle", "settle.undo", "support", "remind.move", "remind.done", "remind.told", "mark.about", "mark.tags", "mark.feelings", "mark.traits", "mark.core", "revise", "card.revise"]);
/** Somebody's word, and not what a night or the store came to by itself, which is no reason to keep what a merge brought. */
function bySomebody(d: ActionDraft): boolean {
  if (!SAID_OF.has(d.kind) || d.kind === "support" || d.kind === "remind.told") return false;
  const p = d.payload as { readonly actor?: string; readonly via?: string; readonly source?: string };
  if (d.kind === "same") return p.via !== "night";
  if (d.kind === "flag") return !/^(?:dream|slot|pressure|interference|sync|fold)/.test(p.source ?? "");
  return p.actor === undefined || p.actor === "owner" || p.actor === "session";
}

/**
 * OF ALL `now` SAYS, what was done since `was` was noted, as the entries to
 * apply on `before`. A memory the merge brought goes whole, once anything was
 * said of it here: on the memory itself, or by an entry that names it (corrected
 * by another, settled over, marked). What a night made of one that doesn't go has nothing to
 * be about, and is left out with it. One that `before` has gets only what was done to it: the
 * merge's own part in it is left out.
 *
 * A DELETE STANDS, whoever made it and when: one that stands now, of a memory
 * `before` has, is carried always.
 */
export function doneSince(drafts: readonly ActionDraft[], was: Noted, before: Store, key: string, now: Instant): ActionDraft[] {
  const print = printer(key);
  const ids = new Set(was.ids);
  const whole = new Map<Ref, boolean>();
  const out: ActionDraft[] = [];
  const names = (d: ActionDraft): readonly Ref[] => d.needs ?? needsOf(d.kind, d.payload as never);
  const named = new Set(drafts.flatMap((d) => (bySomebody(d) && !ids.has(entryOf(d)) ? names(d) : [])));
  // Whether what the merge brought stays, for something was said of it here: decided before what hangs on it.
  for (const d of drafts) {
    const m = savedOf(d)?.memory;
    const said = m === undefined ? undefined : was.rows[m.id];
    if (m === undefined || said === undefined || whole.has(m.id) || before.row(m.id) !== undefined) continue;
    const had = new Set(said);
    whole.set(m.id, named.has(m.id) || !had.has(wordsOf(print, m)) || m.feelings.some((f) => !had.has(print("f", f))) || m.traits.some((t) => !had.has(print("n", t))) || (m.about !== null && m.aboutBy !== null && m.aboutBy !== "upgrade" && !had.has(aboutOf(print, m))) || m.tags.some((t) => !had.has(tagOf(print, t.tag)) && !BY_A_NIGHT.has(t.via)));
  }
  // What lies only between memories that were brought and stay: a settle, a replacement, an archive of one.
  const among = (d: ActionDraft): boolean => {
    const of = names(d);
    return of.length > 0 && of.every((id) => whole.get(id) === true && before.row(id) === undefined);
  };
  const ofOneLeft = (d: ActionDraft): boolean => SAID_OF.has(d.kind) && names(d).some((id) => whole.get(id) === false && before.row(id) === undefined);
  for (const d of drafts) {
    const s = savedOf(d);
    if (s === null) {
      if ((!ids.has(entryOf(d)) && !ofOneLeft(d)) || standsInBefore(d, before) || among(d)) out.push(d);
      continue;
    }
    const m = s.memory;
    const said = was.rows[m.id];
    if (said === undefined) {
      out.push(d);
      continue;
    }
    const had = new Set(said);
    // Brought by the merge; or a later part of one long history, which goes where the first went.
    const first = whole.get(m.id);
    if (first === true) out.push(d);
    if (first !== undefined) continue;
    const feelings = m.feelings.filter((f) => !had.has(print("f", f)));
    const traits = m.traits.filter((t) => !had.has(print("n", t)));
    const tags = m.tags.filter((t) => !had.has(tagOf(print, t.tag)));
    const about = m.about !== null && m.aboutBy !== null && !had.has(aboutOf(print, m));
    const words = !had.has(wordsOf(print, m));
    whole.set(m.id, words);
    const removed = before.tagsOf(m.id).map((t) => t.tag).filter((t) => had.has(tagOf(print, t)) && !m.tags.some((x) => x.tag === t));
    if (words) out.push({ ...d, payload: { ...d.payload, ...withoutBrought(s, had, print, before, { feelings, traits, tags, about }) } } as ActionDraft);
    const put = (kind: string, payload: unknown): void => void out.push({ id: `${d.id as string}_${kind}`, at: now, kind, payload } as ActionDraft);
    if (!words && feelings.length > 0) put("mark.feelings", { id: m.id, feelings });
    if (!words && traits.length > 0) put("mark.traits", { id: m.id, traits });
    if (!words && about) put("mark.about", { id: m.id, about: m.about, by: m.aboutBy, why: null });
    if (removed.length > 0 || (!words && tags.length > 0)) put("mark.tags", { id: m.id, added: words ? [] : tags, removed });
  }
  return out;
}

/** A delete, or its undo, of something `before` holds as it was. */
export function standsInBefore(d: ActionDraft, before: Store): boolean {
  if (d.kind !== "hold" && d.kind !== "erase" && d.kind !== "release") return false;
  const id = (d.payload as { readonly id: Ref }).id;
  return d.kind === "release" ? before.holdState(id) !== null || before.isErased(id) : before.row(id) !== undefined;
}

/** A memory changed here since, without what the merge had put on it or had said in between. */
function withoutBrought(s: Saved, had: ReadonlySet<string>, print: Print, before: Store, since: Pick<MemoryAsWritten, "feelings" | "traits" | "tags"> & { readonly about: boolean }): Saved {
  const m = s.memory;
  const [feelings, traits, tags] = [new Set(before.feelingsFor(m.id).map((f) => f.id)), new Set(before.traitsFor(m.id).map((t) => t.id)), new Set(before.tagsOf(m.id).map((t) => t.tag))];
  const row = before.row(m.id)!;
  const wordings = new Set([row, ...before.versions(m.id)].map((v) => wording(print, v)));
  const earlier: VersionAsWritten[] = [];
  for (const v of s.earlier ?? []) {
    const w = wording(print, v);
    const last = earlier.at(-1);
    if (!had.has(w) || wordings.has(w)) earlier.push(v);
    // The one before it stood until the next that stays was written.
    else if (last !== undefined) earlier[earlier.length - 1] = { ...last, archivedAt: v.archivedAt };
  }
  return {
    memory: {
      ...m,
      feelings: m.feelings.filter((f) => since.feelings.includes(f) || feelings.has(f.id)),
      traits: m.traits.filter((t) => since.traits.includes(t) || traits.has(t.id)),
      tags: m.tags.filter((t) => since.tags.includes(t) || tags.has(t.tag)),
      ...(since.about ? {} : { about: null, aboutBy: null }),
    },
    earlier,
  };
}
