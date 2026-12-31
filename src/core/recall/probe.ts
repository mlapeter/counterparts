/**
 * THE OQ4 PROBE — is the "quietly available / ignorable" framing actually
 * ignorable to a model? (CONTRACT §7, open question 4; v1 shipped the phrasing
 * as a deliberate probe and never measured it.)
 *
 * The measurement, from rows the store already keeps and nothing else:
 *
 *   `recall.decision`  — per turn, the footnote ids DELIVERED (`footnotes[].id`)
 *   `recall.credit`    — per session-ending boundary, the ids the assistant
 *                        EXPANDED through deliberate recall (`expandedIds`)
 *
 * For each session: footnotes delivered (distinct ids), and how many of those
 * the assistant expanded IN THE SAME SESSION — the one behaviour the header is
 * meant to invite or not. "Same session", not "later": the rows carry no turn
 * order across the two names, so an id expanded on turn 2 and footnoted on
 * turn 9 counts; the bias is the same on both sides of the before/after.
 * Aggregated by calendar date so a change to the header (one string,
 * `render.ts#FRAMING.footnoteHeader`) reads as a before/after on the same
 * table. No model, no prose, no ranking; ids and counts only.
 *
 * A day is MEASURED only when at least one `recall.credit` row exists for it.
 * `expandedIds` reached the credit row with the credit seam (2026-09-14); a
 * day with decision rows and no credit rows prints "-", not 0.000 — nothing
 * recorded what was expanded, so nothing is known. Zero and unknown never
 * share a glyph.
 *
 * THE HIT RATE (2026-10-09) rides the same rows: a `recall.credit` row now
 * scores the ambient showings since the session's last boundary that judged —
 * loud, footnoted and pointer, and how many of each no reply expanded or
 * quoted (`shownNotUsed` holds their ids; `probeMemoryHits`, below, reads them per
 * memory and per lane, 2026-10-10). The probe sums the lanes over the rows that carry the counts. Rows from before
 * carry none and are left out, so the line says how many boundaries it rests on.
 *
 * What this does NOT claim: causation. A session that expanded nothing may
 * have had nothing worth expanding. The probe answers "did the behaviour move
 * when the string moved", which is the question OQ4 asks, and leaves the
 * ruling to the owner.
 */

/**
 * Rows a console fetches per event name. The store's `eventLog` defaults to
 * 500, oldest first, which would silently drop the NEWEST rows — the step-1
 * side of the table — once the log grows past it (review of #104, H1). The
 * dashboard reads under the same ceiling.
 */
export const PROBE_ROW_CEILING = 20_000;

export interface ProbeRow {
  readonly name: string;
  readonly day: number;
  /** JSON as stored. Unparseable rows are counted, never thrown on. */
  readonly payload: string | null;
}

export interface ProbeSession {
  readonly session: string;
  readonly date: string | null;
  readonly turns: number;
  readonly footnotesDelivered: number;
  readonly loudDelivered: number;
  readonly expanded: number;
  /** Footnote ids delivered in this session that were also expanded in it. */
  readonly footnotesExpanded: number;
  /** `recall.credit` rows seen for this session; 0 means expansion was never recorded. */
  readonly credits: number;
}

export interface ProbeDay {
  readonly date: string;
  readonly sessions: number;
  readonly turns: number;
  readonly footnotesDelivered: number;
  readonly footnotesExpanded: number;
  readonly expanded: number;
  /** `recall.credit` rows on this date. A day with none is unmeasured. */
  readonly credits: number;
  /** footnotesExpanded / footnotesDelivered; null when nothing was delivered
   *  OR when no credit row exists for the day (unmeasured, not zero). */
  readonly ratio: number | null;
}

export interface ProbeReport {
  readonly sessions: ProbeSession[];
  readonly days: ProbeDay[];
  readonly decisions: number;
  readonly credits: number;
  readonly unparseable: number;
  /** Over MEASURED days only (at least one credit row). */
  readonly totals: {
    readonly footnotesDelivered: number;
    readonly footnotesExpanded: number;
    readonly ratio: number | null;
  };
  /** Days with decision rows and no credit row, and the footnotes they delivered. */
  readonly unmeasured: { readonly days: number; readonly footnotesDelivered: number };
  /**
   * RECALL'S HIT RATE (2026-10-09): what the boundaries that score their
   * showings say — each ambient showing scored once, at the first boundary
   * after it, as used (expanded or quoted) or not, by lane. Credit rows from
   * before carry no score and are not counted here: `boundaries` 0 is unknown,
   * not a rate of zero.
   */
  readonly hits: {
    readonly boundaries: number;
    readonly shown: { readonly loud: number; readonly footnotes: number; readonly pointers: number };
    readonly unused: { readonly loud: number; readonly footnotes: number; readonly pointers: number };
  };
}

/** A finite count off a payload, or null when the row does not carry it. */
function count(p: Record<string, unknown>, key: string): number | null {
  const v = p[key];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

interface Acc {
  session: string;
  date: string | null;
  turns: number;
  footnotes: Set<string>;
  loud: Set<string>;
  expanded: Set<string>;
  credits: number;
}

function ids(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const x of v) {
    if (typeof x === "string") out.push(x);
    else if (x !== null && typeof x === "object" && typeof (x as { id?: unknown }).id === "string") {
      out.push((x as { id: string }).id);
    }
  }
  return out;
}

export function probeOQ4(rows: readonly ProbeRow[]): ProbeReport {
  const acc = new Map<string, Acc>();
  let decisions = 0;
  let credits = 0;
  let unparseable = 0;
  let scored = 0;
  const shown = { loud: 0, footnotes: 0, pointers: 0 };
  const unused = { loud: 0, footnotes: 0, pointers: 0 };
  const get = (session: string, date: string | null): Acc => {
    let a = acc.get(session);
    if (a === undefined) {
      a = { session, date, turns: 0, footnotes: new Set(), loud: new Set(), expanded: new Set(), credits: 0 };
      acc.set(session, a);
    }
    if (a.date === null && date !== null) a.date = date;
    return a;
  };
  for (const row of rows) {
    if (row.name !== "recall.decision" && row.name !== "recall.credit") continue;
    let p: Record<string, unknown>;
    try {
      p = JSON.parse(row.payload ?? "") as Record<string, unknown>;
      if (p === null || typeof p !== "object") throw new Error("not an object");
    } catch {
      unparseable += 1;
      continue;
    }
    const session = typeof p["session"] === "string" ? p["session"] : null;
    if (session === null) {
      unparseable += 1;
      continue;
    }
    // A `drewOn` field's row (2026-10-11) is the tools', not a boundary's:
    // it expands nothing and scores no showings, so it is not a credit pass.
    if (row.name === "recall.credit" && p["source"] === "drewOn") continue;
    const date = typeof p["date"] === "string" ? p["date"] : null;
    const a = get(session, date);
    if (row.name === "recall.decision") {
      decisions += 1;
      a.turns += 1;
      for (const id of ids(p["footnotes"])) a.footnotes.add(id);
      for (const id of ids(p["surfaced"])) a.loud.add(id);
    } else {
      credits += 1;
      a.credits += 1;
      for (const id of ids(p["expandedIds"])) a.expanded.add(id);
      // A row scores its showings only when it carries all six counts.
      const lanes = [
        ["loud", "shownLoud", "unusedLoud"],
        ["footnotes", "shownFootnotes", "unusedFootnotes"],
        ["pointers", "shownPointers", "unusedPointers"],
      ] as const;
      const got = lanes.map(([, s, u]) => [count(p, s), count(p, u)] as const);
      if (got.every(([s, u]) => s !== null && u !== null)) {
        scored += 1;
        lanes.forEach(([lane], i) => {
          shown[lane] += got[i]?.[0] ?? 0;
          unused[lane] += got[i]?.[1] ?? 0;
        });
      }
    }
  }

  const sessions: ProbeSession[] = [];
  for (const a of acc.values()) {
    let hit = 0;
    for (const id of a.footnotes) if (a.expanded.has(id)) hit += 1;
    sessions.push({
      session: a.session,
      date: a.date,
      turns: a.turns,
      footnotesDelivered: a.footnotes.size,
      loudDelivered: a.loud.size,
      expanded: a.expanded.size,
      footnotesExpanded: hit,
      credits: a.credits,
    });
  }
  sessions.sort((x, y) => (x.date ?? "").localeCompare(y.date ?? "") || x.session.localeCompare(y.session));

  const byDay = new Map<string, { sessions: number; turns: number; fd: number; fe: number; ex: number; cr: number }>();
  for (const s of sessions) {
    const key = s.date ?? "undated";
    const d = byDay.get(key) ?? { sessions: 0, turns: 0, fd: 0, fe: 0, ex: 0, cr: 0 };
    d.sessions += 1;
    d.turns += s.turns;
    d.fd += s.footnotesDelivered;
    d.fe += s.footnotesExpanded;
    d.ex += s.expanded;
    d.cr += s.credits;
    byDay.set(key, d);
  }
  const days: ProbeDay[] = [...byDay.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, d]) => ({
      date,
      sessions: d.sessions,
      turns: d.turns,
      footnotesDelivered: d.fd,
      footnotesExpanded: d.fe,
      expanded: d.ex,
      credits: d.cr,
      ratio: d.fd === 0 || d.cr === 0 ? null : d.fe / d.fd,
    }));

  const measured = days.filter((d) => d.credits > 0);
  const fd = measured.reduce((n, d) => n + d.footnotesDelivered, 0);
  const fe = measured.reduce((n, d) => n + d.footnotesExpanded, 0);
  const unmeasuredDays = days.filter((d) => d.credits === 0);
  return {
    sessions,
    days,
    decisions,
    credits,
    unparseable,
    totals: { footnotesDelivered: fd, footnotesExpanded: fe, ratio: fd === 0 ? null : fe / fd },
    unmeasured: {
      days: unmeasuredDays.length,
      footnotesDelivered: unmeasuredDays.reduce((n, d) => n + d.footnotesDelivered, 0),
    },
    hits: { boundaries: scored, shown, unused },
  };
}

