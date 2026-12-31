/**
 * THE DEMO'S DAILY COUNTS, NAMED AND READ (TRY-REVIEW parts 3 and 4, 2026-12-17).
 *
 * The demo counts by the UTC day in the control database's `day_counts` (`spend.ts#DayCounts`, pot `demo`), each count
 * written WHEN ITS EVENT HAPPENS (`demo.ts`; the first connect in `app.ts`), never derived later from visitor rows: those
 * go on Clear, on a save and at 14 days, so a count read from them would shrink past days. Names only: a count's name
 * is fixed words, a number, or `source:` and an allowlisted slug (`cleanDemoSource`). No person, no address, no words.
 *
 * Read here for `/ops/counts`' `demo` block (`demoCountsBlock`) and `main.ts demo-digest` (`demoDigestText`).
 */
import { existsSync } from "node:fs";

import { cleanSource } from "./accounts.js";
import { openReadOnly } from "./signups.js";
import type { DayCounts, SpendLedger } from "./spend.js";

export const DEMO_POT = "demo";

/** Each count's name in `day_counts`, and when it goes up by one. */
export const DEMO_COUNT = {
  /** A new visitor made (their first message; the store and cookie made). Also the daily cap's count. */
  visitors: "visitors",
  /** A message answered (a reply shown: ok, refusal or empty). */
  messages: "messages",
  newConversations: "new-conversations",
  /** A message on a later UTC day than the visitor came: once per visitor per day. */
  returns: "returns",
  /** A visitor's first message on a later day than they came: once per visitor. */
  returnedFirst: "returned-first",
  /** The save button shown (`offer_save` answered in a turn the check didn't flag): once per conversation at most. */
  offerShown: "offer-shown",
  /** "Keep this one" pressed (`POST /demo/keep`): every press. */
  keepPressed: "keep-asked",
  /** A NEW account made by a sign-in link tied to a keep (`finishKeep`, `created`): moved, elsewhere, or failed. */
  signupFromKeep: "signup-keep",
  /** A keep's memories moved into the new account. */
  moved: "kept",
  /** The first tool call or hooks wake ever of an account whose sign-up came from the demo (`signup_source = demo`: Keep or Make your own). */
  firstConnect: "first-connect",
  /** A new visitor refused because today's places are taken (the daily cap, or the disk floor). */
  full: "full",
  /** A request refused because the day's spend cap is reached, or a turn cut off by it (resting). */
  rest: "cap-hits",
  /** A message refused while the demo is switched off. */
  off: "off-hits",
  /** A reply the model refused (the refusal words shown). */
  refusals: "refusals",
  /** A reply with no words (the "lost my words" line shown). */
  empty: "empty-replies",
  /** A visitor's daily message cap reached. */
  limit: "limit-hits",
  /** An address's cap reached (new visitors or messages). */
  limitAddress: "limit-address-hits",
  /** A turn whose model call timed out. */
  timeouts: "turn-timeouts",
  /** A turn that failed otherwise (a 500). */
  errors: "turn-errors",
  /** A model call (a reply's or the crisis check's) that lost its connection and was made once more, whether or not that worked. */
  retries: "call-retries",
  safetyRisk: "safety-risk",
  safetyUnsure: "safety-unsure",
  /** CRISIS-DOWN: a crisis check that was configured and gave no answer (an error, its clock, an unreadable answer, the spend refusing it). */
  safetyFailed: "safety-failed",
} as const;

/**
 * `source:<name>`, one per new visitor, at creation. Only names from this FIXED list are ever counted (the #1031
 * review): any other tag counts as `other`, none (or one dropped) as `none`. So no visitor-chosen text becomes a
 * count's name, and nothing in `day_counts`, `/ops/counts` or the digest outlives a visitor's own row. The raw slug
 * lives only on `visitors.source`, erased with the visitor.
 */
export const DEMO_SOURCE_PREFIX = "source:";
export const DEMO_SOURCE_NONE = "none";
export const DEMO_SOURCE_OTHER = "other";
export const DEMO_SOURCES = ["bsky", "x", "reddit", "hn", "threads", "mastodon", "linkedin", "newsletter", "github", "google"] as const;
/** Other spellings of the same places. */
const DEMO_SOURCE_ALIASES: Readonly<Record<string, (typeof DEMO_SOURCES)[number]>> = { bluesky: "bsky", twitter: "x", hackernews: "hn", ycombinator: "hn" };

