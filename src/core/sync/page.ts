/**
 * THE SELF PAGE, WRITTEN ON MORE THAN ONE COMPUTER (builder E, 2027-01-01).
 *
 * THERE IS ONE PAGE, and each store keeps it on a row of its own. A page
 * written on another computer by somebody who had read the one that stands here
 * simply follows it. When both wrote, neither having read the other's, THE
 * LATER ONE STANDS until the night, on every computer alike: the other is an
 * earlier version in the page's history, and is noted here as still to be
 * brought together. The night's writer gets both, writes one page, and says
 * what it changed (`nights.ts`).
 *
 * Kept in `sync_state`, prints and instants only: `page.stands` (who wrote the
 * page that stands, and when) and `page.apart` (the ones nobody has brought
 * together with it yet).
 */
import { markWakeBehind } from "../self/behind.js";
import { findMentions, readMentionItems, recordMentions } from "../self/mentions.js";
import { PAGE_META_BY, PAGE_META_CLEARED, PAGE_META_REASON, PAGE_META_REVISED_DAY, PAGE_META_REVISED_ON, PAGE_META_SHORT, PAGE_META_TRACE, PAGE_TITLE, SELF_PAGE_REVISED_EVENT, SELF_PAGE_ROLE, clearedMarker, findPageRow, readStoredPage } from "../self/page.js";
import { daySummaries } from "../self/writer.js";
import { claimKey, coreClaims, pageClaims, storedTraceOf } from "../self/page.js";
import type { PageLane } from "../self/page.js";
import { ARRIVED_META, COPY, PageHistory, arrivedMark, copyOf, noteCopy, sentCopy, unprintNight, weave, wovenTrace } from "./page-cut.js";
import { hashText } from "../store/prose.js";
import { localDate } from "../time.js";
import { metaHere } from "./handlers/birth.js";
import { later } from "./handlers/land.js";
import type { ApplyContext, Outcome } from "./apply.js";
import type { Stamp } from "./handlers/land.js";
import type { SyncTables } from "./tables.js";
import type { CalendarDate, ComputerId, Instant, Payloads, Ref, WordsHash } from "./types.js";
import type { Store } from "../store/index.js";

const KEY = { STANDS: "page.stands", APART: "page.apart" } as const;

/** One writing of the page. `of`: what it is called on every computer, the print of the copy that travels (`page-cut.ts`). */
interface Written {
  readonly of: WordsHash;
  readonly at: Instant;
  readonly computer: ComputerId;
  /** The last night each of the page's two authors had it before them. */
  readonly seen?: { readonly writer?: CalendarDate; readonly reflection?: CalendarDate };
}

const read = <T>(t: SyncTables, key: string, none: T): T => {
  const json = t.get(key);
  return json === undefined ? none : (JSON.parse(json) as T);
};
const apart = (t: SyncTables): readonly Written[] => read<readonly Written[]>(t, KEY.APART, []);
const setApart = (t: SyncTables, all: readonly Written[]): void => t.set(KEY.APART, all.length === 0 ? null : JSON.stringify(all));

/** What stands here. One written here since the last that arrived is this computer's, as old as its row says. */
function standing(store: Store, t: SyncTables, row: Ref): Written {
  const r = store.row(row);
  const of = copyOf(t, hashText(r?.body ?? ""));
  const known = read<Written | null>(t, KEY.STANDS, null);
  return known !== null && known.of === of ? known : { of, at: r?.updated_at ?? r?.created_at ?? 0, computer: t.computer() ?? "" };
}

