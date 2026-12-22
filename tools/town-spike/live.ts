/**
 * LIVE ONE LIFE through the real memory: the product's own save door, per-turn
 * recall, end-of-session ratings and nightly cycle, on a fresh temp store. No
 * model anywhere: the words are canned, and the ratings a model would give come
 * from the hidden key, with noise.
 *
 * Not run: the dream, the reflection, the page writer, chapters, belief cards
 * (they need a model). Feelings are not simulated.
 */
import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmdirSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { Database } from "bun:sqlite";

import { Counterpart } from "../../src/core/counterpart.js";
import type { Embedder } from "../../src/core/store/index.js";
import { underLiveRoot } from "../harness/source.js";
import { luck } from "./rng.js";
import type { Fact, Life } from "./types.js";

/** What one shown memory truly was, by the key. */
export type Truth = "right" | "stale" | "stale-labelled" | "related" | "noise";
export interface Shown {
  readonly truth: Truth;
  /** The score the simulated session gave it, 0 to 3. */
  readonly score: number;
  readonly loud: boolean;
  /** Past the date it should have faded by. */
  readonly dead: boolean;
  readonly primedBy: string | null;
  readonly lifted: boolean;
  readonly via: string | null;
  /** Rated 0 or 1 in 2+ earlier sessions and never useful: what LT3-D would hold. */
  readonly holdable: boolean;
  /** Work written in this folder, or in another one; null when it is not work. */
  readonly work: "home" | "crossing" | null;
}
export interface TurnLine {
  readonly day: number;
  readonly wants: number;
  /** Wanted facts in front of the session (shown now or earlier in it). */
  readonly got: number;
  /** Wanted facts that had an earlier version. */
  readonly changed: boolean;
  readonly filler: boolean;
  readonly shown: Shown[];
  readonly ms: number;
}
export interface LifeResult {
  readonly id: string;
  readonly turns: TurnLine[];
  readonly saves: number;
  readonly refusedSaves: Record<string, number>;
  readonly declared: number;
  readonly replacedFacts: number;
  readonly seconds: number;
  readonly split: { recall: number; save: number; rate: number; night: number };
  readonly counts: Record<string, number>;
  readonly held: number;
}

export interface LiveOptions {
  readonly workRoot: string;
  readonly embed: Embedder;
  /** LT3-D, rebuilt here from its write-up (the product's code for it is gone). */
  readonly hold?: boolean;
}

const at = (date: string, minutes: number): number => Date.parse(`${date}T08:00:00Z`) + minutes * 60_000;

/** Remove a store we made, file by file, by its own path. */
function removeTree(dir: string): void {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) removeTree(p); else unlinkSync(p);
  }
  rmdirSync(dir);
}

