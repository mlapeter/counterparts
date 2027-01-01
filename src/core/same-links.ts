/**
 * THE NIGHT'S "SAME AS" LINKER (S2, 2026-12-20: link the copies, keep merging
 * strict). Lightly held.
 *
 * One thing told twice (a seat relays what another wrote, two seats note the
 * same moment) is LINKED, never merged: both memories stay, each points at the
 * other (`Store#linkSame`), and recall shows both, folding one under the other
 * only when its words are the same words in the same order (facts recall's
 * `sameWordsExactly`). A wrong link costs a "same as" label beside two texts
 * that are both shown; a wrong merge costs a memory. So the bar is the
 * checker's (`sleep/same.ts#sameVerdict`), read as a LINK:
 *
 *   - Never a pair one seat wrote a moment apart (`batchSibling`: the same
 *     session within `SAME_TUNABLES.BATCH_GAP_MS`). Two items in one batch are
 *     separate by construction, even when they read alike.
 *   - Never a pair a hard particular keeps apart (a person, a day, a count,
 *     money, an antonym, a swapped word...): not judgeable, never linked.
 *   - JUDGE OFF (the default, `SAME_LINK_TUNABLES.JUDGE`): link only what
 *     arithmetic alone calls one telling across seats — a clean near-copy
 *     (the checker's `merge`), or a pair that passed a merge tier and is held
 *     back only because a merge there needs a judge (`needs-judge:<tier>`:
 *     close-and-shared or anchored, written within the tiers' windows with every
 *     particular both name agreeing, or a near-copy whose texts differ in a
 *     number, a status word or a name). Two soft relay vetoes are read the same
 *     way: another seat writing within `RELAY_WINDOW_MS`, whose pair would pass a
 *     merge tier but for the day it stamped (one day off) or for its said-by label
 *     (owner vs a relay's "inferred", no hedge in the words).
 *     Every arithmetic link takes a last look at the words, all of them in
 *     order (`wordsTurn`): the same words reordered, or a small turning word
 *     (on/off, his/her, almost, not...) on one side only, never links — lap 4's
 *     near-copy failures, which the checker's tokens cannot see.
 *   - JUDGE ON, with opinions injected (`SameLinkInput.judge`): a judgeable pair
 *     links when every sample calls it one event (a relay: a merge kind, any
 *     confidence) or any sample calls it a bundle — whatever the strict merge
 *     path's own vetoes then did with that opinion. Any other judge reading keeps
 *     it unlinked. A clean near-copy links as with the judge off.
 *
 * The judge is a model call; nothing here makes one. The phase is synchronous
 * and model-free (`sleep/` scans for generative calls): a composition root that
 * wants the judge hands in opinions it already has (a cache), and the switch
 * must be on as well. Nothing ships one today.
 *
 * Candidates: memories written since `LOOKBACK_DAYS` lived days ago, each
 * against its `NEIGHBOURS` nearest by vector at `COS_FLOOR` or more. No vectors
 * (the embedder off): nothing is nominated, nothing linked. Under observer the
 * sweep counts what it would link and writes nothing. It never merges, fades,
 * archives or settles anything.
 */
import { notACandidate, sameVerdict, SAME_TUNABLES } from "./sleep/same.js";
import type { SameJudgeOpinion, SameMemory, SamePairInput } from "./sleep/same.js";
import type { SameLinkInput, SameLinkOutcome, SameLinkRecord } from "./sleep/links.js";
import type { Store } from "./store/index.js";
import { STOPWORDS } from "./recall/reference.js";

export const SAME_LINK_TUNABLES = {
  /** The switch. Off: the phase runs and counts `switched-off`. */
  ON: true as boolean,
  /** The judge: off by default. On, it is read only where opinions are injected. */
  JUDGE: false as boolean,
  /** New memories are this many lived days back, or newer. */
  LOOKBACK_DAYS: 1 as number,
  /** Each new memory's nearest neighbours by vector that are read as candidates. */
  NEIGHBOURS: 8 as number,
  /** Below this cosine a pair is never nominated (lap 4: the judge's wrong merges lived under 0.70). */
  COS_FLOOR: 0.7 as number,
};