/** The table a console prints. One line per day, then the totals over measured days. */
export function renderProbe(report: ProbeReport): string[] {
  const lines: string[] = [];
  lines.push("OQ4 probe — footnotes delivered vs. later expanded, by calendar date");
  lines.push(`rows: ${report.decisions} recall.decision, ${report.credits} recall.credit, ${report.unparseable} unparseable`);
  lines.push("");
  lines.push("date        sessions  turns  footnotes  expanded-footnotes  expanded-total  credits  ratio");
  for (const d of report.days) {
    lines.push(
      `${d.date.padEnd(11)} ${String(d.sessions).padStart(8)}  ${String(d.turns).padStart(5)}  ${String(d.footnotesDelivered).padStart(9)}  ${String(d.footnotesExpanded).padStart(18)}  ${String(d.expanded).padStart(14)}  ${String(d.credits).padStart(7)}  ${d.ratio === null ? "   -" : d.ratio.toFixed(3)}`,
    );
  }
  lines.push("");
  const t = report.totals;
  lines.push(
    `measured: ${t.footnotesDelivered} footnotes delivered, ${t.footnotesExpanded} expanded in the same session${t.ratio === null ? "" : ` (${(t.ratio * 100).toFixed(1)}%)`}`,
  );
  if (report.unmeasured.days > 0) {
    lines.push(
      `unmeasured: ${report.unmeasured.days} day(s) with no recall.credit row, ${report.unmeasured.footnotesDelivered} footnotes delivered — "-" is unknown, not zero`,
    );
  }
  lines.push("");
  const h = report.hits;
  if (h.boundaries === 0) {
    lines.push("hit rate: - (no recall.credit row scores what recall showed yet)");
  } else {
    const lane = (name: string, s: number, u: number): string =>
      `${name} ${s - u} of ${s} used${s === 0 ? "" : ` (${(((s - u) / s) * 100).toFixed(1)}%)`}`;
    lines.push(
      `hit rate, over ${h.boundaries} boundar${h.boundaries === 1 ? "y" : "ies"} that scored what recall showed: ${[
        lane("loud", h.shown.loud, h.unused.loud),
        lane("footnotes", h.shown.footnotes, h.unused.footnotes),
        lane("pointers", h.shown.pointers, h.unused.pointers),
      ].join(", ")}`,
    );
  }
  return lines;
}

/** The lane a showing came through, as the `recall.decision` row records it. */
export type ShowingLane = "loud" | "footnotes" | "pointers";

type LaneCounts = Record<ShowingLane, { sessions: number; ignored: number }>;

/** One memory's score: the scored sessions that showed it, and in how many of
 *  those no reply expanded or quoted it. */
export interface MemoryHit {
  readonly id: string;
  readonly sessions: number;
  readonly ignored: number;
  readonly byLane: Readonly<LaneCounts>;
}

export interface MemoryHitReport {
  /** Most ignored first, then by id. */
  readonly memories: MemoryHit[];
  /** The same counts summed by lane, over every memory. */
  readonly byLane: Readonly<LaneCounts>;
  /** Sessions that showed something: counted; left out because no credit row
   *  scored them; left out because a row's id list was cut at its cap (its
   *  misses are not all named). */
  readonly sessions: { readonly scored: number; readonly unscored: number; readonly truncated: number };
  /** Showings in counted sessions after the session's last judged turn (no
   *  boundary has read their reply yet): left out, counted. */
  readonly unjudgedShowings: number;
}

/**
 * RECALL'S HIT RATE PER MEMORY AND PER LANE (Hawkins 2a, 2026-10-10): the
 * per-memory read the credit row's `shownNotUsed` was written for (2026-10-09).
 * Pure, over the same rows `probeOQ4` takes. Nothing reads it to act.
 *
 * Decided by b2+f8 (Mike asked 2026-10-10), lightly held: ignoring is measured
 * first and has no effect on strength; if anything acts on it later it lowers
 * how readily a memory surfaces (habituation), not its strength. Decide after
 * the ~10-14 check-in.
 *
 * The unit is a memory in a session. `recall.decision` rows say what was shown
 * and through which lane (`surfaced` is loud; a footnote with `via: "link"` is
 * a quiet pointer); the lane kept is the last showing's, as the gate state the
 * credit pass scores keeps it. The session's `recall.credit` rows say which of
 * those no reply expanded or quoted (`shownNotUsed`). Listed on any of the
 * session's boundaries is ignored in that session, even when a later reply
 * opened it: the score is of the reply it was shown for.
 *
 * A session counts only when one of its credit rows carries the list and none
 * cut it short (`shownNotUsedTotal` above the list's length). Leaving a session
 * out says unknown; counting it would turn an unnamed miss into a hit.
 *
 * The same holds inside a counted session (review of #373): a boundary scores
 * the showings up to its `judgedThrough`, and one that read no reply does not
 * move it. A showing whose turn is past the session's highest `judgedThrough`
 * (the reply not read yet, the session still open, a host that closed without
 * a boundary) was never scored, so it is left out and counted
 * (`unjudgedShowings`); a session none of whose showings were scored is
 * unscored. Not caught: a showing the gate state lost before a boundary
 * scored it (its record cap, a reset) reads as a hit.
 */