/** A page written on another computer. */
export function takePage(ctx: ApplyContext<"page.write">): Outcome {
  const { store, tables: t, action, payload: p } = ctx;
  const theirs: Written = { of: hashText(p.body), at: action.at, computer: action.computer };
  const row = findPageRow(store);
  if (row === null) {
    const id = store.put({ type: "schema", kind: "self", title: p.title ?? PAGE_TITLE, body: p.body, meta: metaOf(ctx), learnedOn: localDate(action.at, store.zone()), ...(p.model === null ? {} : { model: p.model }), physics: { protected: true }, authoredAt: action.at });
    noteCopy(t, theirs.of, { of: theirs.of, held: [] });
    return settled(ctx, id, theirs, 0);
  }
  const ours = standing(store, t, row);
  // It was written from one of those: that one is brought along in it.
  const rest = apart(t).filter((w) => (w.of === "" || w.of !== p.saw) && w.of !== theirs.of);
  if (ours.of === theirs.of) {
    setApart(t, rest);
    return { is: "already" };
  }
  // `""`: written from one whose print went with an erased memory. Its own computer had read what it wrote before.
  // `ours.of` is "" when nothing of the page here has gone: whatever comes was written by somebody who couldn't know.
  const follows = ours.of === "" || p.saw !== null && (p.saw === ours.of || (p.saw === "" && ours.computer === action.computer && ours.at <= action.at));
  if (!follows && store.versions(row).some((v) => copyOf(t, v.content_hash) === theirs.of && v.created_at === theirs.at)) return { is: "already" };
  if (follows || later(stampOf(theirs), stampOf(ours))) {
    // What stays on this computer was never in any copy, so that it is missing here says nothing: it goes back in.
    const now = store.readProse(row);
    const full = hashText(now.body);
    const held = p.cleared ? [] : (sentCopy(t, full)?.held ?? ((h) => h.copy(h.last, (x) => sentCopy(t, x)).held)(new PageHistory(store)));
    const body = held.length === 0 ? p.body : weave(now.body, held, p.body);
    const woven = body !== p.body;
    const inIt = woven ? held.filter((k) => !pageClaims(p.body).some((c) => claimKey(c) === k)) : [];
    const meta = metaOf(ctx);
    if (woven) {
      meta[PAGE_META_TRACE] = wovenTrace(body, storedTraceOf(meta, p.body), storedTraceOf(now.meta, now.body), inIt);
      meta[PAGE_META_SHORT] = null;
      meta[ARRIVED_META] = arrivedMark(body, false);
    }
    const version = store.revise(row, { body, title: p.title ?? PAGE_TITLE, meta, reason: p.reason, ...(p.model === null ? {} : { model: p.model }), authoredAt: action.at });
    const alone = follows || p.cleared || clearedOf(store, row);
    // A night's author had the others before it (`pagesToJoin`). Cleared by the person: nothing is left to bring in.
    const by = follows && (p.by === "writer" || p.by === "reflection") ? p.by : null;
    noteCopy(t, hashText(body), { of: theirs.of, held: inIt });
    setApart(t, p.cleared ? [] : alone ? (by === null ? rest : rest.map((w) => seenBy(w, by, localDate(action.at, store.zone())))) : [...rest, ours]);
    return settled(ctx, row, theirs, version, alone ? undefined : { what: PAGE_APART, stands: row });
  }
  // What stands here is later. This one is kept as a version of the page.
  const now = store.row(row);
  store.keepVersion(row, {
    reason: p.reason, title: p.title, body: p.body, meta: { ...metaOf(ctx), [ARRIVED_META]: arrivedMark(p.body, true) }, learnedOn: now?.learned_on ?? localDate(action.at, store.zone()), happenedOn: null, eventDate: null, occurredOn: null, saidBy: null, status: null,
    model: p.model, writtenAt: action.at, archivedAt: Math.max(ours.at, action.at),
  });
  say(store, row, p, Math.max(...store.versions(row).map((v) => v.seq)) - 1);
  const alone = p.cleared || readStoredPage(store) === null;
  setApart(t, alone ? rest : [...rest, theirs]);
  return alone ? { is: "applied" } : { is: "applied", clash: { what: PAGE_APART, stands: row } };
}

export const PAGE_APART = "page.apart";

/**
 * The prints of pages that said an erased memory go (`quoted.ts`): of one that
 * waits to be brought together, which is then known by when it was written, and
 * of a page that no longer stands.
 */
