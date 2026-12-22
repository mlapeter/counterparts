/**
 * SOURCED-PAGE (2026-12-21; the page lab's first step). A lab switch, off
 * unless a store turns it on.
 *
 * The self page is prose a writer compressed from memories, and the wake prints
 * it as is, so a cited line and an uncited one look the same. A line that
 * carries a number, a date, a test result or a quote can lose its scope as it
 * is compressed, and a line whose source has since moved goes on saying what it
 * said. With the switch on, the wake's page shows:
 *
 *   1. `[n]` after each cited sentence, where n is its place on the page. A
 *      session reads the sentence's sources whole with `self_page` and
 *      `line: n` (`sourcesOfLine`). The ids stay in the trace, outside the
 *      room;
 *   2. `[uncited]` after an uncited FACTUAL sentence only (`isFactual`), not
 *      after every uncited line. It is meant to be temporary: the night is told
 *      to cite the line, add its scope, or cut the number (`sourcedWriterLines`);
 *   3. `[n; since changed: <title>]` when a source moved after the sentence
 *      took its cite. At most `CHANGED_MAX` per wake. A cited source counts
 *      when it was superseded, settled over, revised (its words changed) or
 *      archived with no successor after the claim's stamp (`changeSince`). An
 *      UNCITED sentence counts when DEL1's mention-finder
 *      (`mentions.ts#mentionMatcher`) finds in it the words of a memory that
 *      moved after the page was read for it (`scanChanged`, the record). It
 *      clears when the night rewrites the sentence (its key leaves the page)
 *      or cites it again (a stamp after the change);
 *   4. one legend line under the page (`SOURCED_LEGEND`).
 *
 * The marks are the wake's rendering. They are never stored: the write door
 * strips them (`stripSourcedMarks`), and `self_page`'s read, the writer's inline
 * page and every other reader see the page as written.
 *
 * Mark, never refuse: nothing here refuses a write.
 *
 * THE PRE-SEND CHECK (fidelity arm c, step 2) calls `sourcesOfLine` for a
 * page sentence an outgoing message uses, and finds candidate sources for an
 * uncited one with `mentionMatcher` in the other direction (`pre-send.ts`).
 *
 * THE MATCHER'S THRESHOLDS HERE ARE LOOSER THAN DEL1'S (`MARK_MATCH`): a
 * wrong hit adds a mark and never cuts, so a word held by up to 2% of the
 * store counts as distinctive and two shared words make a match. DEL1's
 * delete path keeps its own.
 */
import type { Store } from "../store/index.js";
import type { ChangedRow } from "../store/reads-history.js";
import { lineOf } from "../fit/index.js";
import { mentionMatcher } from "./mentions.js";
import { claimKey, coreClaims, findPageRow, markSentences, pageClaims, storedTraceOf } from "./page.js";
import type { SelfPage, StoredClaim } from "./page.js";

/** The store's switch: `on` turns it on, `off` (or absent, with the tunable off) leaves it off. */
export const SOURCED_PAGE_KEY = "self.sourced_page";
/** The record of uncited lines whose words a moved memory holds (JSON `ChangedItem[]`). Ids, keys and moments, never words. */
export const SOURCED_CHANGED_KEY = "self.sourced.changed";
/** The moment the record was last brought up to date (epoch ms). */
export const SOURCED_SEEN_KEY = "self.sourced.seen";