/** Arithmetic tiers a pair passed, held back only for want of a judge: read as one telling. */
// Not a near-copy that differs in a number, a status word or a name (`near-copy-diff:*`):
// that difference is what the two disagree on (a templated "Note 3736 ... item 36" vs
// "Note 36 ..." linked by the hundred on a synthetic store).
const WOULD_MERGE = /^needs-judge:(?:close-and-shared|anchored)/;
/** The two soft relay vetoes, read past (the stamped day, the said-by label) when the pair would otherwise merge. */
const RELAY_VETOES = new Set(["when:event-day-relay", "source:owner-vs-relay"]);
const MERGE_KINDS = new Set(["same-event", "same-fact-union"]);

export interface SameLinkDecision {
  readonly link: boolean;
  /** Short, never memory text: the rule that decided. */
  readonly why: string;
}

/**
 * Link this pair or not. Pure. `judge` is the injected opinions for the pair
 * when the judge is on; null or empty reads as the judge off.
 */
export function sameLinkDecision(input: Omit<SamePairInput, "judge">, judge: readonly SameJudgeOpinion[] | null): SameLinkDecision {
  const { a, b } = input;
  const gap = a.createdAt !== null && b.createdAt !== null ? Math.abs(a.createdAt - b.createdAt) : Number.POSITIVE_INFINITY;
  const sameSeat = a.session !== null && a.session === b.session;
  if (sameSeat && gap <= SAME_TUNABLES.BATCH_GAP_MS) return { link: false, why: "batch-sibling" };
  const base = sameVerdict({ ...input, judge: null });
  /** A link on arithmetic alone, after its last look at the words. */
  const arithmetic = (why: string): SameLinkDecision => {
    const turn = wordsTurn(a, b);
    return turn === null ? { link: true, why } : { link: false, why: turn };
  };
  if (base.verdict === "skip") return { link: false, why: base.decidedBy };
  if (base.verdict === "merge") return arithmetic(base.decidedBy);
  if (base.batchSibling === true) return { link: false, why: "batch-sibling" };
  if (base.judgeable !== true) return { link: false, why: base.decidedBy };
  const opinions = judge ?? [];
  if (opinions.length > 0) {
    if (opinions.every((j) => j.verdict === "merge" && MERGE_KINDS.has(j.decidedBy))) return { link: true, why: `judge:relay` };
    if (opinions.some((j) => j.decidedBy === "bundle")) return { link: true, why: "judge:bundle" };
    return { link: false, why: `judge:${opinions[0]?.decidedBy ?? "apart"}` };
  }
  if (WOULD_MERGE.test(base.decidedBy)) return arithmetic(base.decidedBy);
  if (RELAY_VETOES.has(base.decidedBy)) {
    // The relay's own stamp read past: the same pair with its days or labels agreeing.
    const eased: Omit<SamePairInput, "judge"> =
      base.decidedBy === "when:event-day-relay"
        ? { ...input, b: { ...b, eventDay: a.eventDay } }
        : { ...input, a: { ...a, saidBy: null }, b: { ...b, saidBy: null } };
    const again = sameVerdict({ ...eased, judge: null });
    if (again.verdict === "merge" || WOULD_MERGE.test(again.decidedBy)) return arithmetic(`${base.decidedBy}:${again.decidedBy.replace(/^needs-judge:/, "")}`);
    return { link: false, why: base.decidedBy };
  }
  return { link: false, why: base.decidedBy };
}

/**
 * Small words the checker's tokens drop (two letters or fewer, stop words) that
 * turn one statement into another: lap 4's near-copy failures (on/off, his/her,
 * almost, X over Y). Arithmetic alone never links a pair that differs in one.
 */
const TURNING_WORDS = new Set([
  // Not "by", "from", "to", "of": a relay's own lead-in ("relayed by seat A") carries
  // them, and a swap of who-to-whom is caught by the shared words' order (`wordsTurn`).
  "on", "off", "up", "down", "in", "out", "over", "under", "no", "not", "nor", "or", "if",
  "he", "she", "his", "her", "hers", "him", "they", "them", "their", "we", "us", "our", "you", "your", "i", "me", "my", "it", "its",
  "almost", "nearly", "barely", "hardly", "only", "just", "unless", "until", "except", "maybe", "probably",
]);