export function unprintPages(store: Store, t: SyncTables, prints: ReadonlySet<string>): void {
  const all = apart(t);
  if (all.some((w) => prints.has(w.of))) setApart(t, all.map((w) => (prints.has(w.of) ? { ...w, of: "" } : w)));
  const row = findPageRow(store);
  const known = read<Written | null>(t, KEY.STANDS, null);
  const body = (row === null ? undefined : store.row(row)?.body) ?? "";
  const stands = hashText(body);
  unprintNight(t, body);
  if (known !== null && known.of !== copyOf(t, stands)) t.set(KEY.STANDS, null);
  // What is written down of a version goes with its words.
  const left = new Set([stands, ...(row === null ? [] : store.versions(row).map((v) => v.content_hash))]);
  for (const { key } of t.db.all<{ key: string }>("SELECT key FROM sync_state WHERE key LIKE 'page.copy.%'")) {
    const full = key.slice(COPY.length);
    const copy = left.has(full) ? sentCopy(t, full) : null;
    const said = copy !== null && (copy.erased === true || prints.has(copy.of) || prints.has(full));
    // With nothing held it says no more than the version's own print: none is needed. Unless the others know it by another.
    if (copy === null || (said && copy.held.length === 0 && copy.cut !== true)) t.set(key, null);
    else if (said) noteCopy(t, full, { ...copy, of: full === stands ? copy.of : "", erased: true });
  }
}

const stampOf = (w: Written): Stamp => [w.at, w.computer];

/** Was the version this one just replaced a cleared page? */
function clearedOf(store: Store, row: Ref): boolean {
  const last = store.versions(row).sort((a, b) => b.seq - a.seq)[0];
  try {
    return last !== undefined && clearedMarker(store.readVersion(row, last.seq).meta) !== null;
  } catch {
    return false;
  }
}

function metaOf(ctx: ApplyContext<"page.write">): Record<string, unknown> {
  const { store, payload: p, action } = ctx;
  const on = localDate(action.at, store.zone());
  return {
    [PAGE_META_SHORT]: null,
    [PAGE_META_TRACE]: null,
    [PAGE_META_REVISED_ON]: on,
    ...metaHere(p.meta, ctx.here),
    role: SELF_PAGE_ROLE,
    [PAGE_META_BY]: p.by,
    [PAGE_META_REASON]: p.reason,
    // Lived days are this store's own.
    [PAGE_META_REVISED_DAY]: store.livedDayOn(on),
    [PAGE_META_CLEARED]: p.cleared ? (p.meta[PAGE_META_CLEARED] ?? { on, reason: p.reason }) : null,
    [ARRIVED_META]: arrivedMark(p.body, false),
  };
}

/** The page's history names who wrote each version, and why, off this row (`Self#pageVersions`). */
function say(store: Store, row: Ref, p: Payloads["page.write"], version: number): void {
  store.appendEvent({ name: SELF_PAGE_REVISED_EVENT, day: store.livedDay(), ref: row, payload: { by: p.by, session: null, reason: p.reason, bytes: Buffer.byteLength(p.body, "utf8"), version, created: version === 0, elsewhere: true, ...(p.cleared ? { cleared: true } : {}) } });
}

function settled(ctx: ApplyContext<"page.write">, row: Ref, now: Written, version: number, clash?: { what: string; stands: Ref }): Outcome {
  const { store, tables: t, payload } = ctx;
  t.set(KEY.STANDS, JSON.stringify(now));
  say(store, row, payload, version);
  // What a delete here hides, in the words of this page too.
  const page = readStoredPage(store);
  for (const h of page === null ? [] : store.holds()) {
    const doc = store.heldProse(h.id);
    try {
      recordMentions(store, h.id, findMentions(store, h.id, doc === null ? null : { title: doc.title ?? null, body: doc.body }, page, daySummaries(store, { unhidden: true })), store.now());
    } catch {
      /* the next night looks again */
    }
  }
  markWakeBehind(store, "page");
  return clash === undefined ? { is: "applied" } : { is: "applied", clash };
}