/** Working defaults, held lightly (PAGE-LAB v3 §4). */
export const SOURCED_TUNABLES = {
  /** "since changed" lines in one wake (the spec's "at most 3"). */
  CHANGED_MAX: 3,
  /** A "since changed" mark's bytes, its title clipped to fit (the spec's "~120 B"). */
  CHANGED_BYTES: 120,
  /** Sentences of each kind named to a writer before "and N more". */
  WRITER_LIST_MAX: 8,
  /** Moved memories read per record update. */
  SCAN_MAX: 200,
  /** Items the record keeps. */
  ITEMS_MAX: 100,
  /** An item the page no longer holds is let go after this long. */
  KEEP_MS: 14 * 24 * 60 * 60 * 1000,
  /**
   * WHAT IS NOT A CHANGE. A memory that faded out (`pruned`) was not
   * contradicted, so the line is no less true. A removal is DEL1's to handle
   * (it leaves the wake). The rest are rows that are not a memory's words
   * (handoffs, journal rebuilds). A judgment call, held lightly.
   */
  ARCHIVE_NOT_A_CHANGE: ["pruned", "removed-by-owner", "deleted-mention", "handoff-cleared", "episode-regrown", "summary-duplicate"] as readonly string[],
  /**
   * THE WORD MATCHER FOR MARKS (and the pre-send check's candidates): a word
   * held by at most 2% of the store is distinctive, and two shared make a
   * match. Measured on a 14.8k-memory copy, 2026-12-21: DEL1's own thresholds
   * matched 0 of 5 uncited lines to their true source; these matched 3 of 5
   * and flagged about 5 page sentences in a week of real moves. Marks only: a
   * wrong hit adds a mark, never a cut, so DEL1's delete path keeps its own.
   */
  MARK_MATCH: { rareShare: 0.02, keyShared: 2 } as { readonly rareShare: number; readonly keyShared: number },
};

/** Is the switch on for this store? The meta key first; else the tunable (off by default). Never throws. */
export function sourcedPageOn(store: Pick<Store, "getMeta">, fallback = false): boolean {
  try {
    const v = (store.getMeta(SOURCED_PAGE_KEY) ?? "").trim();
    if (v === "on") return true;
    if (v === "off") return false;
  } catch {
    /* unreadable: the default */
  }
  return fallback;
}

// ── what counts as factual ──────────────────────────────────────────────────

const DIGIT = /\p{N}/u;
const QUOTED = /“[^”]{3,}”|"[^"\n]{3,}"/u;
const RESULT = /\b(?:scor(?:e|ed|es|ing)|pass(?:ed|es)|fail(?:ed|s)|beat|won|lost|measured|percent|median|averag(?:e|ed)|out of|tested|ranked)\b/iu;
const NUMBER_WORD = /\b(?:three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|thirty|forty|fifty|hundred|thousand|million|dozen|twice|half)\b/iu;

/**
 * DOES THIS SENTENCE STATE A FACT A SOURCE COULD BE CHECKED FOR? A number or
 * a date (a digit, or a number word from three up), a quote, or a test result.
 * Deliberately wide: a mark that should not be there costs about 10 bytes,
 * and a stretched number that goes unmarked is the error this exists for.
 * "one" and "two" are left out because they are too common in plain prose.
 * Pure.
 */
export function isFactual(sentence: string): boolean {
  return DIGIT.test(sentence) || QUOTED.test(sentence) || RESULT.test(sentence) || NUMBER_WORD.test(sentence);
}

// ── what moved ──────────────────────────────────────────────────────────────

/** A cited source that moved: the id the sentence cites, how, when, and what stands now. */
export interface SourceChange {
  readonly cited: string;
  readonly kind: ChangedRow["kind"];
  readonly at: number;
  /** The live memory standing in its place, when there is one (the cited id itself for a revision). */
  readonly head: string | null;
  /** The head's title in one line, or the cited memory's own when there is no head. */
  readonly title: string;
  /** Found by the words of an uncited sentence (`scanChanged`), not by a cite: ranked after the cited ones. */
  readonly byWords?: boolean;
}

/**
 * ONE MOVE, OF SEVERAL ROWS: a `corrected` settle archives the memory a moment
 * after it writes the pair, so the same move reads as `settled` (with its head)
 * and `archived` (with none). The latest move, preferring one with a head when
 * another lies within `SAME_MOVE_MS` of it. Pure.
 */
const SAME_MOVE_MS = 5_000;
function latestMove<T extends { at: number; head: string | null }>(moves: readonly T[]): T | undefined {
  const sorted = [...moves].sort((a, b) => b.at - a.at);
  const first = sorted[0];
  if (first === undefined || first.head !== null) return first;
  return sorted.find((m) => m.head !== null && first.at - m.at <= SAME_MOVE_MS) ?? first;
}