export function probeMemoryHits(rows: readonly ProbeRow[]): MemoryHitReport {
  const shownIn = new Map<string, Map<string, { lane: ShowingLane; turn: number | null }>>();
  const missedIn = new Map<string, Set<string>>();
  const judgedIn = new Map<string, number>();
  const truncated = new Set<string>();
  for (const row of rows) {
    if (row.name !== "recall.decision" && row.name !== "recall.credit") continue;
    let p: Record<string, unknown>;
    try {
      p = JSON.parse(row.payload ?? "") as Record<string, unknown>;
    } catch {
      continue;
    }
    if (p === null || typeof p !== "object") continue;
    const session = typeof p["session"] === "string" ? p["session"] : null;
    if (session === null) continue;
    if (row.name === "recall.decision") {
      let lanes = shownIn.get(session);
      if (lanes === undefined) {
        lanes = new Map();
        shownIn.set(session, lanes);
      }
      const turn = count(p, "turn");
      for (const id of ids(p["surfaced"])) lanes.set(id, { lane: "loud", turn });
      const foot = p["footnotes"];
      if (Array.isArray(foot)) {
        for (const f of foot) {
          if (typeof f === "string") lanes.set(f, { lane: "footnotes", turn });
          else if (f !== null && typeof f === "object" && typeof (f as { id?: unknown }).id === "string") {
            const e = f as { id: string; via?: unknown };
            lanes.set(e.id, { lane: e.via === "link" ? "pointers" : "footnotes", turn });
          }
        }
      }
      continue;
    }
    if (!Array.isArray(p["shownNotUsed"])) continue;
    const listed = ids(p["shownNotUsed"]);
    const total = count(p, "shownNotUsedTotal");
    if (total !== null && total > listed.length) truncated.add(session);
    const through = count(p, "judgedThrough");
    if (through !== null) judgedIn.set(session, Math.max(judgedIn.get(session) ?? 0, through));
    let missed = missedIn.get(session);
    if (missed === undefined) {
      missed = new Set();
      missedIn.set(session, missed);
    }
    for (const id of listed) missed.add(id);
  }

  const zero = (): LaneCounts => ({
    loud: { sessions: 0, ignored: 0 },
    footnotes: { sessions: 0, ignored: 0 },
    pointers: { sessions: 0, ignored: 0 },
  });
  const per = new Map<string, { sessions: number; ignored: number; byLane: LaneCounts }>();
  const byLane = zero();
  let scored = 0;
  let unscored = 0;
  let cut = 0;
  let unjudgedShowings = 0;
  for (const [session, lanes] of shownIn) {
    const missed = missedIn.get(session);
    if (missed === undefined) {
      unscored += 1;
      continue;
    }
    if (truncated.has(session)) {
      cut += 1;
      continue;
    }
    const through = judgedIn.get(session) ?? 0;
    const judged = [...lanes].filter(([, s]) => s.turn !== null && s.turn <= through);
    if (judged.length === 0) {
      unscored += 1;
      continue;
    }
    scored += 1;
    unjudgedShowings += lanes.size - judged.length;
    for (const [id, { lane }] of judged) {
      let m = per.get(id);
      if (m === undefined) {
        m = { sessions: 0, ignored: 0, byLane: zero() };
        per.set(id, m);
      }
      const miss = missed.has(id) ? 1 : 0;
      m.sessions += 1;
      m.ignored += miss;
      m.byLane[lane].sessions += 1;
      m.byLane[lane].ignored += miss;
      byLane[lane].sessions += 1;
      byLane[lane].ignored += miss;
    }
  }
  const memories: MemoryHit[] = [...per.entries()]
    .map(([id, m]) => ({ id, ...m }))
    .sort((a, b) => b.ignored - a.ignored || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { memories, byLane, sessions: { scored, unscored, truncated: cut }, unjudgedShowings };
}

// ── ratings (2026-10-14; Mike's call; counted as use since 2026-10-19, an experiment) ──

/** The lanes a rating is filed under (`rated.ts#RatedLane`), in print order.
 *  `beliefs` (lane E, 2026-10-22): the beliefs slot's lines, filed apart so
 *  they never count as a footnote or an open; their showings are on the
 *  decision rows (`beliefs.shown`), so here only what was rated is seen. */
const RATING_LANES = ["loud", "footnotes", "pointers", "asked", "opened", "beliefs"] as const;
type RatingLane = (typeof RATING_LANES)[number];
type Scores = [number, number, number, number];

export interface RatingLaneStats {
  /** Memories shown in a session through this lane (one per memory per session). */
  readonly shown: number;
  /** Of those, how many the session rated (its last score counts). */
  readonly rated: number;
  /** rated / shown; null when nothing was shown. */
  readonly coverage: number | null;
  /** How many rated 0, 1, 2 and 3. */
  readonly scores: Readonly<Scores>;
  /** Rated memories also named in `drewOn` at that boundary, and how many of those scored 2 or 3. */
  readonly drewOn: { readonly rated: number; readonly high: number };
  /**
   * FR2 part A (2026-12-15): of the rated, how many said the line alone was
   * enough (`yes`) or not (`no`), by score 0–3. Unknown is the rest — rated
   * minus yes minus no: a rating sent without it, every row from before it,
   * and every rolled day summarized before it (`lineEnoughOf`).
   */
  readonly lineEnough: { readonly yes: Readonly<Scores>; readonly no: Readonly<Scores> };
}

/** A lane's line-enough counts, read tolerantly: a report rolled before FR2 has none, and reads all unknown. */
export function lineEnoughOf(l: RatingLaneStats): { yes: number; no: number; unknown: number } {
  const sum = (x: unknown): number => (Array.isArray(x) ? x.reduce((n: number, v) => n + (typeof v === "number" && Number.isFinite(v) ? v : 0), 0) : 0);
  const e = (l as { lineEnough?: { yes?: unknown; no?: unknown } }).lineEnough;
  const yes = sum(e?.yes);
  const no = sum(e?.no);
  return { yes, no, unknown: Math.max(0, l.rated - yes - no) };
}

export interface RatingDay {
  readonly date: string;
  readonly sessions: number;
  readonly lanes: Readonly<Record<RatingLane, RatingLaneStats>>;
}

export interface RatingReport {
  /** `recall.rated` rows read, and rows of the four names that would not parse. */
  readonly rows: number;
  readonly unparseable: number;
  /** By the session's calendar date ("undated" when no row said one). */
  readonly days: RatingDay[];
  readonly totals: Readonly<Record<RatingLane, RatingLaneStats>>;
  /** Ids named in `drewOn` at a rating boundary and not rated there. */
  readonly drewOnUnrated: number;
  /**
   * Agreement with the credit pass's used / shown-not-used score (2026-10-09),
   * over ambient showings a credit row judged and the session rated: scores by
   * used and by ignored, and how many agree (used and 2–3, or ignored and 0–1).
   */
  readonly usage: { readonly used: Readonly<Scores>; readonly ignored: Readonly<Scores>; readonly agree: number; readonly of: number };
  /** What the rows themselves recorded at each ask: ambient showings since the
   *  session's previous rating, and how many of those were rated. */
  readonly boundaries: { readonly shown: number; readonly rated: number };
  /** Sessions left out because they come before ratings began (no rating row, dated
   *  before the first one, or undated). */
  readonly before: number;
}

function parsePayload(row: ProbeRow): Record<string, unknown> | null {
  try {
    const p = JSON.parse(row.payload ?? "") as unknown;
    return p !== null && typeof p === "object" && !Array.isArray(p) ? (p as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function into<T>(m: Map<string, T>, k: string, make: () => T): T {
  let v = m.get(k);
  if (v === undefined) {
    v = make();
    m.set(k, v);
  }
  return v;
}

/** The sum of an object's finite numbers (a lane-count object), 0 otherwise. */
function laneSum(v: unknown): number {
  if (v === null || typeof v !== "object") return 0;
  let t = 0;
  for (const x of Object.values(v as Record<string, unknown>)) if (typeof x === "number" && Number.isFinite(x)) t += x;
  return t;
}

/**
 * THE RATINGS READER (2026-10-14; Mike's call, lightly held; the scores count
 * as use since 2026-10-19, an experiment — `rated.ts`):
 * per calendar date and per lane, what sessions were shown, how much of it
 * they rated, the score distribution, and how the scores sit beside the two
 * other signals — `drewOn` (expected 2–3) and the credit pass's used /
 * shown-not-used. Pure, over the store's rows; this reader acts on nothing.
 *
 * Rows read: `recall.rated` (the ratings), `recall.decision` (the ambient
 * showings, by lane), `mcp.recall` (a question's answer is `asked`, an
 * address's is `opened`) and `recall.credit` (the used score, as
 * `probeMemoryHits` reads it). The unit is a memory in a session, its lane by
 * the core's precedence: ambient first, then asked, then opened. A memory
 * rated in a lane no row here showed (a `remember` result's neighbours, which
 * only the server's own seen set holds) is counted shown in the lane its
 * rating names. A session's last score for a memory counts.
 */
export function probeRatings(rows: readonly ProbeRow[]): RatingReport {
  type Unit = { lane: RatingLane; turn: number | null };
  type Score = { score: number; lane: RatingLane; drewOn: boolean; lineEnough?: boolean };
  const shownIn = new Map<string, Map<string, Unit>>();
  const askedIn = new Map<string, Set<string>>();
  const openedIn = new Map<string, Set<string>>();
  const dateOf = new Map<string, string>();
  const scoreIn = new Map<string, Map<string, Score>>();
  const missedIn = new Map<string, Set<string>>();
  const judgedIn = new Map<string, number>();
  const truncated = new Set<string>();
  let ratedRows = 0;
  let unparseable = 0;
  let drewOnUnrated = 0;
  /** The calendar date of the earliest rating row: before it, ratings did not exist. */
  let firstRated: string | null = null;
  let before = 0;
  const boundaries = { shown: 0, rated: 0 };
  for (const row of rows) {
    if (row.name !== "recall.rated" && row.name !== "recall.decision" && row.name !== "recall.credit" && row.name !== "mcp.recall") continue;
    const p = parsePayload(row);
    if (p === null) {
      unparseable += 1;
      continue;
    }
    const session = typeof p["session"] === "string" ? p["session"] : null;
    if (session === null) continue;
    const date = typeof p["date"] === "string" ? p["date"] : null;
    if (date !== null && !dateOf.has(session)) dateOf.set(session, date);
    if (row.name === "recall.decision") {
      const lanes = into(shownIn, session, () => new Map<string, Unit>());
      const turn = count(p, "turn");
      for (const id of ids(p["surfaced"])) lanes.set(id, { lane: "loud", turn });
      const foot = p["footnotes"];
      if (Array.isArray(foot)) {
        for (const f of foot) {
          if (typeof f === "string") lanes.set(f, { lane: "footnotes", turn });
          else if (f !== null && typeof f === "object" && typeof (f as { id?: unknown }).id === "string") {
            const e = f as { id: string; via?: unknown };
            lanes.set(e.id, { lane: e.via === "link" ? "pointers" : "footnotes", turn });
          }
        }
      }
    } else if (row.name === "mcp.recall") {
      const to = p["path"] === "question" ? askedIn : p["path"] === "handle" ? openedIn : null;
      if (to === null) continue;
      const set = into(to, session, () => new Set<string>());
      for (const id of ids(p["ids"])) set.add(id);
    } else if (row.name === "recall.credit") {
      if (p["source"] === "drewOn" || !Array.isArray(p["shownNotUsed"])) continue;
      const listed = ids(p["shownNotUsed"]);
      const total = count(p, "shownNotUsedTotal");
      if (total !== null && total > listed.length) truncated.add(session);
      const through = count(p, "judgedThrough");
      if (through !== null) judgedIn.set(session, Math.max(judgedIn.get(session) ?? 0, through));
      const missed = into(missedIn, session, () => new Set<string>());
      for (const id of listed) missed.add(id);
    } else {
      ratedRows += 1;
      if (date !== null && (firstRated === null || date < firstRated)) firstRated = date;
      const scores = into(scoreIn, session, () => new Map<string, Score>());
      const list = p["ratings"];
      if (Array.isArray(list)) {
        for (const r of list) {
          if (r === null || typeof r !== "object") continue;
          const e = r as { id?: unknown; score?: unknown; lane?: unknown; drewOn?: unknown; lineEnough?: unknown };
          if (typeof e.id !== "string" || typeof e.score !== "number" || !Number.isInteger(e.score) || e.score < 0 || e.score > 3) continue;
          const lane = (RATING_LANES as readonly unknown[]).includes(e.lane) ? (e.lane as RatingLane) : "opened";
          // A row from before FR2 part A has no `lineEnough`: unknown.
          scores.set(e.id, { score: e.score, lane, drewOn: e.drewOn === true, ...(typeof e.lineEnough === "boolean" ? { lineEnough: e.lineEnough } : {}) });
        }
      }
      const unratedDrew = p["drewOnUnrated"];
      if (Array.isArray(unratedDrew)) drewOnUnrated += unratedDrew.length;
      const cov = p["coverage"];
      if (cov !== null && typeof cov === "object") {
        boundaries.shown += laneSum((cov as Record<string, unknown>)["shown"]);
        boundaries.rated += laneSum((cov as Record<string, unknown>)["rated"]);
      }
    }
  }

  type Mut = { shown: number; rated: number; scores: Scores; drewOn: { rated: number; high: number }; lineEnough: { yes: Scores; no: Scores } };
  const zeroLanes = (): Record<RatingLane, Mut> =>
    Object.fromEntries(
      RATING_LANES.map((l) => [l, { shown: 0, rated: 0, scores: [0, 0, 0, 0], drewOn: { rated: 0, high: 0 }, lineEnough: { yes: [0, 0, 0, 0], no: [0, 0, 0, 0] } }]),
    ) as Record<RatingLane, Mut>;
  const byDay = new Map<string, { sessions: number; lanes: Record<RatingLane, Mut> }>();
  const totals = zeroLanes();
  const usage = { used: [0, 0, 0, 0] as Scores, ignored: [0, 0, 0, 0] as Scores, agree: 0, of: 0 };
  const sessions = new Set<string>([...shownIn.keys(), ...askedIn.keys(), ...openedIn.keys(), ...scoreIn.keys()]);
  for (const session of sessions) {
    // FROM WHEN RATINGS BEGAN (review of #492): a session with no rating row
    // counts only when it is dated on or after the first rating row's date;
    // one from before could not have rated, and would drag coverage to zero.
    const sessionDate = dateOf.get(session);
    if (!scoreIn.has(session) && (firstRated === null || sessionDate === undefined || sessionDate < firstRated)) {
      before += 1;
      continue;
    }
    const units = new Map<string, Unit>(shownIn.get(session) ?? []);
    for (const id of askedIn.get(session) ?? []) if (!units.has(id)) units.set(id, { lane: "asked", turn: null });
    for (const id of openedIn.get(session) ?? []) if (!units.has(id)) units.set(id, { lane: "opened", turn: null });
    const scores = scoreIn.get(session) ?? new Map<string, Score>();
    for (const [id, s] of scores) if (!units.has(id)) units.set(id, { lane: s.lane, turn: null });
    const day = into(byDay, dateOf.get(session) ?? "undated", () => ({ sessions: 0, lanes: zeroLanes() }));
    day.sessions += 1;
    const missed = truncated.has(session) ? undefined : missedIn.get(session);
    const through = judgedIn.get(session) ?? 0;
    for (const [id, u] of units) {
      const s = scores.get(id);
      for (const lanes of [day.lanes, totals]) {
        const l = lanes[u.lane];
        l.shown += 1;
        if (s === undefined) continue;
        l.rated += 1;
        l.scores[s.score] = (l.scores[s.score] ?? 0) + 1;
        if (s.drewOn) {
          l.drewOn.rated += 1;
          if (s.score >= 2) l.drewOn.high += 1;
        }
        if (s.lineEnough !== undefined) {
          const side = s.lineEnough ? l.lineEnough.yes : l.lineEnough.no;
          side[s.score] = (side[s.score] ?? 0) + 1;
        }
      }
      // The used score: only an ambient showing a credit row judged.
      if (s === undefined || missed === undefined || u.turn === null || u.turn > through) continue;
      if (u.lane !== "loud" && u.lane !== "footnotes" && u.lane !== "pointers") continue;
      const ignored = missed.has(id);
      const into4 = ignored ? usage.ignored : usage.used;
      into4[s.score] = (into4[s.score] ?? 0) + 1;
      usage.of += 1;
      if ((ignored && s.score <= 1) || (!ignored && s.score >= 2)) usage.agree += 1;
    }
  }
  const freeze = (lanes: Record<RatingLane, Mut>): Record<RatingLane, RatingLaneStats> =>
    Object.fromEntries(
      RATING_LANES.map((l) => {
        const m = lanes[l];
        // Loud lines show no id and are not asked for: no coverage, only what was rated.
        const coverage = l === "loud" || m.shown === 0 ? null : m.rated / m.shown;
        const stats: RatingLaneStats = { shown: m.shown, rated: m.rated, coverage, scores: m.scores, drewOn: m.drewOn, lineEnough: m.lineEnough };
        return [l, stats];
      }),
    ) as Record<RatingLane, RatingLaneStats>;
  const days: RatingDay[] = [...byDay.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, d]) => ({ date, sessions: d.sessions, lanes: freeze(d.lanes) }));
  return { rows: ratedRows, unparseable, days, totals: freeze(totals), drewOnUnrated, usage, boundaries, before };
}

/** The ratings table a console prints: one line per date per lane that showed something, then the agreements. */
export function renderRatings(report: RatingReport): string[] {
  const lines: string[] = [];
  lines.push("Ratings — what sessions scored of what they were shown, 0–3 (counted as use since 2026-10-19), by calendar date and lane");
  if (report.rows === 0) {
    lines.push("ratings: - (no recall.rated row yet)");
    return lines;
  }
  const pct = (v: number | null): string => (v === null ? "     -" : `${(v * 100).toFixed(1).padStart(5)}%`);
  const enough = (l: RatingLaneStats): string => {
    const e = lineEnoughOf(l);
    return `${e.yes}/${e.no}/${e.unknown}`;
  };
  const line = (date: string, lane: string, l: RatingLaneStats): string =>
    `${date.padEnd(11)} ${lane.padEnd(9)} ${String(l.shown).padStart(5)}  ${String(l.rated).padStart(5)}  ${pct(l.coverage)}  ${l.scores.map((n) => String(n).padStart(4)).join("")}  ${String(l.drewOn.rated).padStart(6)}  ${enough(l).padStart(11)}`;
  lines.push(
    `rows: ${report.rows} recall.rated${report.unparseable > 0 ? `, ${report.unparseable} unparseable` : ""}${report.before > 0 ? `; ${report.before} session(s) from before ratings began left out` : ""}`,
  );
  lines.push("");
  lines.push("date        lane      shown  rated  covered    0   1   2   3  drewOn  line y/n/?");
  for (const d of report.days) {
    for (const lane of RATING_LANES) {
      const l = d.lanes[lane];
      if (l.shown > 0) lines.push(line(d.date, lane, l));
    }
  }
  lines.push("");
  for (const lane of RATING_LANES) {
    const l = report.totals[lane];
    if (l.shown > 0) lines.push(line("total", lane, l));
  }
  lines.push("");
  const drew = RATING_LANES.reduce(
    (a, l) => ({ rated: a.rated + report.totals[l].drewOn.rated, high: a.high + report.totals[l].drewOn.high }),
    { rated: 0, high: 0 },
  );
  lines.push(
    `drewOn: ${drew.rated} rated, ${drew.high} of them 2–3${drew.rated === 0 ? "" : ` (${((drew.high / drew.rated) * 100).toFixed(1)}%)`}; ${report.drewOnUnrated} named and not rated`,
  );
  const u = report.usage;
  lines.push(
    u.of === 0
      ? "used vs rated: - (no rated showing a credit row judged)"
      : `used vs rated, over ${u.of} judged showings: used scored [${u.used.join(", ")}], ignored scored [${u.ignored.join(", ")}]; agree ${u.agree} (${((u.agree / u.of) * 100).toFixed(1)}%: used and 2–3, or ignored and 0–1)`,
  );
  // FR2 part A (2026-12-15): "the line alone was enough", by lane and score; unknown before it.
  for (const lane of RATING_LANES) {
    const l = report.totals[lane];
    const e = lineEnoughOf(l);
    if (e.yes + e.no === 0) continue;
    const le = (l as { lineEnough?: { yes?: readonly number[]; no?: readonly number[] } }).lineEnough;
    lines.push(
      `line alone enough, ${lane}: yes ${e.yes} (by score 0/1/2/3 ${(le?.yes ?? []).join("/")}), no ${e.no} (${(le?.no ?? []).join("/")}), unknown ${e.unknown}`,
    );
  }
  const b = report.boundaries;
  lines.push(
    `at the asks: ${b.rated} of ${b.shown} ambient showings since each session's last rating were rated${b.shown === 0 ? "" : ` (${((b.rated / b.shown) * 100).toFixed(1)}%)`}`,
  );
  return lines;
}

// ── merging (FD1 step 2, 2026-11-07): rolled days plus the live rows ─────────
//
// The per-turn rows go after 30 lived days (`store/operational.ts`
// `SHORT_RETENTION_NAMES`); before they go, each lived day's rows are read by
// `probeOQ4` and `probeRatings` and the two reports are kept in that day's
// `events.rolled` row (`core/event-rollup.ts`). The console reads those beside
// the report over the rows still held, merged here: counts are summed by
// calendar date and lane, and every ratio is recomputed from the sums. The
// per-session rows of the report are not kept (the summary's own `sessions`
// keeps only the session refs, for "sessions seen"; a per-session table of
// footnotes and expansions is more than the summary carries). APPROXIMATE in one
// place, said so: a session whose rows straddle a rolled lived day and a held
// one is counted on both sides, and a footnote expanded across that line is
// not matched to its expansion.

/** Several OQ4 reports as one; `sessions` holds only the held rows' sessions. */
export function mergeProbe(reports: readonly ProbeReport[]): ProbeReport {
  const byDay = new Map<string, { sessions: number; turns: number; fd: number; fe: number; ex: number; cr: number }>();
  let decisions = 0;
  let credits = 0;
  let unparseable = 0;
  let boundaries = 0;
  const shown = { loud: 0, footnotes: 0, pointers: 0 };
  const unused = { loud: 0, footnotes: 0, pointers: 0 };
  const sessions: ProbeSession[] = [];
  for (const r of reports) {
    decisions += r.decisions;
    credits += r.credits;
    unparseable += r.unparseable;
    sessions.push(...(r.sessions ?? []));
    boundaries += r.hits.boundaries;
    for (const lane of ["loud", "footnotes", "pointers"] as const) {
      shown[lane] += r.hits.shown[lane];
      unused[lane] += r.hits.unused[lane];
    }
    for (const d of r.days) {
      const m = byDay.get(d.date) ?? { sessions: 0, turns: 0, fd: 0, fe: 0, ex: 0, cr: 0 };
      m.sessions += d.sessions;
      m.turns += d.turns;
      m.fd += d.footnotesDelivered;
      m.fe += d.footnotesExpanded;
      m.ex += d.expanded;
      m.cr += d.credits;
      byDay.set(d.date, m);
    }
  }
  const days: ProbeDay[] = [...byDay.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, d]) => ({
      date,
      sessions: d.sessions,
      turns: d.turns,
      footnotesDelivered: d.fd,
      footnotesExpanded: d.fe,
      expanded: d.ex,
      credits: d.cr,
      ratio: d.fd === 0 || d.cr === 0 ? null : d.fe / d.fd,
    }));
  const measured = days.filter((d) => d.credits > 0);
  const fd = measured.reduce((n, d) => n + d.footnotesDelivered, 0);
  const fe = measured.reduce((n, d) => n + d.footnotesExpanded, 0);
  const unmeasuredDays = days.filter((d) => d.credits === 0);
  return {
    sessions,
    days,
    decisions,
    credits,
    unparseable,
    totals: { footnotesDelivered: fd, footnotesExpanded: fe, ratio: fd === 0 ? null : fe / fd },
    unmeasured: { days: unmeasuredDays.length, footnotesDelivered: unmeasuredDays.reduce((n, d) => n + d.footnotesDelivered, 0) },
    hits: { boundaries, shown, unused },
  };
}

