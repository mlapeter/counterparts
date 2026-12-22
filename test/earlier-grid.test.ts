/**
 * NEVER A WORSE LABEL THAN `headOf`'S (2026-12-22, `recall/standing.ts#labelHead`).
 *
 * Until `labelHead`, a replaced memory's label named `headOf`'s answer. This
 * walks a grid of what can stand over one memory X (chains of up to three,
 * forks, folds, moves back; each newer one live, forgotten, corrected or held
 * for deletion) and compares the two. Every difference must have a reason
 * below, worked out from how the case was BUILT, not from the walk. The small
 * cases' differences are listed whole; the rest are counted by reason (one
 * known exception is not built here: a fork through a held one, `CONTRACT.md`).
 * Hermetic: a temp store made and removed here; invented words.
 */
import { afterEach, beforeEach, expect, setSystemTime, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { foldedOver, headOf, labelHead } from "../src/core/recall/index.js";
import { settle } from "../src/core/reconsolidation.js";
import { holdForRemoval } from "../src/core/removal-hold.js";
import { PRUNE_ARCHIVE_REASON } from "../src/core/sleep/index.js";
import { Store } from "../src/core/store/index.js";
import { FOLD_SOURCE } from "../src/core/types.js";

let dir: string;
let store: Store;
let clock = Date.parse("2026-10-30T15:00:00.000Z");
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "cp-earlier-grid-"));
  store = Store.open({ dir });
});
afterEach(() => {
  setSystemTime();
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

type Edge = "changed" | "fold" | "corrected";
type State = "live" | "forgotten" | "held";
/** One newer memory: how it came to stand over the one before it, and what became of it. Corrected is said by the next one's edge. */
interface Hop {
  readonly edge: Edge;
  readonly state: State;
}
/** `back`: the last settled back under X, by the newest settle or by one older than the chain. `beside`: an older replacement of X, before the chain. */
interface Case {
  readonly hops: readonly Hop[];
  readonly back?: "newest" | "oldest";
  readonly beside?: State;
  /** Moved back by a pair the dream flagged BEFORE the chain's last settle, and settled after it. (A correction closes such a flag.) */
  readonly flagged?: true;
}

const NAMES = ["P", "N", "M"];
const wasCorrected = (c: Case, i: number): boolean => c.hops[i + 1]?.edge === "corrected";
const stateOf = (c: Case, i: number): string => (wasCorrected(c, i) ? "corrected" : (c.hops[i] as Hop).state);
const nameOf = (c: Case): string =>
  `X${c.hops.map((h, i) => ` ${h.edge === "fold" ? "~" : h.edge === "corrected" ? "!" : ">"} ${NAMES[i] as string} ${stateOf(c, i)}`).join("")}${c.back === undefined ? "" : ` > X (${c.back}${c.flagged === true ? ", flagged first" : ""})`}${c.beside === undefined ? "" : `; before, > B ${c.beside}`}`;

function cases(): Case[] {
  const chains = (n: number): Hop[][] => {
    if (n === 0) return [[]];
    return chains(n - 1).flatMap((c) =>
      (c.length === 0 ? (["changed", "fold"] as const) : (["changed", "fold", "corrected"] as const)).flatMap((edge) =>
        (["live", "forgotten", "held"] as const)
          // A corrected one is gone whatever else happened to it: build that once.
          .filter(() => edge !== "corrected" || c[c.length - 1]?.state === "live")
          .map((state) => [...c, { edge, state }]),
      ),
    );
  };
  const out: Case[] = [];
  for (const n of [1, 2, 3]) {
    for (const hops of chains(n)) {
      out.push({ hops });
      if (n === 1) for (const beside of ["live", "forgotten", "held"] as const) out.push({ hops, beside });
      if (n > 1) for (const back of ["newest", "oldest"] as const) out.push({ hops, back }, ...(back === "newest" && hops[n - 1]?.edge !== "corrected" ? [{ hops, back, flagged: true as const }] : []));
    }
  }
  return out;
}

function build(c: Case): { x: string; ids: Map<string, string> } {
  const put = (title: string): string => store.put({ type: "memory", kind: "fact", title, body: `${title}: the kettle is on shelf ${String(clock)}.` });
  const over = (holds: string, under: string, edge: Edge): void => {
    setSystemTime(new Date((clock += 1_000)));
    const how = edge === "corrected" ? "corrected" : "changed";
    expect(settle(store, { holds, over: under, how, actor: "owner" }, edge === "fold" ? { source: FOLD_SOURCE } : {})).toMatchObject({ ok: true });
  };
  const x = put("X");
  const ids = new Map([["X", x]]);
  if (c.beside !== undefined) ids.set("B", put("B"));
  c.hops.forEach((_, i) => ids.set(NAMES[i] as string, put(NAMES[i] as string)));
  const at = (i: number): string => (i < 0 ? x : (ids.get(NAMES[i] as string) as string));
  const last = c.hops.length - 1;
  if (c.back === "oldest") over(x, at(last), "changed");
  if (c.beside !== undefined) over(ids.get("B") as string, x, "changed");
  c.hops.forEach((h, i) => {
    if (c.flagged === true && i === last) {
      setSystemTime(new Date((clock += 1_000)));
      store.flagContradiction({ id: `ctr_${String(clock)}`, x, y: at(last), source: "dream", day: store.livedDay() });
    }
    over(at(i), at(i - 1), h.edge);
  });
  if (c.back === "newest") over(x, at(last), "changed");
  const become = (id: string, state: State): void => {
    if (state === "forgotten") store.archive(id, PRUNE_ARCHIVE_REASON);
    if (state === "held") hold(id);
  };
  if (c.beside !== undefined) become(ids.get("B") as string, c.beside);
  c.hops.forEach((h, i) => {
    if (!wasCorrected(c, i)) become(at(i), h.state);
  });
  return { x, ids };
}

/** Asked in chat to delete it: the store's own hold. */
function hold(id: string): void {
  holdForRemoval(store, id);
  expect(store.holdState(id)).not.toBeNull();
}

/** Why the two may differ, from the case alone; null when they may not. `ours` and `was` are a name and its words. */
function reason(c: Case, was: Label, ours: Label): string | null {
  const i = NAMES.indexOf(ours.of ?? "");
  const j = NAMES.indexOf(was.of ?? "");
  // Held ones and live ones are passed as `headOf` passes them; a gone one only when no fold came before it or led to it.
  const passable = (from: number, to: number): boolean =>
    c.hops.slice(from, to).every((_, k) => ["live", "held"].includes(stateOf(c, from + k)) || !c.hops.slice(0, from + k + 1).some((e) => e.edge === "fold"));
  const held = (n: string | null): boolean => (n === "B" ? c.beside === "held" : n !== null && (c.hops[NAMES.indexOf(n)] as Hop).state === "held");
  if (c.back === "newest") return ours.kind === "none" ? "moved back: X is current" : null;
  if (ours.of !== null && held(ours.of)) return null;
  if (was.of !== null && held(was.of)) {
    // Something else is named, or it is no longer said which.
    if (ours.kind === "unnamed") return "held: no longer named";
    if (ours.of === "B" || (ours.of !== null && i < j)) return "held: the one before it is named";
    if (ours.kind === "faded" && i > j && stateOf(c, i) === "forgotten" && passable(j + 1, i + 1)) return "held: the forgotten one after it is named";
  }
  if (ours.kind === "unnamed" && was.kind === "none" && c.hops.some((h, k) => stateOf(c, k) === "held" && passable(0, k))) return "past a gone one, a held one is not named";
  if (ours.kind === "now" && i > j && stateOf(c, i) === "live" && passable(j + 1, i)) return "past a gone one, a live one is named";
  if (ours.kind === "faded" && was.kind === "none" && (ours.of === "B" ? c.beside : stateOf(c, i)) === "forgotten" && !c.hops.slice(0, i + 1).some((e) => e.edge === "fold")) return "its replacement has faded";
  return null;
}

interface Label {
  readonly kind: "none" | "now" | "folded" | "faded" | "unnamed";
  readonly of: string | null;
}
const say = (l: Label): string => (l.of === null ? (l.kind === "none" ? "no label" : "a later version") : `${l.kind} ${l.of}`);

test("every difference from `headOf`'s label has a reason, and no case is worse", () => {
  const listed: string[] = [];
  const counted: Record<string, number> = {};
  const worse: string[] = [];
  const all = cases();
  for (const c of all) {
    const { x, ids } = build(c);
    const nameFor = (id: string): string => [...ids].find(([, v]) => v === id)?.[0] ?? "?";
    const h = headOf(store, x);
    const was: Label = h === null ? { kind: "none", of: null } : { kind: foldedOver(store, x, h) ? "folded" : "now", of: nameFor(h) };
    const l = labelHead(store, x);
    const ours: Label = l === null ? { kind: "none", of: null } : l.held === true ? { kind: "unnamed", of: null } : { kind: l.faded ? "faded" : l.folded ? "folded" : "now", of: nameFor(l.id) };
    if (l?.held === true) expect(l.folded).toBe(was.kind === "folded");
    if (say(was) === say(ours)) continue;
    const why = reason(c, was, ours);
    const line = `${nameOf(c)}: ${say(was)} -> ${say(ours)}`;
    if (why === null) worse.push(line);
    else counted[why] = (counted[why] ?? 0) + 1;
    if (c.hops.length < 3 && c.flagged !== true) listed.push(`${line} | ${why ?? "WORSE"}`);
  }
  setSystemTime();
  expect(worse).toEqual([]);
  expect({ cases: all.length, ...counted }).toMatchInlineSnapshot(`
    {
      "cases": 1320,
      "held: no longer named": 104,
      "held: the forgotten one after it is named": 14,
      "held: the one before it is named": 76,
      "its replacement has faded": 72,
      "moved back: X is current": 360,
      "past a gone one, a held one is not named": 10,
      "past a gone one, a live one is named": 78,
    }
  `);
  expect(listed.join("\n")).toMatchInlineSnapshot(`
    "X > P forgotten: no label -> faded P | its replacement has faded
    X > P forgotten; before, > B live: no label -> faded P | its replacement has faded
    X > P forgotten; before, > B forgotten: no label -> faded P | its replacement has faded
    X > P forgotten; before, > B held: no label -> faded P | its replacement has faded
    X > P held: now P -> a later version | held: no longer named
    X > P held; before, > B live: now P -> now B | held: the one before it is named
    X > P held; before, > B forgotten: now P -> faded B | held: the one before it is named
    X > P held; before, > B held: now P -> a later version | held: no longer named
    X ~ P held: folded P -> a later version | held: no longer named
    X ~ P held; before, > B live: folded P -> now B | held: the one before it is named
    X ~ P held; before, > B forgotten: folded P -> faded B | held: the one before it is named
    X ~ P held; before, > B held: folded P -> a later version | held: no longer named
    X > P live > N live > X (newest): now N -> no label | moved back: X is current
    X > P live > N forgotten > X (newest): now P -> no label | moved back: X is current
    X > P live > N held: now N -> now P | held: the one before it is named
    X > P live > N held > X (newest): now N -> no label | moved back: X is current
    X > P live > N held > X (oldest): now N -> now P | held: the one before it is named
    X > P live ~ N live > X (newest): now N -> no label | moved back: X is current
    X > P live ~ N forgotten > X (newest): now P -> no label | moved back: X is current
    X > P live ~ N held: now N -> now P | held: the one before it is named
    X > P live ~ N held > X (newest): now N -> no label | moved back: X is current
    X > P live ~ N held > X (oldest): now N -> now P | held: the one before it is named
    X > P corrected ! N live: no label -> now N | past a gone one, a live one is named
    X > P corrected ! N live > X (oldest): no label -> now N | past a gone one, a live one is named
    X > P corrected ! N forgotten: no label -> faded N | its replacement has faded
    X > P corrected ! N forgotten > X (oldest): no label -> faded N | its replacement has faded
    X > P corrected ! N held: no label -> a later version | past a gone one, a held one is not named
    X > P corrected ! N held > X (oldest): no label -> a later version | past a gone one, a held one is not named
    X > P forgotten > N live: no label -> now N | past a gone one, a live one is named
    X > P forgotten > N live > X (oldest): no label -> now N | past a gone one, a live one is named
    X > P forgotten > N forgotten: no label -> faded N | its replacement has faded
    X > P forgotten > N forgotten > X (oldest): no label -> faded N | its replacement has faded
    X > P forgotten > N held: no label -> faded P | its replacement has faded
    X > P forgotten > N held > X (oldest): no label -> faded P | its replacement has faded
    X > P forgotten ~ N live: no label -> now N | past a gone one, a live one is named
    X > P forgotten ~ N live > X (oldest): no label -> now N | past a gone one, a live one is named
    X > P forgotten ~ N forgotten: no label -> faded P | its replacement has faded
    X > P forgotten ~ N forgotten > X (oldest): no label -> faded P | its replacement has faded
    X > P forgotten ~ N held: no label -> faded P | its replacement has faded
    X > P forgotten ~ N held > X (oldest): no label -> faded P | its replacement has faded
    X > P held > N live > X (newest): now N -> no label | moved back: X is current
    X > P held > N forgotten: now P -> faded N | held: the forgotten one after it is named
    X > P held > N forgotten > X (newest): now P -> no label | moved back: X is current
    X > P held > N forgotten > X (oldest): now P -> faded N | held: the forgotten one after it is named
    X > P held > N held: now N -> a later version | held: no longer named
    X > P held > N held > X (newest): now N -> no label | moved back: X is current
    X > P held > N held > X (oldest): now N -> a later version | held: no longer named
    X > P held ~ N live > X (newest): now N -> no label | moved back: X is current
    X > P held ~ N forgotten: now P -> a later version | held: no longer named
    X > P held ~ N forgotten > X (newest): now P -> no label | moved back: X is current
    X > P held ~ N forgotten > X (oldest): now P -> a later version | held: no longer named
    X > P held ~ N held: now N -> a later version | held: no longer named
    X > P held ~ N held > X (newest): now N -> no label | moved back: X is current
    X > P held ~ N held > X (oldest): now N -> a later version | held: no longer named
    X ~ P live > N live > X (newest): now N -> no label | moved back: X is current
    X ~ P live > N forgotten > X (newest): folded P -> no label | moved back: X is current
    X ~ P live > N held: now N -> folded P | held: the one before it is named
    X ~ P live > N held > X (newest): now N -> no label | moved back: X is current
    X ~ P live > N held > X (oldest): now N -> folded P | held: the one before it is named
    X ~ P live ~ N live > X (newest): now N -> no label | moved back: X is current
    X ~ P live ~ N forgotten > X (newest): folded P -> no label | moved back: X is current
    X ~ P live ~ N held: now N -> folded P | held: the one before it is named
    X ~ P live ~ N held > X (newest): now N -> no label | moved back: X is current
    X ~ P live ~ N held > X (oldest): now N -> folded P | held: the one before it is named
    X ~ P held > N live > X (newest): now N -> no label | moved back: X is current
    X ~ P held > N forgotten: folded P -> a later version | held: no longer named
    X ~ P held > N forgotten > X (newest): folded P -> no label | moved back: X is current
    X ~ P held > N forgotten > X (oldest): folded P -> a later version | held: no longer named
    X ~ P held > N held: now N -> a later version | held: no longer named
    X ~ P held > N held > X (newest): now N -> no label | moved back: X is current
    X ~ P held > N held > X (oldest): now N -> a later version | held: no longer named
    X ~ P held ~ N live > X (newest): now N -> no label | moved back: X is current
    X ~ P held ~ N forgotten: folded P -> a later version | held: no longer named
    X ~ P held ~ N forgotten > X (newest): folded P -> no label | moved back: X is current
    X ~ P held ~ N forgotten > X (oldest): folded P -> a later version | held: no longer named
    X ~ P held ~ N held: now N -> a later version | held: no longer named
    X ~ P held ~ N held > X (newest): now N -> no label | moved back: X is current
    X ~ P held ~ N held > X (oldest): now N -> a later version | held: no longer named"
  `);
}, 120_000);