/** The name a visitor's source is counted under: one of `DEMO_SOURCES`, `other` or `none`. */
export function sourceCountName(source: string | null): string {
  if (source === null) return DEMO_SOURCE_NONE;
  if ((DEMO_SOURCES as readonly string[]).includes(source)) return source;
  // Own keys only: a slug such as `constructor` must not reach Object.prototype (review of #1031).
  return Object.hasOwn(DEMO_SOURCE_ALIASES, source) ? DEMO_SOURCE_ALIASES[source]! : DEMO_SOURCE_OTHER;
}

/** `reached:<n>`: a visitor's lifetime messages reached n (each fires once per visitor, on the day it happens). */
export const DEMO_REACHED = [1, 2, 5, 10] as const;
export const reachedName = (n: number): string => `reached:${String(n)}`;

/**
 * A turn's wall time, as a histogram (whole numbers only, so it fits `day_counts`): `turn-ms-le:<bound>`, the
 * smallest bound at or above it, or `turn-ms-le:over` past the last. Every turn that reached the model: answered,
 * timed out or failed. p50 and p95 are read back as bucket bounds.
 */
export const DEMO_TURN_MS_BOUNDS = [1000, 2000, 3000, 4000, 5000, 6000, 8000, 10_000, 15_000, 20_000, 30_000, 45_000, 60_000, 90_000, 120_000, 240_000, 480_000] as const;
export const TURN_MS_PREFIX = "turn-ms-le:";
export const TURN_MS_OVER = `${TURN_MS_PREFIX}over`;
/** A p50 or p95 past the last bound reads as this: one millisecond past it. */
export const TURN_MS_OVER_VALUE = DEMO_TURN_MS_BOUNDS[DEMO_TURN_MS_BOUNDS.length - 1]! + 1;

export function turnMsName(ms: number): string {
  for (const b of DEMO_TURN_MS_BOUNDS) if (ms <= b) return `${TURN_MS_PREFIX}${String(b)}`;
  return TURN_MS_OVER;
}

/**
 * A visitor's source label (TRY-REVIEW part 3): the site's stored `?r=` (else `utm_source`) tag, as hosted's own
 * sign-up rule takes it (`accounts.ts#cleanSource`: lowercase letters, digits, `.`, `_`, `-`, starting with a letter
 * or digit, at most 40; anything else is dropped whole, never cut), so it is never free text. The site's "none" is no
 * source. Null: none.
 */
export function cleanDemoSource(raw: unknown): string | null {
  const v = cleanSource(raw);
  return v === null || v === DEMO_SOURCE_NONE ? null : v;
}

/** One UTC day of the demo, counts only. */
export interface DemoDay {
  readonly day: string;
  readonly visitors: number;
  readonly bySource: Readonly<Record<string, number>>;
  /** Visitors whose lifetime messages reached 1, 2, 5, 10 that day. */
  readonly reached: Readonly<Record<string, number>>;
  readonly messages: number;
  readonly newConversations: number;
  readonly returned: number;
  readonly returnedFirst: number;
  readonly offerShown: number;
  readonly keepPressed: number;
  readonly signupFromKeep: number;
  readonly moved: number;
  readonly firstConnect: number;
  readonly full: number;
  readonly rest: number;
  readonly off: number;
  readonly refusals: number;
  readonly empty: number;
  readonly limit: number;
  readonly limitAddress: number;
  readonly timeouts: number;
  readonly errors: number;
  readonly retried: number;
  readonly safetyRisk: number;
  readonly safetyUnsure: number;
  readonly safetyFailed: number;
  /** Turns timed, and the bucket bounds (ms) holding the median and the 95th; null with no turns. `over10s`: turns past 10 seconds. */
  readonly turnMs: { readonly n: number; readonly p50: number | null; readonly p95: number | null; readonly over10s: number };
  /** Micro-dollars settled from real usage (the spend ledger), and the model calls that ran. */
  readonly spentMicros: number;
  readonly calls: number;
}