/** Several ratings reports as one: every count summed, coverage recomputed. */
export function mergeRatings(reports: readonly RatingReport[]): RatingReport {
  type Mut = { shown: number; rated: number; scores: Scores; drewOn: { rated: number; high: number }; lineEnough: { yes: Scores; no: Scores } };
  const zeroLanes = (): Record<RatingLane, Mut> =>
    Object.fromEntries(
      RATING_LANES.map((l) => [l, { shown: 0, rated: 0, scores: [0, 0, 0, 0], drewOn: { rated: 0, high: 0 }, lineEnough: { yes: [0, 0, 0, 0], no: [0, 0, 0, 0] } }]),
    ) as Record<RatingLane, Mut>;
  const add = (into: Record<RatingLane, Mut>, from: Readonly<Record<string, RatingLaneStats>> | undefined): void => {
    for (const l of RATING_LANES) {
      const f = from?.[l];
      if (f === undefined) continue;
      const m = into[l];
      m.shown += f.shown;
      m.rated += f.rated;
      for (let i = 0; i < 4; i++) m.scores[i] = (m.scores[i] ?? 0) + (f.scores[i] ?? 0);
      m.drewOn.rated += f.drewOn.rated;
      m.drewOn.high += f.drewOn.high;
      // A day rolled before FR2 part A has no `lineEnough`: it adds nothing, and its ratings read unknown.
      const le = (f as { lineEnough?: { yes?: unknown; no?: unknown } }).lineEnough;
      for (const k of ["yes", "no"] as const) {
        const from = le?.[k];
        if (!Array.isArray(from)) continue;
        for (let i = 0; i < 4; i++) {
          const v: unknown = from[i];
          if (typeof v === "number" && Number.isFinite(v)) m.lineEnough[k][i] = (m.lineEnough[k][i] ?? 0) + v;
        }
      }
    }
  };
  const freeze = (lanes: Record<RatingLane, Mut>): Record<RatingLane, RatingLaneStats> =>
    Object.fromEntries(
      RATING_LANES.map((l) => {
        const m = lanes[l];
        const coverage = l === "loud" || m.shown === 0 ? null : m.rated / m.shown;
        const stats: RatingLaneStats = { shown: m.shown, rated: m.rated, coverage, scores: m.scores, drewOn: m.drewOn, lineEnough: m.lineEnough };
        return [l, stats];
      }),
    ) as Record<RatingLane, RatingLaneStats>;
  const byDay = new Map<string, { sessions: number; lanes: Record<RatingLane, Mut> }>();
  const totals = zeroLanes();
  const usage = { used: [0, 0, 0, 0] as Scores, ignored: [0, 0, 0, 0] as Scores, agree: 0, of: 0 };
  const boundaries = { shown: 0, rated: 0 };
  let rows = 0;
  let unparseable = 0;
  let drewOnUnrated = 0;
  let before = 0;
  for (const r of reports) {
    rows += r.rows;
    unparseable += r.unparseable;
    drewOnUnrated += r.drewOnUnrated;
    before += r.before;
    boundaries.shown += r.boundaries.shown;
    boundaries.rated += r.boundaries.rated;
    usage.agree += r.usage.agree;
    usage.of += r.usage.of;
    for (let i = 0; i < 4; i++) {
      usage.used[i] = (usage.used[i] ?? 0) + (r.usage.used[i] ?? 0);
      usage.ignored[i] = (usage.ignored[i] ?? 0) + (r.usage.ignored[i] ?? 0);
    }
    add(totals, r.totals);
    for (const d of r.days) {
      const m = into(byDay, d.date, () => ({ sessions: 0, lanes: zeroLanes() }));
      m.sessions += d.sessions;
      add(m.lanes, d.lanes);
    }
  }
  const days: RatingDay[] = [...byDay.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, d]) => ({ date, sessions: d.sessions, lanes: freeze(d.lanes) }));
  return { rows, unparseable, days, totals: freeze(totals), drewOnUnrated, usage, boundaries, before };
}