export async function live(life: Life, opts: LiveOptions): Promise<LifeResult> {
  mkdirSync(opts.workRoot, { recursive: true });
  const dir = mkdtempSync(join(realpathSync(opts.workRoot), "town-"));
  if (underLiveRoot(dir, process.env)) throw new Error("refusing: under the live store");
  let clock = at((life.days[0] as { date: string }).date, 0);
  const started = performance.now();
  const split = { recall: 0, save: 0, rate: 0, night: 0 };
  const c = Counterpart.open({ dir, budgetBytes: 9_000, now: () => clock, timeZone: "UTC", retentionDays: 400, embed: opts.embed, snapshotsDir: join(dir, "snaps") });
  const byKey = new Map(life.facts.map((f) => [f.key, f] as const));
  const idOf = new Map<string, string>();
  const factOf = new Map<string, Fact>();
  const folderOf = new Map<string, string>();
  /** key -> the key that replaced it, once the replacing one is saved. */
  const replacedBy = new Map<string, string>();
  const turns: TurnLine[] = [];
  const refused: Record<string, number> = {};
  /** LT3-D's memory: per memory, sessions that rated it 0-1 (with their day), and the last useful day. */
  const low = new Map<string, { day: number }[]>();
  const useful = new Map<string, number>();
  let saves = 0, declared = 0, heldCount = 0, sessionNo = 0;
  let current: Counterpart | null = c;
  try {
    for (let d = 0; d < life.days.length; d++) {
      const day = life.days[d]!;
      clock = at(day.date, 0);
      if (d > 0) {
        const t0 = performance.now();
        await c.sessionEnd({ date: day.date, sweep: { skipped: "not-opted-in" } });
        split.night += performance.now() - t0;
      }
      const lived = c.store.livedDay();
      for (let s = 0; s < day.sessions.length; s++) {
        const ses = day.sessions[s]!;
        const session = `${life.id}-s${String(sessionNo++)}`;
        let minute = 10 + s * 180;
        /** Everything this session has been shown, with what it was at its best. */
        const seen = new Map<string, Truth>();
        const scores = new Map<string, number>();
        for (const ev of ses.events) {
          minute += 2;
          clock = at(day.date, minute);
          if (ev.t === "save") {
            const f = byKey.get(ev.fact) as Fact;
            const old = f.replaces === undefined ? undefined : idOf.get(f.replaces);
            // The writer links the old version when it has it in view, or now and then when the save's own hints name it.
            const links = old !== undefined && (seen.has(old) ? luck(life.id, f.key, "link") < 0.85 : luck(life.id, f.key, "link") < 0.35);
            const t0 = performance.now();
            const content = f.body.replace(/\{\{(\w+)\}\}/g, (_, k: string) => idOf.get(k) ?? "the earlier note");
            const out = await c.submitJot(
              { content, title: f.title, kind: f.kind, ...(f.claimed === undefined ? {} : { claimed: f.claimed }), ...(links ? { updates: old, how: "changed" } : {}) },
              { session, scope: ses.folder, at: day.date, about: f.about, facts: { saidBy: f.saidBy }, ...(f.tags === undefined ? {} : { tags: f.tags }) },
            );
            if (out.deposited && out.memoryId !== null) {
              c.store.setAbout(out.memoryId, f.about, { by: "writer" });
              idOf.set(f.key, out.memoryId); factOf.set(out.memoryId, f); folderOf.set(out.memoryId, ses.folder); saves++;
              if (links) declared++;
            } else refused[out.reason] = (refused[out.reason] ?? 0) + 1;
            if (f.replaces !== undefined) replacedBy.set(f.replaces, f.key);
            split.save += performance.now() - t0;
            continue;
          }
          let echo: Set<string> | undefined;
          if (opts.hold === true) {
            echo = new Set(c.store.sessionMemoryIds(session));
            for (const [id, rows] of low) if (holdable(rows, useful.get(id), lived, factOf.get(id))) echo.add(id);
          }
          const t0 = performance.now();
          const { injection, decision } = c.recallForTurn({ sessionId: session, text: ev.text, ...(echo === undefined ? {} : { echo }) }, { at: day.date, scope: ses.folder, attended: true });
          const ms = performance.now() - t0;
          split.recall += ms;
          if (echo !== undefined) heldCount += decision.verdicts.filter((v) => v.verdict === "echo-skipped" && low.has(v.id)).length;
          const wants = new Set(ev.wants);
          const olderOfWanted = new Set<string>();
          for (const [o] of replacedBy) { let k: string | undefined = o; while (k !== undefined) { k = replacedBy.get(k); if (k !== undefined && wants.has(k)) olderOfWanted.add(o); } }
          const verdictOf = new Map(decision.verdicts.map((v) => [v.id, v] as const));
          const shown: Shown[] = [];
          for (const [loud, ids] of [[true, decision.surfaced], [false, decision.footnotes]] as const) for (const id of ids) {
            const f = factOf.get(id);
            if (f === undefined) continue; // a starter memory
            const line = injection.split("\n").find((l) => l.includes(f.title)) ?? "";
            const stale = replacedBy.has(f.key);
            const near = olderOfWanted.has(f.key) || (ev.topic !== null && f.topic === ev.topic);
            const truth: Truth = wants.has(f.key) ? "right" : stale && near ? (/Earlier \(now/.test(line) ? "stale-labelled" : "stale") : near ? "related" : "noise";
            const x = luck(life.id, session, id, "score");
            const score = truth === "right" ? (x < 0.45 ? 3 : x < 0.92 ? 2 : 1) : truth === "noise" ? (x < 0.78 ? 0 : 1) : truth === "related" ? (x < 0.12 ? 0 : x < 0.65 ? 1 : 2) : x < 0.4 ? 0 : 1;
            const prior = scores.get(id);
            if (prior === undefined || score > prior) scores.set(id, score);
            if (seen.get(id) !== "right") seen.set(id, truth);
            const v = verdictOf.get(id);
            shown.push({
              truth, score, loud, dead: truth !== "right" && f.deadAfter !== undefined && day.date > f.deadAfter,
              primedBy: v?.primed?.by ?? null, lifted: v?.primed?.lifted === true, via: v?.via ?? null,
              work: f.about !== "work" ? null : folderOf.get(id) === ses.folder ? "home" : "crossing",
              holdable: !loud && holdable(low.get(id) ?? [], useful.get(id), lived, f),
            });
          }
          const wantedIds = [...wants].map((k) => idOf.get(k)).filter((x): x is string => x !== undefined);
          // A wanted fact shown earlier in this session is still in front of the model.
          const got = wantedIds.filter((id) => { const has = seen.has(id); if (has) scores.set(id, Math.max(scores.get(id) ?? 0, luck(life.id, session, id, "score") < 0.45 ? 3 : 2)); return has; }).length;
          turns.push({ day: lived, wants: wantedIds.length, got, changed: olderOfWanted.size > 0, filler: ev.topic === null, shown, ms });
        }
        // The session's end: it scores what it was shown (85% of it, as live does).
        clock = at(day.date, minute + 3);
        const t0 = performance.now();
        const rated = [...scores].filter(([id]) => luck(life.id, session, id, "rated") < 0.85);
        if (rated.length > 0) {
          const drew = rated.filter(([, x]) => x === 3).map(([id]) => id).slice(0, 3);
          c.creditDrewOn(session, drew, { at: day.date });
          c.rateShown(session, rated.map(([id, score]) => ({ id, score })), { drewOn: drew, at: day.date });
          for (const [id, x] of rated) {
            if (x >= 2) useful.set(id, lived);
            else { const rows = low.get(id) ?? []; rows.push({ day: lived }); low.set(id, rows); }
          }
        }
        c.applyPendingAssociations({ session });
        split.rate += performance.now() - t0;
      }
    }
    c.close(); current = null;
    const db = new Database(join(dir, "counterparts.sqlite"), { readonly: true });
    const n = (sql: string): number => { try { return (db.query(sql).get() as { n: number }).n; } catch { return -1; } };
    const counts = {
      live: n("SELECT COUNT(*) n FROM memories WHERE type='memory' AND archived=0"),
      pruned: n("SELECT COUNT(*) n FROM memories WHERE archived=1 AND archived_reason='pruned'"),
      core: n("SELECT COUNT(*) n FROM memories WHERE band='identity' AND type='memory' AND archived=0"),
      edges: n("SELECT COUNT(*) n FROM edges"), cueEdges: n("SELECT COUNT(*) n FROM cue_edges"),
      rated: n("SELECT COUNT(*) n FROM events WHERE name='recall.rated'"),
      habituationCut: n("SELECT COALESCE(SUM(json_extract(payload,'$.habituationCut')),0) n FROM events WHERE name='recall.decision'"),
      settled: n("SELECT COUNT(*) n FROM contradictions"),
    };
    db.close();
    return { id: life.id, turns, saves, refusedSaves: refused, declared, replacedFacts: replacedBy.size, seconds: (performance.now() - started) / 1000, split, counts, held: heldCount };
  } finally {
    current?.close();
    removeTree(dir);
  }
}

/** LT3-D's rule as its write-up states it: 0-1 in 2+ sessions in 14 lived days, nothing useful in 30, the newest under 7 old, owner preferences exempt. */
function holdable(rows: readonly { day: number }[], usefulOn: number | undefined, day: number, f: Fact | undefined): boolean {
  if (f === undefined || (f.saidBy === "owner" && (f.about === "owner" || f.about === "us")) || f.tags?.includes("preference") === true) return false;
  if (usefulOn !== undefined && day - usefulOn <= 30) return false;
  const recent = rows.filter((r) => day - r.day < 14);
  return recent.length >= 2 && day - (recent[recent.length - 1] as { day: number }).day < 7;
}