/**
 * Arithmetic's own last look at the words (S2): every word, in order. The same
 * words in another order (who owes whom, Tue->Thu vs Thu->Tue), or a turning
 * word on one side only, is not one telling, whatever the checker's tokens saw.
 */
/** Longest common subsequence length, two rows. */
function lcsLength(x: readonly string[], y: readonly string[]): number {
  let prev = new Array<number>(y.length + 1).fill(0);
  let cur = new Array<number>(y.length + 1).fill(0);
  for (let i = 1; i <= x.length; i += 1) {
    for (let j = 1; j <= y.length; j += 1) {
      cur[j] = x[i - 1] === y[j - 1] ? (prev[j - 1] ?? 0) + 1 : Math.max(prev[j] ?? 0, cur[j - 1] ?? 0);
    }
    [prev, cur] = [cur, prev];
  }
  return prev[y.length] ?? 0;
}

export function wordsTurn(a: SameMemory, b: SameMemory): string | null {
  const seq = (m: SameMemory): string[] => `${m.title ?? ""}\n${m.body}`.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const sa = seq(a);
  const sb = seq(b);
  if (sa.join(" ") === sb.join(" ")) return null;
  const count = (xs: readonly string[]): Map<string, number> => {
    const m = new Map<string, number>();
    for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1);
    return m;
  };
  const ca = count(sa);
  const cb = count(sb);
  const diff: string[] = [];
  for (const [w, n] of ca) if ((cb.get(w) ?? 0) !== n) diff.push(w);
  for (const [w, n] of cb) if ((ca.get(w) ?? 0) !== n && !ca.has(w)) diff.push(w);
  if (diff.length === 0) return "words:order";
  // The words both sides hold, in the order each holds them: a lead-in or a tail
  // one side adds ("Relayed by seat A: ...", "..., per the plumber") passes, a swap
  // inside the shared telling (Thursday to Tuesday, Sam owes Alex) does not. In
  // order means the longest common subsequence holds every shared word.
  let sharedCount = 0;
  for (const [w, n] of ca) sharedCount += Math.min(n, cb.get(w) ?? 0);
  if (lcsLength(sa, sb) < sharedCount) return "words:order";
  // A content word both sides hold, said more times on one side: the telling is
  // quoted and then retold ("X; actually Y", "Alex owes Sam? Correction: Sam owes
  // Alex"). A word merely repeated stops a link too; that is the safe side.
  for (const [w, n] of ca) {
    const m = cb.get(w);
    if (m !== undefined && m !== n && w.length > 2 && !STOPWORDS.has(w)) return "words:retold";
  }
  // A number on one side only (12 vs 21, 3736 vs 36): what the two disagree on.
  if (diff.some((w) => /\d/.test(w))) return "words:number";
  if (diff.some((w) => TURNING_WORDS.has(w))) return "words:turning-word";
  return null;
}


/**
 * IS A RELAY THE SAME THING AS WHAT IT NAMES? (S2, review of #1068.) A write
 * that sends `relayedFrom` is linked "same as" at birth only when nothing in it
 * contradicts the original: no hard particular apart (another day, count, sum,
 * person...), and the words' last look passes (`wordsTurn`: no reordering, no
 * turning word, no number on one side only). Otherwise it is a correction or a
 * later state sent as a relay: kept with `relayedFrom` as where it came from,
 * not linked, and read by the retelling and the slot detector as any write is.
 */
export function relayHolds(relay: SameMemory, original: SameMemory): SameLinkDecision {
  const v = sameVerdict({ a: original, b: relay, cosine: null, linkedBy: null, judge: null });
  if (v.verdict === "apart" && v.judgeable !== true) return { link: false, why: v.decidedBy };
  const turn = wordsTurn(original, relay);
  if (turn !== null) return { link: false, why: turn };
  const added = relayAdds(relay, original);
  if (added !== null) return { link: false, why: added };
  return { link: true, why: "relay" };
}