// ── by arm (2026-11-30; session arms, `arms.ts`) ──

/** One arm's side of a change: the OQ4 numbers over its sessions alone. */
export interface ArmSide {
  readonly arm: string;
  /** Sessions whose decision rows put them on this arm: the n. */
  readonly sessions: number;
  /** Every footnote this arm's sessions were handed (distinct per session). */
  readonly footnotesDelivered: number;
  /** Expanded in the same session, over measured days only (a credit row on
   *  the day), as the main table counts it; `ratio` is over those days too. */
  readonly footnotesExpanded: number;
  readonly ratio: number | null;
  /** Footnoted showings the boundaries scored, and how many a reply used. */
  readonly hit: { readonly shown: number; readonly used: number };
  /** Footnote-lane ratings: how many 0, 1, 2 and 3. */
  readonly ratings: readonly [number, number, number, number];
}

export interface ByArmReport {
  readonly change: string;
  /** "old" first, then "new", then anything else a row named; only arms some row named. */
  readonly arms: ArmSide[];
  /** Sessions with decision rows that carry no arm for this change (before the arm, or not opted in). */
  readonly unarmed: number;
  /** Sessions whose rows named two arms for the change (should not happen): left out. */
  readonly mixed: number;
  /** Counted sessions with some decision rows that carry no arm (opted in, or the arm
   *  ended, mid-session): counted on their arm whole, and said. */
  readonly partial: number;
}