export interface OtherPage {
  readonly body: string;
  /** Its print, or `""` (`unprintPages`). */
  readonly of: WordsHash;
  readonly at: Instant;
  /** Written here, or on another computer. */
  readonly here: boolean;
}

/** The pages written apart from the one that stands, for the night's writer to bring together. Oldest first. */
export function pagesApart(store: Store): OtherPage[] {
  const row = findPageRow(store);
  const all = store.syncRead((t) => ({ me: t.computer(), apart: apart(t) }));
  if (row === null || all === null || all === undefined || all.apart.length === 0) return [];
  const versions = store.versions(row);
  const copies = new Map(store.syncRead((t) => versions.map((v) => [v.content_hash, copyOf(t, v.content_hash)] as const)) ?? []);
  return [...all.apart].sort((a, b) => a.at - b.at).flatMap((w) => {
    // The last of several with one copy: it has what was added here without going anywhere.
    const v = [...versions].reverse().find((x) => (w.of === "" ? x.created_at === w.at : copies.get(x.content_hash) === w.of));
    return v === undefined || v.body === "" ? [] : [{ body: v.body, of: w.of, at: w.at, here: w.computer === all.me }];
  });
}

const seenBy = (w: Written, by: PageLane, on: CalendarDate): Written => ({ ...w, seen: { ...w.seen, [by]: on } });

/**
 * WHAT TONIGHT'S PAGE IS STILL TO BRING TOGETHER, for the one who writes it: the
 * other pages' sentences that the standing one doesn't say, each page's "##
 * Core" for the reflection and the rest for the writer, as the two share the
 * page (`splicePageLane`; `whole`: the writer has all of it). Each has them
 * before it on one night, whatever it then makes of them: the other page stays
 * in the history. Empty: nothing was written apart, which is every night with
 * sync off.
 */
export function pagesToJoin(store: Store, lane: PageLane, whole: boolean): string[] {
  const left = store.observer ? null : store.syncRead((t) => (t.on() ? apart(t) : []));
  if (left === null || left.length === 0) return [];
  const today = store.today();
  const before = (d: CalendarDate | undefined): boolean => d !== undefined && d < today;
  const open = left.filter((w) => !(before(w.seen?.writer) && (whole || before(w.seen?.reflection))));
  const bodies = new Map(pagesApart(store).map((p) => [`${p.of} ${String(p.at)}`, p]));
  // What a deleted memory said isn't brought back by way of the other page.
  const denied = new Set(store.deniedIds());
  const cut = new Set(readMentionItems(store).filter((i) => denied.has(i.id)).flatMap((i) => i.page));
  const stands = readStoredPage(store)?.body ?? "";
  const says = new Set(pageClaims(stands).map(claimKey));
  const lines: string[] = [];
  for (const w of open) {
    const p = bodies.get(`${w.of} ${String(w.at)}`);
    if (p === undefined || before(w.seen?.[lane])) continue;
    const core = new Set(coreClaims(p.body).map(claimKey));
    const its = pageClaims(p.body).filter((c) => !says.has(claimKey(c)) && !cut.has(claimKey(c)) && (whole || core.has(claimKey(c)) === (lane === "reflection")));
    if (its.length > 0) lines.push(`Written ${p.here ? "on this computer" : "on another computer"}, ${localDate(p.at, store.zone())}:`, ...its.map((c) => `- ${c}`));
  }
  store.syncStep((t) => setApart(t, open.map((w) => (before(w.seen?.[lane]) ? w : seenBy(w, lane, today)))));
  return lines.length === 0
    ? []
    : [
        `YOUR PAGE WAS WRITTEN ON TWO COMPUTERS before either knew of the other. The later one stands; the other also said${lane === "reflection" ? `, under "## Core"` : ""}:`,
        ...lines,
        "You wrote both. Bring in what still holds, in the page's own voice, and leave out what it already says or has moved past. Say in `reason` what you brought in and what you left out. The other page stays in the page's history.",
      ];
}