/** A relay's words beyond the original's, at most: a lead-in or a tail. */
export const RELAY_EXTRA_WORDS = 8;
/** Past this many cells the alignment is not read, and the relay is not linked. */
const RELAY_ALIGN_MAX = 250_000;

/**
 * What the relay says beyond the original's words may be only a short lead-in
 * ("Relayed by seat A:") or a short tail (", as the owner told seat A"), at most
 * `RELAY_EXTRA_WORDS` words, never words inside the telling and never a tail that
 * opens a sentence or clause of its own ("; it is cancelled today"). Anything
 * more may be news: kept with `relayedFrom`, not linked, so the write's own
 * checks read it. Null when the relay passes.
 */
function relayAdds(relay: SameMemory, original: SameMemory): string | null {
  const text = `${relay.title ?? ""}\n${relay.body}`.toLowerCase();
  const toks = [...text.matchAll(/[\p{L}\p{N}]+/gu)].map((m) => ({ w: m[0], at: m.index ?? 0, end: (m.index ?? 0) + m[0].length }));
  const orig = `${original.title ?? ""}\n${original.body}`.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const n = toks.length;
  const k = orig.length;
  if (n * k > RELAY_ALIGN_MAX) return "words:too-long";
  // Longest common subsequence, then the relay's words it matched.
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(k + 1).fill(0));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = k - 1; j >= 0; j -= 1) {
      dp[i]![j] = toks[i]!.w === orig[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
    }
  }
  const matched: number[] = [];
  for (let i = 0, j = 0; i < n && j < k; ) {
    if (toks[i]!.w === orig[j]) {
      matched.push(i);
      i += 1;
      j += 1;
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) i += 1;
    else j += 1;
  }
  if (matched.length === 0) return "words:added";
  const first = matched[0]!;
  const last = matched[matched.length - 1]!;
  if (last - first + 1 !== matched.length) return "words:added";
  if (n - matched.length > RELAY_EXTRA_WORDS) return "words:added";
  if (last < n - 1 && /[.;!?]\s*[\p{L}\p{N}]/u.test(text.slice(toks[last]!.end))) return "words:added";
  return null;
}

/** The checker's view of one stored memory, or null when it is gone or not live. */
export function sameMemoryOf(store: Store, id: string, persons: ReadonlySet<string>, denied: ReadonlySet<string> = new Set()): SameMemory | null {
  if (denied.has(id)) return null;
  const r = store.row(id);
  if (r === undefined || r.archived !== 0 || r.superseded_by !== null) return null;
  let meta: Record<string, unknown> = {};
  try {
    meta = JSON.parse(r.meta) as Record<string, unknown>;
  } catch {
    meta = {};
  }
  return {
    id: r.id,
    type: r.type,
    kind: r.kind,
    source: r.source,
    title: r.title,
    body: r.body,
    saidBy: r.said_by,
    folder: r.origin_scope,
    session: r.origin_session,
    createdAt: r.created_at,
    eventDay: r.happened_on ?? r.event_date ?? r.occurred_on ?? null,
    people: store.subjectsOf(id).filter((s) => persons.has(s)),
    updates: typeof meta["updates"] === "string" ? meta["updates"] : null,
    experience: "chapter" in meta || "chapterSummary" in meta || "reflection" in meta || "dreamed" in meta,
  };
}

function cosineOf(x: readonly number[] | null, y: readonly number[] | null): number | null {
  if (x === null || y === null || x.length !== y.length || x.length === 0) return null;
  let dot = 0;
  let nx = 0;
  let ny = 0;
  for (let i = 0; i < x.length; i += 1) {
    const p = x[i] ?? 0;
    const q = y[i] ?? 0;
    dot += p * q;
    nx += p * p;
    ny += q * q;
  }
  return nx === 0 || ny === 0 ? null : dot / Math.sqrt(nx * ny);
}