/** The live end of a chain of successors (at most 20 steps), or null when it ends archived. */
function liveHead(store: Store, id: string): string | null {
  let at: string | null = id;
  for (let i = 0; i < 20 && at !== null; i++) {
    const row = store.row(at);
    if (row === undefined) return null;
    if (row.superseded_by !== null) {
      at = row.superseded_by;
      continue;
    }
    return row.archived === 0 ? at : null;
  }
  return null;
}

function titleOf(store: Store, id: string): string {
  try {
    const doc = store.readProse(id);
    return lineOf({ title: doc.title ?? null, body: doc.body }, 200);
  } catch {
    return id;
  }
}

/** Did a version archived at this moment change the memory's words (title, body, state or date), as they stand now? */
function wordsChanged(store: Store, id: string, v: { title: string | null; body: string; status: string | null; event_date: string | null }): boolean {
  const row = store.row(id);
  if (row === undefined) return false;
  return (v.title ?? "") !== (row.title ?? "") || v.body !== row.body || (v.status ?? "") !== (row.status ?? "") || (v.event_date ?? "") !== (row.event_date ?? "");
}

/**
 * HOW A CITED MEMORY MOVED AFTER `since`, the latest move, or null when it
 * has not: superseded (a successor), settled over (a settle's `changed` or
 * `corrected`), revised (a version whose words differ from the memory's now:
 * a born-done memory has none), or archived with no successor for a reason
 * that is a change (`ARCHIVE_NOT_A_CHANGE`). A denied memory is DEL1's and is
 * never named. Never throws.
 */
export function changeSince(store: Store, id: string, since: number, denied?: ReadonlySet<string>): SourceChange | null {
  try {
    if (denied?.has(id) === true) return null;
    const row = store.row(id);
    if (row === undefined) return null;
    const found: { kind: ChangedRow["kind"]; at: number; head: string | null }[] = [];
    for (const pair of store.contradictionsOf([id]).get(id) ?? []) {
      if (pair.state !== "settled" || pair.over !== id || (pair.how !== "changed" && pair.how !== "corrected") || pair.holds === null) continue;
      if (pair.updated_at > since) found.push({ kind: "settled", at: pair.updated_at, head: liveHead(store, pair.holds) ?? pair.holds });
    }
    const versions = store.versions(id);
    if (row.superseded_by !== null) {
      const v = versions.find((x) => x.successor_id === row.superseded_by);
      const at = v?.archived_at ?? row.updated_at ?? 0;
      if (at > since) found.push({ kind: "superseded", at, head: liveHead(store, row.superseded_by) ?? row.superseded_by });
    } else if (row.archived === 1 && !SOURCED_TUNABLES.ARCHIVE_NOT_A_CHANGE.includes(row.archived_reason ?? "")) {
      const at = row.updated_at ?? 0;
      if (at > since) found.push({ kind: "archived", at, head: null });
    }
    for (const v of versions) {
      if (v.successor_id !== null || v.archived_at <= since) continue;
      if (wordsChanged(store, id, v)) found.push({ kind: "revised", at: v.archived_at, head: id });
    }
    const last = latestMove(found.filter((f) => f.head === null || denied?.has(f.head) !== true));
    if (last === undefined) return null;
    return { cited: id, kind: last.kind, at: last.at, head: last.head, title: titleOf(store, last.head ?? id) };
  } catch {
    return null;
  }
}

/**
 * WHEN A SENTENCE TOOK ITS CITE OF `id`: the claim's own stamp when it has one
 * (`page.ts#traceFor`'s `now`, carried while it is kept). For a trace from
 * before the stamp, the moment the oldest page version in the unbroken run
 * back from now that cited it was written; failing that, the page's own
 * moment. Never throws.
 */