/**
 * THE PROBE BY ARM: each session's arm for `change` read off its
 * `recall.decision` rows (`arms`), then the OQ4 report and the ratings report
 * over that arm's sessions' rows alone — the decision, credit, rated and
 * lookup rows joined by session. Held rows only: a day the sweep rolled up
 * kept no per-session arms (`SHORT_RETENTION_DAYS`, 30 lived days, outlasts an
 * arm's two weeks). Pure, like the rest of this file.
 */
export function probeByArm(rows: readonly ProbeRow[], change: string): ByArmReport {
  const armOf = new Map<string, string | null>();
  const decided = new Set<string>();
  const someUnarmed = new Set<string>();
  for (const row of rows) {
    if (row.name !== "recall.decision") continue;
    const p = parsePayload(row);
    const session = p !== null && typeof p["session"] === "string" ? p["session"] : null;
    if (p === null || session === null) continue;
    decided.add(session);
    const arms = p["arms"];
    const a = arms !== null && typeof arms === "object" && !Array.isArray(arms) ? (arms as Record<string, unknown>)[change] : undefined;
    if (typeof a !== "string") {
      someUnarmed.add(session);
      continue;
    }
    const had = armOf.get(session);
    armOf.set(session, had === undefined || had === a ? a : null);
  }
  const mixed = [...armOf.values()].filter((a) => a === null).length;
  const unarmed = [...decided].filter((s) => !armOf.has(s)).length;
  const names = [...new Set([...armOf.values()].filter((a): a is string => a !== null))].sort(
    (x, y) => (x === "old" ? -1 : y === "old" ? 1 : x === "new" ? -1 : y === "new" ? 1 : x.localeCompare(y)),
  );
  const sessionOf = (row: ProbeRow): string | null => {
    const p = parsePayload(row);
    return p !== null && typeof p["session"] === "string" ? p["session"] : null;
  };
  const arms: ArmSide[] = names.map((name) => {
    const ours = new Set([...armOf].filter(([, a]) => a === name).map(([s]) => s));
    const mine = rows.filter((r) => {
      const s = sessionOf(r);
      return s !== null && ours.has(s);
    });
    const oq4 = probeOQ4(mine);
    const rated = probeRatings(mine).totals.footnotes.scores;
    return {
      arm: name,
      sessions: ours.size,
      footnotesDelivered: oq4.sessions.reduce((n, x) => n + x.footnotesDelivered, 0),
      footnotesExpanded: oq4.totals.footnotesExpanded,
      ratio: oq4.totals.ratio,
      hit: { shown: oq4.hits.shown.footnotes, used: oq4.hits.shown.footnotes - oq4.hits.unused.footnotes },
      ratings: [rated[0], rated[1], rated[2], rated[3]],
    };
  });
  const partial = [...armOf].filter(([s, a]) => a !== null && someUnarmed.has(s)).length;
  return { change, arms, unarmed, mixed, partial };
}

/** The by-arm table a console prints; nothing at all when no row named an arm for the change. */
export function renderByArm(report: ByArmReport): string[] {
  if (report.arms.length === 0) return [];
  const pct = (n: number, of: number): string => (of === 0 ? "     -" : `${((n / of) * 100).toFixed(1)}%`.padStart(6));
  const lines: string[] = [];
  lines.push(`by arm — ${report.change} (session arms; held rows only)`);
  lines.push("arm   sessions  footnotes  expanded  expanded%  hit(used/shown)  ratings 0/1/2/3   (expanded% over measured days, as above)");
  for (const a of report.arms) {
    lines.push(
      `${a.arm.padEnd(5)} ${String(a.sessions).padStart(8)}  ${String(a.footnotesDelivered).padStart(9)}  ${String(a.footnotesExpanded).padStart(8)}  ${a.ratio === null ? "        -" : `${(a.ratio * 100).toFixed(1)}%`.padStart(9)}  ${`${String(a.hit.used)}/${String(a.hit.shown)} ${pct(a.hit.used, a.hit.shown)}`.padStart(15)}  ${a.ratings.join("/")}`,
    );
  }
  if (report.unarmed > 0) lines.push(`${String(report.unarmed)} session(s) carry no arm for ${report.change} (before it began, or a store not opted in): left out`);
  if (report.partial > 0) lines.push(`${String(report.partial)} session(s) have turns on both sides of the opt-in or the end date: counted on their arm whole`);
  if (report.mixed > 0) lines.push(`${String(report.mixed)} session(s) named both arms: left out`);
  return lines;
}

// ── LT3-D by arm (2026-12-01; `demote.ts`, an experiment) ──

/** One arm's side of LT3-D. Held picks and their ratings are distinct per session and memory. */
export interface Lt3dSide {
  readonly arm: string;
  readonly sessions: number;
  /** Decision rows (ambient turns) of this arm's sessions. */
  readonly turns: number;
  /** Footnotes delivered, summed over turns (the rows' `footnotes`): footnotes per turn = this / turns. */
  readonly footnotes: number;
  /** Footnote-lane ratings of anything shown in this arm's sessions: 0, 1, 2, 3. */
  readonly ratings: readonly [number, number, number, number];
  /** Distinct session+memory the hold reached (`lt3d.held`): held back on "new", shown on "old". */
  readonly held: number;
  /** Of `held`, the ones a turn actually delivered (the render can trim): "old" only, in practice. */
  readonly shown: number;
  /** The held picks' ratings in the same session, any lane (on "old": what the hold would have cost). */
  readonly heldRatings: readonly [number, number, number, number];
  /** Held picks the session left unrated. */
  readonly heldUnrated: number;
  /** Distinct session+memory exempt as an owner preference, and shown. */
  readonly exempt: number;
}