function quantileBound(hist: ReadonlyMap<number, number>, n: number, q: number): number | null {
  if (n === 0) return null;
  const want = Math.ceil(q * n);
  let seen = 0;
  for (const b of [...DEMO_TURN_MS_BOUNDS, Number.POSITIVE_INFINITY]) {
    seen += hist.get(b) ?? 0;
    // Past the last bound: reported as one past it (`TURN_MS_OVER_VALUE`, the digest's ">480s").
    if (seen >= want) return Number.isFinite(b) ? b : TURN_MS_OVER_VALUE;
  }
  return null;
}

/** One day's counts, from its rows in `day_counts` and its row of the spend ledger. */
export function demoDay(day: string, rows: readonly { name: string; n: number }[], ledger: { readonly spent: number; readonly calls: number }): DemoDay {
  const by = new Map(rows.map((r) => [r.name, r.n]));
  const n = (name: string): number => by.get(name) ?? 0;
  const bySource: Record<string, number> = {};
  const hist = new Map<number, number>();
  for (const r of rows) {
    if (r.name.startsWith(DEMO_SOURCE_PREFIX)) bySource[r.name.slice(DEMO_SOURCE_PREFIX.length)] = r.n;
    else if (r.name === TURN_MS_OVER) hist.set(Number.POSITIVE_INFINITY, r.n);
    else if (r.name.startsWith(TURN_MS_PREFIX)) hist.set(Number(r.name.slice(TURN_MS_PREFIX.length)), r.n);
  }
  const timed = [...hist.values()].reduce((a, b) => a + b, 0);
  const over10s = [...hist].filter(([b]) => b > 10_000).reduce((a, [, c]) => a + c, 0);
  const c = DEMO_COUNT;
  return {
    day,
    visitors: n(c.visitors),
    bySource,
    reached: Object.fromEntries(DEMO_REACHED.map((k) => [String(k), n(reachedName(k))])),
    messages: n(c.messages),
    newConversations: n(c.newConversations),
    returned: n(c.returns),
    returnedFirst: n(c.returnedFirst),
    offerShown: n(c.offerShown),
    keepPressed: n(c.keepPressed),
    signupFromKeep: n(c.signupFromKeep),
    moved: n(c.moved),
    firstConnect: n(c.firstConnect),
    full: n(c.full),
    rest: n(c.rest),
    off: n(c.off),
    refusals: n(c.refusals),
    empty: n(c.empty),
    limit: n(c.limit),
    limitAddress: n(c.limitAddress),
    timeouts: n(c.timeouts),
    errors: n(c.errors),
    retried: n(c.retries),
    safetyRisk: n(c.safetyRisk),
    safetyUnsure: n(c.safetyUnsure),
    safetyFailed: n(c.safetyFailed),
    turnMs: { n: timed, p50: quantileBound(hist, timed, 0.5), p95: quantileBound(hist, timed, 0.95), over10s },
    spentMicros: ledger.spent,
    calls: ledger.calls,
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;
const isoDay = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/** How many UTC days `/ops/counts`' `demo` block covers, today included. */
export const DEMO_COUNTS_DAYS = 30;

/**
 * `/ops/counts`' `demo` block: the last `DEMO_COUNTS_DAYS` UTC days that have any count, oldest first, and the
 * visitors by source over the window. Counts only.
 */
export function demoCountsBlock(dayCounts: DayCounts, spend: SpendLedger, now: number, days = DEMO_COUNTS_DAYS): { from: string; to: string; days: DemoDay[]; bySource: Record<string, number> } {
  const from = isoDay(now - (days - 1) * DAY_MS);
  const to = isoDay(now);
  const rows = dayCounts.since(DEMO_POT, from).filter((r) => r.day <= to);
  const grouped = new Map<string, { name: string; n: number }[]>();
  for (const r of rows) grouped.set(r.day, [...(grouped.get(r.day) ?? []), r]);
  const out = [...grouped.keys()].sort().map((d) => demoDay(d, grouped.get(d)!, spend.row(DEMO_POT, d)));
  const bySource: Record<string, number> = {};
  for (const d of out) for (const [k, v] of Object.entries(d.bySource)) bySource[k] = (bySource[k] ?? 0) + v;
  return { from, to, days: out, bySource };
}

/** `main.ts demo-digest --day YYYY-MM-DD`: one day's counts, as lines, in DISTRIBUTION's order. No words. */
export function demoDigestText(d: DemoDay): string {
  const src = Object.entries(d.bySource).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const ms = (v: number | null): string => (v === null ? "-" : v >= TURN_MS_OVER_VALUE ? `>${String((TURN_MS_OVER_VALUE - 1) / 1000)}s` : `<=${(v / 1000).toFixed(v < 10_000 ? 1 : 0)}s`);
  return [
    `demo digest ${d.day} (UTC day; counts only)`,
    `visitors: ${String(d.visitors)}${src.length === 0 ? "" : ` (by source: ${src.map(([k, v]) => `${k} ${String(v)}`).join(", ")})`}`,
    `reached messages: 1: ${String(d.reached["1"] ?? 0)}, 2+: ${String(d.reached["2"] ?? 0)}, 5+: ${String(d.reached["5"] ?? 0)}, 10+: ${String(d.reached["10"] ?? 0)}`,
    `returned on a later day: ${String(d.returned)} (first returns: ${String(d.returnedFirst)})`,
    `save offer shown -> keep pressed -> sign-up finished -> first connect: ${String(d.offerShown)} -> ${String(d.keepPressed)} -> ${String(d.signupFromKeep)} -> ${String(d.firstConnect)} (moved: ${String(d.moved)}; first connect counts every demo-born account, Make your own too)`,
    `turn time: p50 ${ms(d.turnMs.p50)}, p95 ${ms(d.turnMs.p95)}, over 10s ${String(d.turnMs.over10s)} of ${String(d.turnMs.n)}`,
    `full: ${String(d.full)}, rest: ${String(d.rest)}, off: ${String(d.off)}, refusal: ${String(d.refusals)}, empty: ${String(d.empty)}, timeout: ${String(d.timeouts)}, error: ${String(d.errors)}, limit: ${String(d.limit)}, address limit: ${String(d.limitAddress)}`,
    `safety: risk ${String(d.safetyRisk)}, unsure ${String(d.safetyUnsure)}, check failed ${String(d.safetyFailed)}`,
    `messages: ${String(d.messages)}, new conversations: ${String(d.newConversations)}`,
    `spend: $${(d.spentMicros / 1e6).toFixed(4)} (${String(d.calls)} model calls, ${String(d.retried)} retried)`,
  ].join("\n");
}

const DIGEST_MISSING = "demo-digest: there is no accounts database on this volume (control/accounts.sqlite under HOSTED_DATA_ROOT). Nothing was made.";
const DIGEST_UNSETTLED = "demo-digest: control/accounts.sqlite has only one of its -wal and -shm files, and reading it would make the other. Nothing was changed. Run it again once any start or restore has finished.";
const DIGEST_UNREADABLE = "demo-digest: control/accounts.sqlite couldn't be read just now (busy, damaged or not permitted). Nothing was changed. Try again in a minute; if it keeps failing, tell the coordinator.";

/**
 * `main.ts demo-digest [--day YYYY-MM-DD]` (default: today, UTC): one day's demo counts, read-only from the control
 * database (as `signups` and `funnel` read it: no key, no bucket, safe beside the running server). Counts only.
 */
export function demoDigestCommand(path: string, day: string): { text: string } | { refusal: string } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return { refusal: "usage: demo-digest [--day YYYY-MM-DD]" };
  if (!existsSync(path)) return { refusal: DIGEST_MISSING };
  const wal = existsSync(`${path}-wal`);
  if (wal !== existsSync(`${path}-shm`)) return { refusal: DIGEST_UNSETTLED };
  try {
    const db = openReadOnly(path, !wal);
    try {
      db.exec("PRAGMA busy_timeout = 5000");
      const tables = new Set((db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((t) => t.name));
      const rows = tables.has("day_counts") ? (db.prepare("SELECT name, n FROM day_counts WHERE pot = ? AND day = ? ORDER BY name").all(DEMO_POT, day) as { name: string; n: number }[]) : [];
      const ledger = tables.has("spend") ? ((db.prepare("SELECT spent, calls FROM spend WHERE pot = ? AND period = ?").all(DEMO_POT, day) as { spent: number; calls: number }[])[0] ?? { spent: 0, calls: 0 }) : { spent: 0, calls: 0 };
      return { text: demoDigestText(demoDay(day, rows, ledger)) };
    } finally {
      db.close();
    }
  } catch {
    return { refusal: DIGEST_UNREADABLE };
  }
}