export function citedSince(store: Store, pageRow: string, key: string, id: string, stamp: number | undefined, versions?: ReturnType<Store["versions"]>): number {
  if (stamp !== undefined) return stamp;
  const row = store.row(pageRow);
  let at = row?.updated_at ?? row?.created_at ?? 0;
  try {
    const vs = versions ?? store.versions(pageRow);
    for (let i = vs.length - 1; i >= 0; i--) {
      const v = vs[i];
      if (v === undefined) break;
      let meta: Record<string, unknown> = {};
      try {
        meta = JSON.parse(v.meta) as Record<string, unknown>;
      } catch {
        break;
      }
      const claim = storedTraceOf(meta, v.body)?.claims?.find((c) => c.of === key);
      if (claim === undefined || !claim.cites.includes(id)) break;
      if (claim.at !== undefined) return claim.at;
      at = v.created_at ?? at;
    }
  } catch {
    /* the versions unread: the page's own moment */
  }
  return at;
}

// ── the record: uncited lines a moved memory's words are in ─────────────────

/** One moved memory and the page sentences that hold its words: ids, keys and moments, never words. */
export interface ChangedItem {
  readonly id: string;
  readonly kind: ChangedRow["kind"];
  readonly at: number;
  readonly head: string | null;
  /** Keys of the page sentences (`page.ts#claimKey`). */
  readonly keys: readonly string[];
}

export function readChangedItems(store: Pick<Store, "getMeta">): ChangedItem[] {
  try {
    const raw = JSON.parse(store.getMeta(SOURCED_CHANGED_KEY) ?? "[]") as unknown;
    if (!Array.isArray(raw)) return [];
    const out: ChangedItem[] = [];
    for (const x of raw) {
      if (typeof x !== "object" || x === null) continue;
      const r = x as Record<string, unknown>;
      if (typeof r["id"] !== "string" || typeof r["at"] !== "number" || !Array.isArray(r["keys"])) continue;
      const kind = r["kind"];
      out.push({
        id: r["id"],
        kind: kind === "superseded" || kind === "settled" || kind === "revised" || kind === "archived" ? kind : "revised",
        at: r["at"],
        head: typeof r["head"] === "string" ? r["head"] : null,
        keys: (r["keys"] as unknown[]).filter((k): k is string => typeof k === "string"),
      });
    }
    return out;
  } catch {
    return [];
  }
}

/** The words a memory had before it moved: a revision's earlier words, else its own. */
function wordsBefore(store: Store, c: ChangedRow): { title: string | null; body: string } | null {
  try {
    if (c.kind === "revised") {
      const v = store.versions(c.id).find((x) => x.archived_at === c.at && x.successor_id === null);
      if (v !== undefined) return { title: v.title, body: v.body };
    }
    const doc = store.readProse(c.id);
    return { title: doc.title ?? null, body: doc.body };
  } catch {
    return null;
  }
}

/**
 * THE RECORD BROUGHT UP TO DATE (DEL1's mention-finder, extended from delete
 * to update and supersede): every memory that moved since the record was last
 * read (`Store#changedSince`, at most `SCAN_MAX`), read against the page as it
 * stands now. A sentence that holds its words (`mentionMatcher`), and does not
 * cite it (a cite is `changeSince`'s), is recorded by its key. The first read
 * starts from the page's own moment. Writes its two meta keys only. Never
 * throws: a record that cannot be written is tried again at the next compose.
 */
