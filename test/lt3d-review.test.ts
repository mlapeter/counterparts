/**
 * LT3-D, the review of #886: the hold must not take a memory down with it.
 *
 *   1. A held chain head would inhibit the earlier version it stands for; when
 *      that earlier one is an owner preference, the head is exempt.
 *   2. A loud-eligible memory the hold takes after it misses the loud slot hides
 *      no near-duplicate twin and no quiet pointer.
 *
 * Hermetic: the gate is built by hand (2); the chain on a fresh temp store (1).
 */
import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { Candidate } from "../src/core/recall/activate.js";
import { gate } from "../src/core/recall/gate.js";
import { LT3D_ARM, RATED_EVENT_NAME, Recall } from "../src/core/recall/index.js";
import { freshGateState } from "../src/core/recall/session.js";
import { TUNABLES } from "../src/core/recall/tunables.js";
import { settle } from "../src/core/reconsolidation.js";
import { Store } from "../src/core/store/index.js";
import type { MemoryPhysics } from "../src/core/types.js";

function cand(id: string, body: string, activation: number, extra: Partial<Candidate> = {}): Candidate {
  return {
    id,
    kind: "fact",
    doc: { id, type: "memory", body } as Candidate["doc"],
    physics: { salience: { relevance: 0.5, emotional: 0, predictive: 0.5 } } as unknown as MemoryPhysics,
    strength: 1,
    sal: 0.5,
    mood: 0,
    cue: activation,
    temporal: 0,
    semantic: 0,
    arrival: 0,
    hops: 0,
    activation,
    cueFraction: 1,
    matched: 1,
    trains: true,
    maxTier: "surfaced",
    ...extra,
  };
}

let dir: string | undefined;
afterEach(() => {
  if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
  dir = undefined;
});

describe("2. a loud-eligible held memory that falls to the quiet tier hides nothing", () => {
  const words = ["alpha", "bravo", "charlie", "delta", "echo"];
  const bg = [2, 3, 4, 5, 6, 2, 3, 4, 5, 6].map((a, i) => cand(`bg${i}`, `${words[i % 5]} note number ${i} kiwi${i}`, a));
  const top = cand("top", "The orchard ladder leans on the north wall by the shed.", 80);
  const held = cand("held", "Quokka builds use the vermilion cache layer for every asset bundle.", 70);
  const twin = cand("twin", "Quokka builds use the vermilion cache layer for every asset bundle now.", 60);
  const run = (apply: boolean) =>
    gate(
      { candidates: [...bg, top, held, twin], state: freshGateState("s"), storeSize: 200, affectStated: false, turn: 1, hold: { ids: new Set(["held"]), apply } },
      { ...TUNABLES, MAX_SURFACED: 1 },
    );
  const verdict = (r: ReturnType<typeof gate>, id: string) => r.verdicts.find((v) => v.id === id)?.verdict;

  test("treatment: top loud, held held, its twin shown quiet (not inhibited)", () => {
    const r = run(true);
    expect(verdict(r, "top")).toBe("surfaced");
    expect(verdict(r, "held")).toBe("held");
    expect(verdict(r, "twin")).toBe("footnoted");
    expect(r.held).toEqual(["held"]);
  });

  test("control: shown as today (the twin inhibited by the memory that shows), logged the same", () => {
    const r = run(false);
    expect(verdict(r, "held")).toBe("footnoted");
    expect(verdict(r, "twin")).toBe("inhibited");
    expect(r.held).toEqual(["held"]);
  });
});

describe("1. a held chain head never takes an exempt earlier version down", () => {
  test("the earlier one is Mike's preference: the head is exempt, and it shows", () => {
    dir = mkdtempSync(join(tmpdir(), "counterparts-lt3d-review-"));
    const store = Store.open({ dir });
    try {
      for (const d of ["2026-12-01", "2026-12-02"]) store.advanceClock(d);
      const put = (body: string, over: Record<string, unknown> = {}): string => {
        const day = store.livedDay();
        return store.put({ type: "memory", kind: "fact", body, salience: { relevance: 0.6, emotional: 0.2, predictive: 0.6 }, physics: { birthDay: day, lastUsedDay: day }, ...over });
      };
      for (const body of [
        "Ran the morning loop around the reservoir before breakfast.",
        "The tax filing deadline moved to October this year.",
        "The garage door opener needs a new battery soon.",
        "Rebasing keeps the history readable for reviewers.",
        "The neighbour's cat sits on the fence every evening.",
        "Bought hiking boots that finally fit properly.",
        "The library closes early on Sundays now.",
        "Wrote a short letter to an old teacher.",
        "The kitchen tap drips when the pressure is high.",
        "Set up a standing desk in the spare bedroom.",
        "The bus route changed and adds ten minutes.",
        "Started keeping receipts in one envelope.",
      ]) put(body);
      const earlier = put("Mike: never put paste-ready text in quote blocks for the release notes.", { saidBy: "owner", about: "us" });
      const head = put("Release notes: paste-ready text goes plain, and links stay bare.");
      expect(settle(store, { holds: head, over: earlier, how: "changed", actor: "owner" }).ok).toBe(true);
      const day = store.livedDay();
      for (const s of ["e1", "e2"]) {
        store.appendEvent({ name: RATED_EVENT_NAME, day, ref: s, payload: { session: s, ratings: [{ id: head, score: 1, lane: "footnotes", drewOn: false }] } });
      }
      const r = new Recall({ store }).build({
        sessionId: "now",
        text: "the paste-ready release notes and quote blocks",
        arms: { arms: { [LT3D_ARM]: "new" }, would: {} },
      });
      const shown = [...r.decision.surfaced, ...r.decision.footnotes];
      expect(shown.some((id) => id === head || id === earlier)).toBe(true);
      expect(r.decision.verdicts.find((v) => v.id === head)?.verdict).not.toBe("held");
      expect(r.decision.lt3d?.held ?? []).not.toContain(head);
      // Eligible by its ratings, exempt because it stands for Mike's preference.
      expect(r.decision.lt3d?.exempt).toEqual([head]);
    } finally {
      store.close();
    }
  });
});