/** How the store already ties the pair, or null: a declared update, a pair, a supersede, a link. */
function alreadyTied(store: Store, a: SameMemory, b: SameMemory, links: ReadonlyMap<string, readonly { other: string }[]>): string | null {
  if (a.updates === b.id || b.updates === a.id) return "updates";
  if ((links.get(a.id) ?? []).some((l) => l.other === b.id)) return "same-as";
  // A pair the store already settled, flagged or withdrew is settled elsewhere. The slot
  // detector's own unsettled guess at write time ("may be a later state") is not: a relay
  // told minutes later draws one as often as not, and a link says only "the same thing".
  const pairs = (store.contradictionsOf([a.id]).get(a.id) ?? []).filter((p) => p.a === b.id || p.b === b.id);
  if (pairs.some((p) => !(p.state === "unsettled" && p.source === "slot"))) return "contradiction";
  return null;
}

/** The night's sweep. Never throws for one pair: a pair that will not read is skipped and counted. */
export function sameLinkSweep(store: Store, input: SameLinkInput): SameLinkOutcome {
  const skipped: Record<string, number> = {};
  const skip = (why: string): void => {
    skipped[why] = (skipped[why] ?? 0) + 1;
  };
  if (!SAME_LINK_TUNABLES.ON) return { on: false, examined: 0, linked: [], skipped, skippedForLimit: 0 };
  const T = SAME_LINK_TUNABLES;
  const fresh = store.newMemoryIds({ sinceAt: null, sinceDay: Math.max(0, input.day - T.LOOKBACK_DAYS) });
  const persons = new Set(store.subjectsOfKind("person"));
  // Held for removal or removed: never read, never linked.
  const denied = new Set(store.deniedIds());
  const near = store.neighbourReader();
  const memo = new Map<string, SameMemory | null>();
  const mem = (id: string): SameMemory | null => {
    if (!memo.has(id)) memo.set(id, sameMemoryOf(store, id, persons, denied));
    return memo.get(id) ?? null;
  };
  const vec = new Map<string, number[] | null>();
  const vectorOf = (id: string): number[] | null => {
    if (!vec.has(id)) vec.set(id, store.vectorOf(id));
    return vec.get(id) ?? null;
  };
  const seen = new Set<string>();
  const linked: SameLinkRecord[] = [];
  let examined = 0;
  let skippedForLimit = 0;
  for (const id of fresh) {
    const a = mem(id);
    if (a === null || notACandidate(a) !== null) {
      skip("not-a-candidate");
      continue;
    }
    const ids = near(id, T.NEIGHBOURS);
    if (ids === null) {
      skip("no-vector");
      continue;
    }
    const pairs = ids.filter((n) => n !== id);
    const links = store.sameLinksOf([id, ...pairs]);
    for (const n of pairs) {
      const key = id < n ? `${id}\u0000${n}` : `${n}\u0000${id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const b = mem(n);
      if (b === null) {
        skip("not-live");
        continue;
      }
      const cos = cosineOf(vectorOf(id), vectorOf(n));
      if (cos === null || cos < T.COS_FLOOR) {
        skip("below-floor");
        continue;
      }
      const tied = alreadyTied(store, a, b, links);
      examined += 1;
      const judge = T.JUDGE && input.judge !== undefined ? input.judge(a, b) : null;
      const d = sameLinkDecision({ a, b, cosine: cos, linkedBy: tied }, judge);
      if (!d.link) {
        // The rule's kind (never memory text), e.g. "words:turning-word", "batch-sibling", "linked:contradiction".
        skip(d.why);
        continue;
      }
      if (linked.length >= input.budget) {
        skippedForLimit += 1;
        continue;
      }
      const [later, earlier] = (a.createdAt ?? 0) > (b.createdAt ?? 0) || ((a.createdAt ?? 0) === (b.createdAt ?? 0) && a.id > b.id) ? [a, b] : [b, a];
      // In a door: with sync on, recall folds the two together on every computer (`core/sync/`).
      if (input.apply && !store.door(() => store.linkSame(later.id, earlier.id, "night"))) {
        skip("already-linked");
        continue;
      }
      linked.push({ later: later.id, earlier: earlier.id, why: d.why });
    }
  }
  return { on: true, examined, linked, skipped, skippedForLimit };
}