export function scanChanged(store: Store, page: SelfPage | null, now: number): number {
  if (page === null || store.observer) return 0;
  try {
    const pageRow = findPageRow(store);
    const seenRaw = Number(store.getMeta(SOURCED_SEEN_KEY) ?? "");
    const since = Number.isFinite(seenRaw) && seenRaw > 0 ? seenRaw : (pageRow === null ? now : (store.row(pageRow)?.updated_at ?? now));
    const moved = store.changedSince(since, SOURCED_TUNABLES.SCAN_MAX);
    // Oldest first: past SCAN_MAX, the next compose reads on from the last move this one read.
    const reached = moved.length >= SOURCED_TUNABLES.SCAN_MAX ? Math.max(...moved.map((m) => m.at)) : now;
    const denied = new Set(store.deniedIds());
    const sentences = pageClaims(page.body);
    const size = moved.length === 0 ? 0 : store.countMemories({ type: "memory", archived: false });
    const citing = new Map<string, readonly string[]>();
    for (const c of page.trace?.claims ?? []) citing.set(claimKey(c.text), c.cites);
    const items = readChangedItems(store);
    const byId = new Map<string, ChangedRow[]>();
    for (const c of moved) byId.set(c.id, [...(byId.get(c.id) ?? []), c]);
    const latest = new Map<string, ChangedRow>();
    for (const [id, moves] of byId) {
      const m = latestMove(moves);
      if (m !== undefined) latest.set(id, m);
    }
    let added = 0;
    for (const c of latest.values()) {
      if (denied.has(c.id)) continue;
      if (c.kind === "archived" && SOURCED_TUNABLES.ARCHIVE_NOT_A_CHANGE.includes(c.reason ?? "")) continue;
      if (c.kind === "superseded" && SOURCED_TUNABLES.ARCHIVE_NOT_A_CHANGE.includes(c.reason ?? "")) continue;
      if (c.kind === "revised") {
        const v = store.versions(c.id).find((x) => x.archived_at === c.at && x.successor_id === null);
        if (v === undefined || !wordsChanged(store, c.id, v)) continue;
      }
      const doc = wordsBefore(store, c);
      if (doc === null) continue;
      const hit = mentionMatcher(store, c.id, doc, page.body, { ...SOURCED_TUNABLES.MARK_MATCH, size });
      const keys = [...new Set(sentences.filter((s) => hit(s) && !(citing.get(claimKey(s)) ?? []).includes(c.id)).map(claimKey))];
      if (keys.length === 0) continue;
      const head = c.kind === "revised" ? c.id : c.head === null ? null : (liveHead(store, c.head) ?? c.head);
      const at = items.findIndex((i) => i.id === c.id);
      if (at >= 0) items.splice(at, 1);
      items.push({ id: c.id, kind: c.kind, at: c.at, head, keys });
      added += 1;
    }
    const onPage = new Set(sentences.map(claimKey));
    const kept = items
      .filter((i) => i.keys.some((k) => onPage.has(k)) || now - i.at < SOURCED_TUNABLES.KEEP_MS)
      .slice(-SOURCED_TUNABLES.ITEMS_MAX);
    store.setMeta(SOURCED_CHANGED_KEY, JSON.stringify(kept));
    store.setMeta(SOURCED_SEEN_KEY, String(reached));
    return added;
  } catch {
    return 0;
  }
}

// ── each sentence, with what it rests on ────────────────────────────────────

/** One sentence of the page as SOURCED-PAGE reads it. */
export interface SentenceSource {
  /** Its place on the stored page, from 1: what `[n]` and `self_page` `line` name. */
  readonly n: number;
  readonly text: string;
  readonly key: string;
  readonly cites: readonly string[];
  readonly factual: boolean;
  /** Its moves, latest first: a cited source's (`changeSince`), or a recorded one for its words (`scanChanged`). */
  readonly changed: readonly SourceChange[];
}

/**
 * EVERY SENTENCE OF THE STORED PAGE, numbered, with its cites and what moved
 * since it took them. The one reading the wake's marks, the `line` expand and
 * (step 2) a pre-send check share. Reads only. Never throws.
 */