export interface Lt3dReport {
  /** "old" then "new"; only arms some row named. */
  readonly arms: Lt3dSide[];
}

/**
 * LT3-D's read (the CHECK-AFTER row): per arm of `lt3d-demote`, sessions,
 * turns, footnotes per turn, the footnote rating mix, and the held picks with
 * their ratings. Rows: `recall.decision` and `recall.rated`. Pure.
 */
export function probeLt3d(rows: readonly ProbeRow[], change = "lt3d-demote"): Lt3dReport {
  type Acc = { sessions: Set<string>; turns: number; footnotes: number; held: Map<string, boolean>; exempt: Set<string> };
  const sessionArm = new Map<string, string>();
  const acc = new Map<string, Acc>();
  const of = (arm: string): Acc => {
    let a = acc.get(arm);
    if (a === undefined) {
      a = { sessions: new Set(), turns: 0, footnotes: 0, held: new Map(), exempt: new Set() };
      acc.set(arm, a);
    }
    return a;
  };
  const ids = (v: unknown): string[] =>
    Array.isArray(v)
      ? v.flatMap((x) => (typeof x === "string" ? [x] : x !== null && typeof x === "object" && typeof (x as { id?: unknown }).id === "string" ? [(x as { id: string }).id] : []))
      : [];
  for (const row of rows) {
    if (row.name !== "recall.decision") continue;
    const p = parsePayload(row);
    if (p === null || typeof p["session"] !== "string") continue;
    const arms = p["arms"];
    const armOfRow = arms !== null && typeof arms === "object" && !Array.isArray(arms) ? (arms as Record<string, unknown>)[change] : undefined;
    if (typeof armOfRow !== "string") continue;
    // STRATIFIED BY LT3-P'S ARM (review of #887): while both run (12-15 to
    // 12-21), LT3-P's "new" moves picks out of the footnotes this read counts,
    // so a session on LT3-P's arm is its own row ("old+Pnew", …).
    const other = (arms as Record<string, unknown>)["lt3p-prefs"];
    const arm = typeof other === "string" ? `${armOfRow}+P${other}` : armOfRow;
    const session = p["session"];
    sessionArm.set(session, arm);
    const a = of(arm);
    a.sessions.add(session);
    a.turns += 1;
    const shown = new Set(ids(p["footnotes"]));
    a.footnotes += shown.size;
    const l = p["lt3d"];
    if (l !== null && typeof l === "object" && !Array.isArray(l)) {
      for (const id of ids((l as Record<string, unknown>)["held"])) {
        const key = `${session}\u0000${id}`;
        a.held.set(key, (a.held.get(key) ?? false) || shown.has(id));
      }
      for (const id of ids((l as Record<string, unknown>)["exempt"])) a.exempt.add(`${session}\u0000${id}`);
    }
  }
  const ratings = new Map<string, [number, number, number, number]>();
  const heldScore = new Map<string, number>();
  for (const row of rows) {
    if (row.name !== "recall.rated") continue;
    const p = parsePayload(row);
    if (p === null || typeof p["session"] !== "string" || !Array.isArray(p["ratings"])) continue;
    const session = p["session"];
    const arm = sessionArm.get(session);
    if (arm === undefined) continue;
    const mix = ratings.get(arm) ?? [0, 0, 0, 0];
    ratings.set(arm, mix);
    for (const r of p["ratings"] as unknown[]) {
      if (r === null || typeof r !== "object") continue;
      const { id, score, lane } = r as { id?: unknown; score?: unknown; lane?: unknown };
      if (typeof id !== "string" || typeof score !== "number" || !Number.isInteger(score) || score < 0 || score > 3) continue;
      if (lane === "footnotes") mix[score as 0 | 1 | 2 | 3] += 1;
      const key = `${session}\u0000${id}`;
      if (acc.get(arm)?.held.has(key) === true) heldScore.set(key, score);
    }
  }
  const order = (x: string, y: string): number => (x === "old" ? -1 : y === "old" ? 1 : x === "new" ? -1 : y === "new" ? 1 : x.localeCompare(y));
  const arms: Lt3dSide[] = [...acc.keys()].sort(order).map((arm) => {
    const a = acc.get(arm) as Acc;
    const hr: [number, number, number, number] = [0, 0, 0, 0];
    let unrated = 0;
    for (const key of a.held.keys()) {
      const s = heldScore.get(key);
      if (s === undefined) unrated += 1;
      else hr[s as 0 | 1 | 2 | 3] += 1;
    }
    return {
      arm,
      sessions: a.sessions.size,
      turns: a.turns,
      footnotes: a.footnotes,
      ratings: ratings.get(arm) ?? [0, 0, 0, 0],
      held: a.held.size,
      shown: [...a.held.values()].filter(Boolean).length,
      heldRatings: hr,
      heldUnrated: unrated,
      exempt: a.exempt.size,
    };
  });
  return { arms };
}

/** The LT3-D table a console prints; nothing when no row named the arm. */
export function renderLt3d(report: Lt3dReport): string[] {
  if (report.arms.length === 0) return [];
  const lines = ["LT3-D hold by arm (old = shown as today, new = held back; +Pold/+Pnew = also on LT3-P's arm; held rows only)"];
  lines.push("arm   sessions  turns  footnotes/turn  ratings 0/1/2/3   held  held shown  held rated 0/1/2/3 (unrated)  exempt");
  for (const a of report.arms) {
    const per = a.turns === 0 ? "-" : (a.footnotes / a.turns).toFixed(2);
    lines.push(
      `${a.arm.padEnd(a.arm.length > 5 ? 9 : 5)} ${String(a.sessions).padStart(8)}  ${String(a.turns).padStart(5)}  ${per.padStart(14)}  ${a.ratings.join("/").padEnd(16)}  ${String(a.held).padStart(4)}  ${String(a.shown).padStart(10)}  ${`${a.heldRatings.join("/")} (${String(a.heldUnrated)})`.padEnd(28)}  ${String(a.exempt).padStart(6)}`,
    );
  }
  return lines;
}

/** One line for `counterparts mechanisms`: the week's counters, or null when no row named the arm. */
export function lt3dConsoleLine(report: Lt3dReport): string | null {
  if (report.arms.length === 0) return null;
  const side = (a: Lt3dSide): string => {
    const per = a.turns === 0 ? "-" : (a.footnotes / a.turns).toFixed(1);
    const held =
      a.arm === "old"
        ? `${String(a.held)} would-be-held (${String(a.shown)} shown), rated 0/1/2/3 ${a.heldRatings.join("/")} (${String(a.heldUnrated)} unrated)`
        : `${String(a.held)} held back (some past the quiet cap would not have shown anyway)`;
    return `${a.arm} ${String(a.sessions)} sessions, ${per} footnotes/turn, ${held}`;
  };
  const exempt = report.arms.reduce((n, a) => n + a.exempt, 0);
  return `LT3-D hold (experiment, session arms), last 7 days: ${report.arms.map(side).join("; ")}; ${String(exempt)} owner preferences exempt`;
}

// ── LT3-P by arm (2026-12-01; `prefs.ts`, an experiment) ──

/** One arm's side of LT3-P. Picks are distinct per session and memory. */
export interface Lt3pSide {
  readonly arm: string;
  readonly sessions: number;
  readonly turns: number;
  /** Footnotes (titles) delivered, summed over turns. */
  readonly footnotes: number;
  /** LT3-P's full showings (`lt3p.full`), summed over turns; loud lines are not counted. */
  readonly full: number;
  /** The injection's bytes, summed over turns: bytes per turn = this / turns. */
  readonly bytes: number;
  /** Footnotes the render cut for bytes (`trimmed` lane footnote), summed over turns. */
  readonly footnotesTrimmed: number;
  /** Distinct session+memory picked (`lt3p.picks`). */
  readonly picks: number;
  /** Of `picks`, shown in full (arm "new"). */
  readonly picksFull: number;
  /** Picks the render turned back into titles, and cued preferences past the per-turn cap (turn counts). */
  readonly degraded: number;
  readonly capped: number;
  /** The picks' ratings in the same session, any lane: 0, 1, 2, 3; and the unrated. */
  readonly pickRatings: readonly [number, number, number, number];
  readonly pickUnrated: number;
  /** THE NON-RATER MEASURE: picks a reply in the same session opened (expanded) or quoted verbatim, from the credit pass. */
  readonly pickUsed: number;
  /** Of the picks, opened (expanded) in the session: the one use count that compares across arms. */
  readonly pickOpened: number;
  /** Of the picks, quoted verbatim: only a full showing can be (the credit pass quotes tier `surfaced`), so "new" only. */
  readonly pickQuoted: number;
}