export function pageSources(store: Store, page: SelfPage): SentenceSource[] {
  try {
    const pageRow = findPageRow(store);
    const denied = new Set(store.deniedIds());
    const stored = new Map<string, StoredClaim>();
    if (pageRow !== null) {
      for (const c of storedTraceOf(store.readProse(pageRow).meta, page.body)?.claims ?? []) stored.set(c.of, c);
    }
    const records = readChangedItems(store);
    let versions: ReturnType<Store["versions"]> | undefined;
    const out: SentenceSource[] = [];
    const seen = new Set<string>();
    pageClaims(page.body).forEach((text, i) => {
      const key = claimKey(text);
      if (seen.has(key)) return;
      seen.add(key);
      const claim = stored.get(key);
      const cites = (claim?.cites ?? []).filter((id) => !denied.has(id));
      const changed: SourceChange[] = [];
      for (const id of cites) {
        // Cheap first: only a source that moved at all is worth the walk back through the versions.
        if (changeSince(store, id, 0, denied) === null || pageRow === null) continue;
        versions ??= store.versions(pageRow);
        const since = citedSince(store, pageRow, key, id, claim?.at, versions);
        const c = changeSince(store, id, since, denied);
        if (c !== null) changed.push(c);
      }
      for (const r of records) {
        if (!r.keys.includes(key) || denied.has(r.id) || (r.head !== null && denied.has(r.head))) continue;
        if (claim?.at !== undefined && claim.at > r.at) continue; // cited again since
        if (changed.some((c) => c.cited === r.id)) continue;
        changed.push({ cited: r.id, kind: r.kind, at: r.at, head: r.head, title: titleOf(store, r.head ?? r.id), byWords: true });
      }
      // A cited source's move first, then the latest: a word match is the looser evidence.
      changed.sort((a, b) => Number(a.byWords === true) - Number(b.byWords === true) || b.at - a.at);
      out.push({ n: i + 1, text, key, cites, factual: isFactual(text), changed });
    });
    return out;
  } catch {
    return [];
  }
}

// ── the wake's marks ────────────────────────────────────────────────────────

/** The one legend line under a marked page. Stripped where the page is written (`stripSourcedMarks`). */
export const SOURCED_LEGEND = "(Marks: [n] = that sentence's sources, opened whole by self_page with line: n. [uncited] = a number, date, result or quote with no source yet.)";

/** A mark the wake writes after a sentence, as it reads back. */
const MARK_BODY = String.raw` \[(?:\d{1,3}|uncited)(?:; since changed: [^\]\n]*)?\]`;
/** After a sentence's end, or ending a line (a list entry with no full stop). */
const MARK = new RegExp(String.raw`(?<=[.!?:;)"”’'…*_])${MARK_BODY}(?=\s|$)|${MARK_BODY}(?=\n|$)`, "gu");

/**
 * THE PAGE WITHOUT THE WAKE'S MARKS: every `[n]`, `[uncited]` and
 * `[n; since changed: …]` mark after a sentence, and the legend line. Applied
 * where the page is written when the switch is on, so a page copied out of a
 * marked wake and sent back is stored as it was written. Pure.
 */
export function stripSourcedMarks(text: string): string {
  if (!text.includes("[")) return text;
  return text
    .split("\n")
    .filter((l) => l.trim() !== SOURCED_LEGEND)
    .join("\n")
    .replace(MARK, "");
}

/** What a marked rendering added, counted. */
export interface SourcedMarks {
  readonly text: string;
  readonly cited: number;
  readonly uncited: number;
  readonly changed: number;
  /** Bytes the marks and the legend add. */
  readonly added: number;
}

const enc = new TextEncoder();
const bytesOf = (s: string): number => enc.encode(s).length;

/** A title fitted into the "since changed" mark's bytes, with no "]" that would end it early. */
function changedMark(n: number, title: string): string {
  const head = ` [${String(n)}; since changed: `;
  const room = Math.max(12, SOURCED_TUNABLES.CHANGED_BYTES - bytesOf(head) - 1);
  return `${head}${lineOf({ body: title.replace(/[[\]]/g, "") }, room)}]`;
}

/**
 * THE PAGE AS THE WAKE SHOWS IT WITH THE SWITCH ON: `shown` (the page as the
 * wake would print it, DEL1's cuts made) with a mark after each cited
 * sentence, `[uncited]` after an uncited factual one, the `CHANGED_MAX` most
 * recent "since changed" marks, and the legend under it. Sentences are
 * numbered by their place on the stored page (`sources`), matched by key, so
 * a cut sentence leaves no gap the expand would misread. Pure.
 */
export function markedPage(shown: string, sources: readonly SentenceSource[]): SourcedMarks {
  const byKey = new Map(sources.map((s) => [s.key, s]));
  // Under CHANGED_MAX, a cited source's move outranks a word match, so a loose hit never displaces a true mark.
  const byWords = (s: SentenceSource): number => Number(s.changed[0]?.byWords === true);
  const latest = sources
    .filter((s) => s.changed.length > 0)
    .sort((a, b) => byWords(a) - byWords(b) || (b.changed[0]?.at ?? 0) - (a.changed[0]?.at ?? 0))
    .slice(0, SOURCED_TUNABLES.CHANGED_MAX);
  const changedKeys = new Set(latest.map((s) => s.key));
  let cited = 0;
  let uncited = 0;
  let changed = 0;
  const done = new Set<string>();
  const out = markSentences(shown, (sentence) => {
    const key = claimKey(sentence);
    const s = byKey.get(key);
    if (s === undefined || done.has(key)) return null;
    done.add(key);
    if (changedKeys.has(key)) {
      changed += 1;
      if (s.cites.length > 0) cited += 1;
      return changedMark(s.n, s.changed[0]?.title ?? "");
    }
    if (s.cites.length > 0) {
      cited += 1;
      return ` [${String(s.n)}]`;
    }
    if (s.factual) {
      uncited += 1;
      return " [uncited]";
    }
    return null;
  });
  if (out.marked === 0) return { text: shown, cited: 0, uncited: 0, changed: 0, added: 0 };
  const text = `${out.body}\n\n${SOURCED_LEGEND}`;
  return { text, cited, uncited, changed, added: bytesOf(text) - bytesOf(shown) };
}

// ── what `self_page` with `line` opens ──────────────────────────────────────

/** One source as `self_page` `line` opens it: whole, with where it stands now. */
export interface OpenedSource {
  readonly id: string;
  readonly title: string | null;
  readonly body: string;
  readonly learnedOn: string | null;
  /** `live`, `superseded`, `archived` (with its reason), or `revised` since the sentence cited it. */
  readonly state: string;
  /** What moved, when it moved after the sentence took its cite. */
  readonly sinceChanged?: { readonly kind: string; readonly on: string; readonly head: { readonly id: string; readonly title: string | null; readonly body: string } | null };
}

function opened(store: Store, id: string, change: SourceChange | undefined, dayOf: (ms: number) => string): OpenedSource | null {
  try {
    const row = store.row(id);
    if (row === undefined) return null;
    const doc = store.readProse(id);
    const state = row.superseded_by !== null ? "superseded" : row.archived === 1 ? `archived (${row.archived_reason ?? "no reason"})` : "live";
    let head: { id: string; title: string | null; body: string } | null = null;
    if (change !== undefined && change.head !== null && change.head !== id) {
      const h = store.readProse(change.head);
      head = { id: change.head, title: h.title ?? null, body: h.body };
    }
    return {
      id,
      title: doc.title ?? null,
      body: doc.body,
      learnedOn: row.learned_on ?? null,
      state,
      ...(change === undefined ? {} : { sinceChanged: { kind: change.kind, on: dayOf(change.at), head } }),
    };
  } catch {
    return null;
  }
}

/** What `self_page` with `line: n` answers: the sentence and its sources, each whole. */
export interface LineSources {
  readonly line: number;
  readonly sentence: string;
  readonly cited: boolean;
  readonly factual: boolean;
  readonly sources: readonly OpenedSource[];
  /** Memories whose words the sentence holds that moved since (an uncited line's "since changed"). */
  readonly moved: readonly OpenedSource[];
}

/**
 * SENTENCE n OF THE PAGE, OPENED: its words, and every memory it cites, whole,
 * with where each stands now and, for one that moved after the sentence cited
 * it, what stands in its place (whole too). An uncited sentence opens what a
 * recorded move found in it. Null when the page has no sentence n. Reads only.
 * The pre-send check's seam (`pre-send.ts`), which passes `all` once for many lines.
 */