export interface Lt3pReport {
  readonly arms: Lt3pSide[];
}

/**
 * LT3-P's read: per arm of `lt3p-prefs`, the turn costs (footnotes, full
 * showings and bytes per turn, footnotes the render cut), the picks, their
 * ratings, and the non-rater measure — whether a reply in the session opened
 * or quoted the pick (`recall.credit`'s `expandedIds`, and its `ids` earned
 * `quoted`). Rows: `recall.decision`, `recall.rated`, `recall.credit`. Pure.
 */
export function probeLt3p(rows: readonly ProbeRow[], change = "lt3p-prefs"): Lt3pReport {
  type Acc = {
    sessions: Set<string>;
    turns: number;
    footnotes: number;
    full: number;
    bytes: number;
    trimmed: number;
    picks: Map<string, boolean>;
    degraded: number;
    capped: number;
  };
  const sessionArm = new Map<string, string>();
  const acc = new Map<string, Acc>();
  const ids = (v: unknown): string[] =>
    Array.isArray(v)
      ? v.flatMap((x) => (typeof x === "string" ? [x] : x !== null && typeof x === "object" && typeof (x as { id?: unknown }).id === "string" ? [(x as { id: string }).id] : []))
      : [];
  for (const row of rows) {
    if (row.name !== "recall.decision") continue;
    const p = parsePayload(row);
    if (p === null || typeof p["session"] !== "string") continue;
    const arms = p["arms"];
    const arm = arms !== null && typeof arms === "object" && !Array.isArray(arms) ? (arms as Record<string, unknown>)[change] : undefined;
    if (typeof arm !== "string") continue;
    const session = p["session"];
    sessionArm.set(session, arm);
    let a = acc.get(arm);
    if (a === undefined) {
      a = { sessions: new Set(), turns: 0, footnotes: 0, full: 0, bytes: 0, trimmed: 0, picks: new Map(), degraded: 0, capped: 0 };
      acc.set(arm, a);
    }
    a.sessions.add(session);
    a.turns += 1;
    a.footnotes += ids(p["footnotes"]).length;
    const lp = p["lt3p"];
    a.full += lp !== null && typeof lp === "object" && !Array.isArray(lp) ? ids((lp as Record<string, unknown>)["full"]).length : 0;
    a.bytes += typeof p["bytes"] === "number" ? p["bytes"] : 0;
    const trimmed = Array.isArray(p["trimmed"]) ? (p["trimmed"] as unknown[]) : [];
    a.trimmed += trimmed.filter((x) => x !== null && typeof x === "object" && (x as { lane?: unknown }).lane === "footnote").length;
    const l = p["lt3p"];
    if (l !== null && typeof l === "object" && !Array.isArray(l)) {
      const o = l as Record<string, unknown>;
      const full = new Set(ids(o["full"]));
      for (const id of ids(o["picks"])) {
        const key = `${session}\u0000${id}`;
        a.picks.set(key, (a.picks.get(key) ?? false) || full.has(id));
      }
      a.degraded += ids(o["degraded"]).length;
      a.capped += ids(o["capped"]).length;
    }
  }
  const score = new Map<string, number>();
  const opened = new Set<string>();
  const quoted = new Set<string>();
  for (const row of rows) {
    if (row.name !== "recall.rated" && row.name !== "recall.credit") continue;
    const p = parsePayload(row);
    if (p === null || typeof p["session"] !== "string" || !sessionArm.has(p["session"])) continue;
    const session = p["session"];
    if (row.name === "recall.rated") {
      for (const r of Array.isArray(p["ratings"]) ? (p["ratings"] as unknown[]) : []) {
        if (r === null || typeof r !== "object") continue;
        const { id, score: s } = r as { id?: unknown; score?: unknown };
        if (typeof id === "string" && typeof s === "number" && Number.isInteger(s) && s >= 0 && s <= 3) score.set(`${session}\u0000${id}`, s);
      }
    } else {
      for (const id of ids(p["expandedIds"])) opened.add(`${session}\u0000${id}`);
      const credited = ids(p["ids"]);
      const how = Array.isArray(p["how"]) ? (p["how"] as unknown[]) : [];
      credited.forEach((id, i) => {
        if (how[i] === "quoted") quoted.add(`${session}\u0000${id}`);
      });
    }
  }
  const order = (x: string, y: string): number => (x === "old" ? -1 : y === "old" ? 1 : x === "new" ? -1 : y === "new" ? 1 : x.localeCompare(y));
  return {
    arms: [...acc.keys()].sort(order).map((arm) => {
      const a = acc.get(arm) as Acc;
      const pr: [number, number, number, number] = [0, 0, 0, 0];
      let unrated = 0;
      let pickUsed = 0;
      let pickOpened = 0;
      let pickQuoted = 0;
      for (const key of a.picks.keys()) {
        const s = score.get(key);
        if (s === undefined) unrated += 1;
        else pr[s as 0 | 1 | 2 | 3] += 1;
        if (opened.has(key)) pickOpened += 1;
        if (quoted.has(key)) pickQuoted += 1;
        if (opened.has(key) || quoted.has(key)) pickUsed += 1;
      }
      return {
        arm,
        sessions: a.sessions.size,
        turns: a.turns,
        footnotes: a.footnotes,
        full: a.full,
        bytes: a.bytes,
        footnotesTrimmed: a.trimmed,
        picks: a.picks.size,
        picksFull: [...a.picks.values()].filter(Boolean).length,
        degraded: a.degraded,
        capped: a.capped,
        pickRatings: pr,
        pickUnrated: unrated,
        pickUsed,
        pickOpened,
        pickQuoted,
      };
    }),
  };
}

/** The LT3-P table a console prints; nothing when no row named the arm. */
export function renderLt3p(report: Lt3pReport): string[] {
  if (report.arms.length === 0) return [];
  const per = (n: number, d: number, k = 2): string => (d === 0 ? "-" : (n / d).toFixed(k));
  const lines = ["LT3-P preferences by arm (old = titles as today, new = in full; held rows only)"];
  lines.push("arm   sessions  turns  footnotes/turn  full/turn  bytes/turn  trimmed  picks  in full  degraded  capped  pick rated 0/1/2/3 (unrated)  opened  quoted");
  for (const a of report.arms) {
    lines.push(
      `${a.arm.padEnd(5)} ${String(a.sessions).padStart(8)}  ${String(a.turns).padStart(5)}  ${per(a.footnotes, a.turns).padStart(14)}  ${per(a.full, a.turns).padStart(9)}  ${per(a.bytes, a.turns, 0).padStart(10)}  ${String(a.footnotesTrimmed).padStart(7)}  ${String(a.picks).padStart(5)}  ${String(a.picksFull).padStart(7)}  ${String(a.degraded).padStart(8)}  ${String(a.capped).padStart(6)}  ${`${a.pickRatings.join("/")} (${String(a.pickUnrated)})`.padEnd(28)}  ${String(a.pickOpened).padStart(6)}  ${String(a.pickQuoted).padStart(6)}`,
    );
  }
  return lines;
}

/** One line for `counterparts mechanisms`, or null when no row named the arm. */
export function lt3pConsoleLine(report: Lt3pReport): string | null {
  if (report.arms.length === 0) return null;
  const side = (a: Lt3pSide): string => {
    const shown = a.arm === "new" ? `${String(a.picksFull)} in full` : `${String(a.picks)} picked, shown as titles`;
    const bytes = a.turns === 0 ? "-" : (a.bytes / a.turns).toFixed(0);
    return `${a.arm} ${String(a.sessions)} sessions, ${bytes} bytes/turn, ${shown}, rated 0/1/2/3 ${a.pickRatings.join("/")} (${String(a.pickUnrated)} unrated), ${String(a.pickOpened)} opened, ${String(a.pickQuoted)} quoted (only "opened" compares across arms), ${String(a.degraded)} degraded for bytes`;
  };
  return `LT3-P preferences (experiment, session arms), last 7 days: ${report.arms.map(side).join("; ")}`;
}