export function sourcesOfLine(store: Store, page: SelfPage, n: number, dayOf: (ms: number) => string, all: readonly SentenceSource[] = pageSources(store, page)): LineSources | null {
  const s = all.find((x) => x.n === n) ?? null;
  if (s === null) return null;
  const changes = new Map(s.changed.map((c) => [c.cited, c]));
  const sources = s.cites.map((id) => opened(store, id, changes.get(id), dayOf)).filter((x): x is OpenedSource => x !== null);
  const moved = s.changed
    .filter((c) => !s.cites.includes(c.cited))
    .map((c) => opened(store, c.cited, c, dayOf))
    .filter((x): x is OpenedSource => x !== null);
  return { line: n, sentence: s.text, cited: s.cites.length > 0, factual: s.factual, sources, moved };
}

// ── what the night's writers are told ───────────────────────────────────────

/**
 * THE WRITER RULE: cite, or add the scope. Softening the words alone does
 * not restore what was measured. Marked, never refused.
 */
export const SOURCED_WRITER_RULE =
  "Every sentence with a number, a date, a test result or a quote: cite in `claims` the memory it comes from, or add its scope in the sentence (on what, out of how many, when). Softening the words alone doesn't count: \"about 30\" still needs its source. If you can do neither, cut the number. Nothing is refused for this; an uncited one shows as [uncited] in the wake until it is cited.";

/**
 * WHAT A WRITER IS HANDED: the rule, the uncited factual sentences of the
 * sections it writes, and the sentences whose source moved after they cited
 * it, with what stands now. `core`: the reflection (Core alone); false: day's
 * end (every other section); undefined: the whole page. Empty when there is
 * nothing to say beyond the rule.
 */
export function sourcedWriterLines(store: Store, page: SelfPage | null, opts: { core?: boolean } = {}): string[] {
  const lines = [SOURCED_WRITER_RULE];
  if (page === null) return lines;
  const inCore = new Set(coreClaims(page.body).map(claimKey));
  const mine = (s: SentenceSource): boolean => opts.core === undefined || inCore.has(s.key) === opts.core;
  const sources = pageSources(store, page).filter(mine);
  const max = SOURCED_TUNABLES.WRITER_LIST_MAX;
  const more = (n: number): string[] => (n > max ? [`- and ${String(n - max)} more like them.`] : []);
  const uncited = sources.filter((s) => s.cites.length === 0 && s.factual && s.changed.length === 0);
  if (uncited.length > 0) {
    lines.push(
      "These sentences on your page carry a number, date, result or quote with no memory cited. Cite each, add its scope, or cut the number:",
      ...uncited.slice(0, max).map((s) => `- "${flat(s.text)}"`),
      ...more(uncited.length),
    );
  }
  const item = (s: SentenceSource): string => {
    const c = s.changed[0] as SourceChange;
    return `- "${flat(s.text)}" (${c.cited} ${c.kind}; now: ${flat(c.title)}${c.head === null || c.head === c.cited ? "" : `, ${c.head}`})`;
  };
  // A cited source's move is told as one; a word match (looser, `MARK_MATCH`) only as something to check.
  const changed = sources.filter((s) => s.changed.length > 0 && s.changed[0]?.byWords !== true);
  if (changed.length > 0) {
    lines.push(
      "These sentences rest on a memory that changed after they cited it. Rewrite each from what holds now, or cite it again if it still holds as written:",
      ...changed.slice(0, max).map(item),
      ...more(changed.length),
    );
  }
  const byWords = sources.filter((s) => s.changed[0]?.byWords === true);
  if (byWords.length > 0) {
    lines.push(
      "These sentences share words with a memory that changed since; they don't cite it, so it may not be their source. Check each against what holds now, and leave it as it is if it still holds:",
      ...byWords.slice(0, max).map(item),
      ...more(byWords.length),
    );
  }
  return lines;
}

const flat = (s: string): string => s.replace(/\s+/gu, " ").trim();
