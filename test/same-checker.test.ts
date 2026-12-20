/**
 * SAME — the offline sameness checker (`src/core/sleep/same.ts`) and its eval
 * tool (`tools/same-eval.ts`). Every memory here is INVENTED. The pure checker
 * needs no store at all; the tool test builds a tiny temp store and removes it.
 *
 * The cases are the traps the design names: similarity finds candidates,
 * particulars decide. son/daughter, Tuesday/Thursday, like/don't like, 2 of 3
 * vs 3 of 3, 0.4.8 vs 0.4.9 must stay apart however close the wording; one
 * event told by two seats merges; "not done" then "done" and a headline
 * reworded minutes later are newer; experiences and linked pairs are skipped.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { compareParticulars, extractParticulars, sameVerdict } from "../src/core/sleep/same.js";
import type { SameJudgeOpinion, SameMemory, SamePairInput } from "../src/core/sleep/same.js";

const T0 = Date.parse("2026-11-03T15:00:00Z");
const MIN = 60_000;

let n = 0;
function mem(body: string, over: Partial<SameMemory> = {}): SameMemory {
  n += 1;
  return {
    id: `mem_${String(n).padStart(12, "0")}`,
    type: "memory",
    kind: "fact",
    source: "authored",
    title: null,
    body,
    saidBy: null,
    folder: "/work/alpha",
    session: `seat-${n}`,
    createdAt: T0,
    eventDay: null,
    people: [],
    updates: null,
    experience: false,
    ...over,
  };
}

function pair(a: SameMemory, b: SameMemory, cosine: number, linkedBy: string | null = null): SamePairInput {
  return { a, b, cosine, linkedBy };
}

/** Two independent judge samples with the same opinion (a merge or newer needs two). */
function samples(o: SameJudgeOpinion): SameJudgeOpinion[] {
  return [o, o];
}

/** The pair with two judge samples saying merge/high of the given kind. */
function judgedMerge(p: SamePairInput, kind = "same-event"): SamePairInput {
  return { ...p, judge: samples({ verdict: "merge", confidence: "high", keep: null, decidedBy: kind }) };
}

describe("particulars", () => {
  test("pulls versions, days, times, refs, commits, fractions and kin out of prose", () => {
    const p = extractParticulars(
      "11-03 14:05: released 0.4.8 (PR #212, commit 9fa31c2b) after 2 of 3 checks; my son watched. Run 4b next Thursday.",
    );
    expect([...p.versions]).toEqual(["0.4.8"]);
    expect([...p.days]).toEqual(["11-03"]);
    expect([...p.times]).toEqual(["14:05"]);
    expect([...p.refs]).toEqual(["212"]);
    expect([...p.shas]).toEqual(["9fa31c2"]);
    expect([...p.fractions]).toEqual(["2/3"]);
    expect([...p.kin]).toEqual(["son"]);
    expect([...p.runs]).toEqual(["run4b"]);
    expect([...p.weekdays]).toEqual(["thu"]);
  });

  test("a version's digits are not read again as a value or a number", () => {
    const p = extractParticulars("Shipped 1.2.3 today.");
    expect(p.decimals.size).toBe(0);
    expect(p.numbers.size).toBe(0);
  });

  test("a detail only one side names is a union, not a conflict", () => {
    const a = extractParticulars("Backup finished 11-03 at 14:05.");
    const b = extractParticulars("Backup finished 11-03.");
    expect(compareParticulars(a, b).conflict).toBeNull();
  });
});

describe("keep apart: the particular differs, however close the words", () => {
  test("son vs daughter", () => {
    const a = mem("Dana's son went skiing on Tuesday at the north hill.");
    const b = mem("Dana's daughter went skiing on Tuesday at the north hill.", { createdAt: T0 + 5 * MIN });
    const v = sameVerdict(pair(a, b, 0.96));
    expect(v.verdict).toBe("apart");
    expect(v.decidedBy).toBe("who:kin");
  });

  test("Tuesday vs Thursday", () => {
    const a = mem("Dana's son went skiing on Tuesday at the north hill.");
    const b = mem("Dana's son went skiing on Thursday at the north hill.", { createdAt: T0 + 5 * MIN });
    const v = sameVerdict(pair(a, b, 0.97));
    expect(v.verdict).toBe("apart");
    expect(v.decidedBy).toBe("when:weekday");
  });

  test("like vs don't like", () => {
    const a = mem("Robin likes the new trail map on 11-03.");
    const b = mem("Robin doesn't like the new trail map on 11-03.", { createdAt: T0 + 5 * MIN });
    const v = sameVerdict(pair(a, b, 0.95));
    expect(v.verdict).toBe("apart");
    expect(v.decidedBy).toBe("yes-no:attitude");
  });

  test("2 of 3 vs 3 of 3", () => {
    const a = mem("Nightly checks on 11-03: 2 of 3 passed.");
    const b = mem("Nightly checks on 11-03: 3 of 3 passed.", { createdAt: T0 + 5 * MIN });
    const v = sameVerdict(pair(a, b, 0.98));
    expect(v.verdict).toBe("apart");
    expect(v.decidedBy).toBe("how-many:fraction");
  });

  test("0.4.8 vs 0.4.9 (a templated release row)", () => {
    const a = mem("Release 0.4.8 published to the registry on 11-03.");
    const b = mem("Release 0.4.9 published to the registry on 11-03.", { createdAt: T0 + 5 * MIN });
    const v = sameVerdict(pair(a, b, 0.97));
    expect(v.verdict).toBe("apart");
    expect(v.decidedBy).toBe("which:version");
  });

  test.each([
    ["two vs three", "On 11-03 two volunteers cleared the river trail after lunch.", "On 11-03 three volunteers cleared the river trail after lunch."],
    ["12 vs 14", "Weekly metrics 11-03: 12 people active on the board this week.", "Weekly metrics 11-03: 14 people active on the board this week."],
    ["3 vs 4", "Nightly checks on 11-03: 3 passed and the report went to the board.", "Nightly checks on 11-03: 4 passed and the report went to the board."],
    ["kitchen vs bathroom", "On 11-03 the kitchen sink started leaking again overnight.", "On 11-03 the bathroom sink started leaking again overnight."],
    ["planned vs published", "The 11-03 newsletter about the trail opening is planned for the morning.", "The 11-03 newsletter about the trail opening is published for the morning."],
    ["one name for another", "On 11-03 Avery confirmed the venue booking for the spring dinner.", "On 11-03 Robin confirmed the venue booking for the spring dinner."],
    ["2pm vs 4pm", "Dentist appointment on 11-03 at 2pm, the downtown office, bring the form.", "Dentist appointment on 11-03 at 4pm, the downtown office, bring the form."],
  ])("a one-for-one swap stays apart: %s", (_name, x, y) => {
    const a = mem(x, { session: "seat-a" });
    const b = mem(y, { session: "seat-b", createdAt: T0 + 5 * MIN });
    const v = sameVerdict(pair(a, b, 0.96));
    expect(v.verdict).toBe("apart");
  });

  test("two different days named", () => {
    const a = mem("Weekly metrics 11-03: 12 active.");
    const b = mem("Weekly metrics 11-10: 12 active.", { createdAt: T0 + 5 * MIN });
    expect(sameVerdict(pair(a, b, 0.97)).decidedBy).toBe("when:day");
  });

  test("resolved people that never meet", () => {
    const a = mem("Lunch at the cafe on 11-03 went long.", { people: ["sch_person_a"] });
    const b = mem("Lunch at the cafe on 11-03 went long.", { people: ["sch_person_b"], createdAt: T0 + MIN });
    expect(sameVerdict(pair(a, b, 0.99)).decidedBy).toBe("who:person");
  });

  test("a second topic rides along on one side (a strong anchor only it names)", () => {
    const a = mem("11-03 14:05: release 0.4.8 published; Avery confirmed.");
    const b = mem("11-03 14:05: release 0.4.8 published; Avery confirmed. Also PR #77 merged.", {
      createdAt: T0 + 5 * MIN,
    });
    const v = sameVerdict(pair(a, b, 0.93));
    expect(v.verdict).toBe("apart");
    expect(v.decidedBy).toBe("which:second-topic");
  });

  test("a second topic told in words (a prose bundle) keeps the pair apart", () => {
    const a = mem("On 11-03 at 14:05 Avery approved the spring dinner menu and the venue booking.", { session: "seat-a" });
    const b = mem(
      "On 11-03 at 14:05 Avery approved the spring dinner menu and venue booking. The garage door opener needs new batteries before winter weather arrives.",
      { session: "seat-b", createdAt: T0 + 4 * MIN },
    );
    const v = sameVerdict(pair(a, b, 0.9));
    expect(v.verdict).toBe("apart");
    expect(v.decidedBy).toBe("which:second-topic-prose");
  });

  test("one seat writing sibling rows a moment apart, each about its own item", () => {
    const a = mem("Closed in the weekly sort: already done.", { session: "seat-x", updates: "mem_aaaaaaaaaaaa" });
    const b = mem("Closed in the weekly sort: already done.", {
      session: "seat-x",
      updates: "mem_bbbbbbbbbbbb",
      createdAt: T0 + 2_000,
    });
    expect(sameVerdict(pair(a, b, 0.99)).decidedBy).toBe("which:batch-sibling");
  });

  test("close wording but nothing particular shared is not enough", () => {
    const a = mem("The coffee machine on the third floor is broken again.");
    const b = mem("The coffee machine upstairs is broken again.", { createdAt: T0 + 5 * MIN });
    expect(sameVerdict(pair(a, b, 0.9)).verdict).toBe("apart");
  });

  test("written days apart and not a near copy", () => {
    const a = mem("Backup on 11-03 at 14:05 finished.");
    const b = mem("The 11-03 14:05 backup finished fine.", { createdAt: T0 + 3 * 86_400_000 });
    expect(sameVerdict(pair(a, b, 0.9)).decidedBy).toBe("when:written-apart");
  });
});

describe("merge: one event told by two seats", () => {
  test("different words, the same particulars, minutes apart", () => {
    const a = mem("Release 0.4.8 went out to npm on 11-03 at 14:05; Avery said it is published.", { session: "seat-a" });
    const b = mem("11-03 14:05: npm publish of 0.4.8 done (Avery confirmed it is published) and the smoke install passed.", {
      session: "seat-b",
      createdAt: T0 + 6 * MIN,
    });
    // Arithmetic alone never merges a looser tier: it waits for the judge.
    const off = sameVerdict(pair(a, b, 0.88));
    expect(off.verdict).toBe("apart");
    expect(off.decidedBy).toBe("needs-judge:close-and-shared");
    expect(off.judgeable).toBe(true);
    const v = sameVerdict(judgedMerge(pair(a, b, 0.88)));
    expect(v.verdict).toBe("merge");
    expect(v.decidedBy).toBe("judge:same-event");
    expect(v.keep).toBe(b.id);
  });

  test("further in meaning, held together by a shared strong anchor", () => {
    const a = mem("Deploy of commit 3be0f7a2 on 11-03 at 09:40, page checked.", { session: "seat-a" });
    const b = mem("Checked the site after the 09:40 deploy (3be0f7a2) on 11-03: clean.", {
      session: "seat-b",
      createdAt: T0 + 20 * MIN,
    });
    expect(sameVerdict(pair(a, b, 0.78)).decidedBy).toBe("needs-judge:anchored");
    const v = sameVerdict(judgedMerge(pair(a, b, 0.78)));
    expect(v.verdict).toBe("merge");
  });

  test("carry names the kinds of particular only the other side holds, never its text", () => {
    const a = mem("Backup on 11-03 finished; Avery checked it.", { session: "seat-a" });
    const b = mem("Backup on 11-03 at 14:05 finished; Avery checked it and it was fine overall.", {
      session: "seat-b",
      createdAt: T0 + MIN,
    });
    const v = sameVerdict(judgedMerge(pair(a, b, 0.9)));
    expect(v.verdict).toBe("merge");
    expect(v.keep).toBe(b.id);
    expect(v.carry).toBeNull();
    const w = sameVerdict(judgedMerge(pair(b, mem("Backup on 11-03 at 14:05 finished.", { createdAt: T0 + MIN }), 0.9)));
    expect(w.verdict).toBe("merge");
    expect(w.keep).toBe(b.id);
  });
});

describe("newer: a later state, never a blind merge", () => {
  test("not done, then done (same seat)", () => {
    const a = mem("The 11-03 restore drill is not done yet.", { session: "seat-a" });
    const b = mem("The 11-03 restore drill is done.", { session: "seat-a", createdAt: T0 + 2 * 3_600_000 });
    // Arithmetic finds the moved yes/no and marks the pair; never a merge.
    const v = sameVerdict(pair(a, b, 0.9));
    expect(v.verdict).toBe("apart");
    expect(v.judgeable).toBe(true);
    expect(v.decidedBy).toBe("yes-no:status-moved");
    const on = sameVerdict({ ...pair(a, b, 0.9), judge: samples({ verdict: "newer", confidence: "high", keep: b.id, decidedBy: "status-moved" }) });
    expect(on.verdict).toBe("newer");
    expect(on.keep).toBe(b.id);
  });

  test("a headline reworded minutes later by the same seat", () => {
    const a = mem("Site launch for 11-03 moved to the afternoon slot.", { session: "seat-a", createdAt: T0 + 6 * MIN });
    const b = mem("Site launch for 11-03 now set for the afternoon.", { session: "seat-a" });
    const v = sameVerdict(pair(a, b, 0.93));
    expect(v.verdict).toBe("newer");
    expect(v.keep).toBe(a.id);
    expect(v.decidedBy).toBe("same-seat-rewrite");
  });

  test("the same seat with a looser match stays apart", () => {
    const a = mem("Site launch for 11-03 moved to the afternoon slot.", { session: "seat-a" });
    const b = mem("Site launch for 11-03: copy review still open.", { session: "seat-a", createdAt: T0 + 6 * MIN });
    expect(sameVerdict(pair(a, b, 0.8)).verdict).toBe("apart");
  });
});

describe("skip: not a candidate, or already settled elsewhere", () => {
  test("a chapter is never merged with the fact about the same moment", () => {
    const fact = mem("Release 0.4.8 published on 11-03 at 14:05.");
    const chapter = mem("Release 0.4.8 published on 11-03 at 14:05.", { source: "episode", kind: "self", experience: true });
    const v = sameVerdict(pair(fact, chapter, 0.99));
    expect(v.verdict).toBe("skip");
    expect(v.decidedBy).toBe("not-candidate:chapter");
  });

  test("reflections, dreams, episodes and schema rows are never candidates", () => {
    const fact = mem("Release 0.4.8 published on 11-03.");
    for (const over of [{ source: "reflection" }, { source: "dreamed" }, { type: "episode" }, { type: "schema" }]) {
      expect(sameVerdict(pair(fact, mem("Release 0.4.8 published on 11-03.", over), 1)).verdict).toBe("skip");
    }
  });

  test("a pair the store already links is skipped", () => {
    const a = mem("Release 0.4.8 published on 11-03.");
    const b = mem("Release 0.4.8 published on 11-03.", { session: "seat-z" });
    const v = sameVerdict(pair(a, b, 1, "updates"));
    expect(v.verdict).toBe("skip");
    expect(v.decidedBy).toBe("linked:updates");
  });
});

// ---------------------------------------------------------------------------
// The eval tool over a tiny temp store
// ---------------------------------------------------------------------------

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function buildStore(cos12 = 0.96): string {
  const dir = mkdtempSync(join(tmpdir(), "same-eval-"));
  dirs.push(dir);
  const db = new Database(join(dir, "counterparts.sqlite"));
  db.exec(`
    create table memories (id text primary key, type text, kind text, source text, title text, body text,
      said_by text, origin_scope text, origin_session text, created_at integer, happened_on text, event_date text,
      occurred_on text, meta text not null default '{}', archived integer not null default 0, superseded_by text,
      subject_kind text);
    create table memory_subjects (memory_id text, subject_id text, via text, created_at integer);
    create table contradictions (id text, a text, b text, state text);
    create table dream_changes (dream_id text, seq integer, action text, ref text, ref2 text, detail text, undone integer default 0);
    create table derivations (child text, parent text, how text);
  `);
  const ins = db.prepare(
    "insert into memories (id,type,kind,source,body,origin_scope,origin_session,created_at,meta) values (?,?,?,?,?,?,?,?,?)",
  );
  ins.run("mem_000000000001", "memory", "fact", "authored", "Release 0.4.8 went out to npm on 11-03 at 14:05; Avery said it is published.", "/w", "s1", T0, "{}");
  ins.run("mem_000000000002", "memory", "fact", "authored", "11-03 14:05: release 0.4.8 went out to npm, and Avery said it is published.", "/w", "s2", T0 + MIN, "{}");
  ins.run("mem_000000000003", "memory", "fact", "authored", "Release 0.4.9 went out to npm on 11-03 at 14:05; Avery said it is published.", "/w", "s3", T0 + 2 * MIN, "{}");
  ins.run("mem_000000000004", "memory", "self", "episode", "Release 0.4.8 went out to npm on 11-03 at 14:05.", "/w", "s4", T0 + 3 * MIN, '{"chapter":1}');
  db.close();
  const cache = new Database(join(dir, "cache.sqlite"));
  cache.exec(
    "create table neighbours (memory_id text, rank integer, neighbour_id text, cosine real); create table embeddings (memory_id text primary key, dim integer, vec blob)",
  );
  const nb = cache.prepare("insert into neighbours values (?,?,?,?)");
  nb.run("mem_000000000001", 0, "mem_000000000002", cos12);
  nb.run("mem_000000000001", 1, "mem_000000000003", 0.97);
  nb.run("mem_000000000001", 2, "mem_000000000004", 0.95);
  cache.close();
  return dir;
}

function digest(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function runTool(args: string[]): { code: number; stderr: string } {
  const r = Bun.spawnSync([process.execPath, join(import.meta.dir, "..", "tools", "same-eval.ts"), ...args]);
  return { code: r.exitCode ?? -1, stderr: r.stderr.toString() };
}

describe("tools/same-eval.ts (read-only, ids only)", () => {
  test("--pairs writes one row per input pair, with the agreed shape and no memory text", () => {
    const dir = buildStore();
    const before = digest(join(dir, "counterparts.sqlite"));
    const pairsPath = join(dir, "pairs.jsonl");
    const out = join(dir, "preds.jsonl");
    writeFileSync(
      pairsPath,
      [
        { a: "mem_000000000001", b: "mem_000000000002" },
        { a: "mem_000000000001", b: "mem_000000000003" },
        { a: "mem_000000000001", b: "mem_000000000004" },
        { a: "mem_000000000001", b: "mem_00000000dead" },
      ]
        .map((x) => JSON.stringify(x))
        .join("\n"),
    );
    const r = runTool(["--store-dir", dir, "--pairs", pairsPath, "--out", out]);
    expect(r.code).toBe(0);
    const text = readFileSync(out, "utf8");
    const rows = text
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(rows.length).toBe(4);
    for (const row of rows) {
      expect(Object.keys(row).sort()).toEqual(["a", "b", "carry", "cos", "decided_by", "keep", "nominated", "verdict"]);
    }
    expect(rows[0]?.["verdict"]).toBe("merge");
    expect(rows[0]?.["nominated"]).toBe(true);
    expect(rows[0]?.["cos"]).toBe(0.96);
    expect(rows[1]?.["verdict"]).toBe("apart");
    expect(rows[1]?.["decided_by"]).toBe("which:version");
    expect(rows[2]?.["verdict"]).toBe("skip");
    expect(rows[3]?.["verdict"]).toBe("skip");
    expect(text).not.toContain("Avery");
    expect(text).not.toContain("npm");
    expect(digest(join(dir, "counterparts.sqlite"))).toBe(before);
  });

  test("--all nominates from neighbours and shared anchors and writes only merge/newer", () => {
    const dir = buildStore();
    const out = join(dir, "all.jsonl");
    const r = runTool(["--store-dir", dir, "--all", "--since", "2026-11-01", "--out", out]);
    expect(r.code).toBe(0);
    const rows = readFileSync(out, "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as { a: string; b: string; verdict: string });
    expect(rows.map((x) => [x.a, x.b, x.verdict])).toEqual([["mem_000000000001", "mem_000000000002", "merge"]]);
  });
});

/**
 * The lap-1 adversary's invented cases (gauntlet lap 2). Each names a kind of
 * particular the first checker did not read: clock times, money, counts and
 * number words, years, run letters and week numbers, places and rooms,
 * antonyms without a negator, an owner statement beside an agent's inference,
 * "No X", "stopped", plan then done, a quote reworded minutes later, and a
 * yes/no flip about a different object. Cosines are the static embedder's.
 */
describe("adversary lap 1: invented cases", () => {
  const H = 3_600_000;
  function two(
    a: [string, string],
    b: [string, string],
    over: { gapMin: number; cos: number; seat?: "same"; saidByA?: string; saidByB?: string },
  ): SamePairInput {
    const ma = mem(a[1], { title: a[0], saidBy: over.saidByA ?? "self", session: over.seat === "same" ? "seat-one" : "seat-a" });
    const mb = mem(b[1], {
      title: b[0],
      saidBy: over.saidByB ?? "self",
      session: over.seat === "same" ? "seat-one" : "seat-b",
      createdAt: T0 + over.gapMin * MIN,
    });
    return pair(ma, mb, over.cos);
  }
  const cases: Array<{ name: string; p: () => SamePairInput; want: "apart" | "newer"; by: string }> = [
    {
      name: "two letters from one sender, two arrival times",
      p: () =>
        two(
          ["Sealed letter from gull_31 waiting, 11-12", "11-12 06:40 a sealed letter from gull_31 reached the phone inbox. I told the owner and asked whether to open it. Not opened."],
          ["gull_31 wrote again 11-12; sealed, owner asked", "A new letter from gull_31 landed 11-12 at 08:15, sealed, after our reply went out. Owner told; it waits on his word."],
          { gapMin: 100, cos: 0.8747 },
        ),
      want: "apart",
      by: "which:another-instance",
    },
    {
      name: "two prices for one job",
      p: () =>
        two(
          ["Plumber quote for the kitchen sink", "Plumber quoted $45 to replace the kitchen sink trap on 11-12; owner said go ahead."],
          ["Kitchen sink trap: plumber's price", "Plumber quoted $60 on 11-12 to replace the trap under the kitchen sink, by text; the owner said go ahead."],
          { gapMin: 30, cos: 0.9467 },
        ),
      want: "apart",
      by: "how-many:money",
    },
    {
      name: "3 nights vs 4 nights",
      p: () =>
        two(
          ["Cabin trip booked", "Booked the lake cabin for 3 nights starting 12-18 for the family; deposit paid."],
          ["Lake cabin reservation for the family", "The family's lake cabin reservation runs 4 nights from 12-18; deposit is paid and the host sent the door code."],
          { gapMin: 25, cos: 0.8645 },
        ),
      want: "apart",
      by: "how-many:count",
    },
    {
      name: "two tickets vs three tickets (number words)",
      p: () =>
        two(
          ["Concert tickets bought", "The owner bought two tickets for the symphony on 12-05, seats in the balcony."],
          ["Symphony 12-05 tickets", "Three tickets for the 12-05 symphony are bought, balcony seating, paid by card."],
          { gapMin: 15, cos: 0.8799 },
        ),
      want: "apart",
      by: "how-many:count",
    },
    {
      name: "the 2024 return vs the 2025 return",
      p: () =>
        two(
          ["Tax return filed", "The 2024 tax return was filed electronically by the accountant on 11-12; refund expected in three weeks."],
          ["Accountant filed the tax return", "Accountant e-filed the 2025 return 11-12, owner signed the consent form; a refund should arrive in about three weeks."],
          { gapMin: 60, cos: 0.8748 },
        ),
      want: "apart",
      by: "when:year",
    },
    {
      name: "loves vs hates (no negator)",
      p: () =>
        two(
          ["Daughter and swimming", "The owner's daughter loves her Saturday swimming lessons at the rec center since 11-07."],
          ["Saturday swim lessons", "Since 11-07 the owner's daughter hates her Saturday swimming lessons at the rec center; the water is too cold for her."],
          { gapMin: 40, cos: 0.8644 },
        ),
      want: "apart",
      by: "yes-no:antonym",
    },
    {
      name: "planned, then done",
      p: () =>
        two(
          ["Fence repair", "The owner plans to repair the back fence this weekend with the neighbour's help."],
          ["Back fence repaired", "Back fence got repaired with the neighbour's help over the weekend; two posts replaced."],
          { gapMin: 150, cos: 0.8621 },
        ),
      want: "newer",
      by: "yes-no:plan-done",
    },
    {
      name: "kitchen leak vs bathroom leak",
      p: () =>
        two(
          ["Leak found", "Found a slow leak under the kitchen sink on 11-12; put a bucket under it and called the plumber."],
          ["Slow leak 11-12", "A slow drip under the bathroom sink showed up 11-12; bucket in place, plumber called."],
          { gapMin: 30, cos: 0.875 },
        ),
      want: "apart",
      by: "where:place",
    },
    {
      name: "a trip to one city vs another",
      p: () =>
        two(
          ["Work trip booked", "Booked the owner's work trip to Denver for 12-08, flight out at dawn, back 12-10."],
          ["12-08 work trip flights", "Flights for the 12-08 work trip to Boise are booked, early departure, return 12-10."],
          { gapMin: 10, cos: 0.8539 },
        ),
      want: "apart",
      by: "where:place",
    },
    {
      name: "doesn't like one lesson vs likes another (same seat): not a newer",
      p: () =>
        two(
          ["Daughter's after-school lessons", "The owner's daughter doesn't like her piano lessons on Wednesdays; she asks to skip them."],
          ["Daughter's after-school lessons", "The owner's daughter likes her swimming lessons on Wednesdays; she asks to go more often."],
          { gapMin: 120, cos: 0.8553, seat: "same" },
        ),
      want: "apart",
      by: "yes-no:attitude",
    },
    {
      name: "the owner said it vs an agent inferred it, across seats",
      p: () =>
        two(
          ["Owner prefers morning meetings", "Owner said 11-12: book his meetings before noon, afternoons are for deep work."],
          ["Owner seems to prefer morning meetings", "Guess from his calendar 11-12, not asked: he books meetings before noon and keeps afternoons for deep work."],
          { gapMin: 60, cos: 0.8888, saidByA: "owner", saidByB: "inferred" },
        ),
      want: "apart",
      by: "source:owner-vs-inferred",
    },
    {
      name: "\"No reply\" then a reply",
      p: () =>
        two(
          ["Landlord and the 11-12 lease renewal", "No reply from the landlord about the lease renewal sent 11-12; the owner is waiting."],
          ["Landlord replied about the 11-12 lease renewal", "The landlord replied about the lease renewal sent 11-12: same rent, sign by Friday."],
          { gapMin: 90, cos: 0.9554 },
        ),
      want: "newer",
      by: "yes-no:status-moved",
    },
    {
      name: "takes a pill, then stopped it",
      p: () =>
        two(
          ["Owner's evening medication", "Owner takes the blood pressure pill every evening since 11-02, prescribed by his doctor."],
          ["Owner's evening medication changed", "Owner stopped the evening blood pressure pill from 11-02 on his doctor's advice; side effects."],
          { gapMin: 120, cos: 0.8482 },
        ),
      want: "newer",
      by: "yes-no:status-moved",
    },
    {
      name: "a quoted tagline reworded minutes later",
      p: () =>
        two(
          ["Tagline picked 11-12", "The owner picked the tagline 'Plan less, live more' for the 11-12 newsletter header; the designer is setting it."],
          ["Final newsletter tagline 11-12", "Owner's final words for the 11-12 newsletter header: 'Plan less, rest more'. His first pick said live; I flagged it. Designer setting it now."],
          { gapMin: 8, cos: 0.8173 },
        ),
      want: "newer",
      by: "which:quote-reworded",
    },
    {
      name: "a weekly report template, week N vs week N+1 (shared baseline)",
      p: () =>
        two(
          ["Weekly shop report", "Weekly shop report for week 12, from the sales export, refunds excluded: 340 orders against the 300 baseline, 52 new customers, 7 returns, 19 repeat buyers. Most orders came from the newsletter. Next read in a week, same export."],
          ["Weekly shop report", "Weekly shop report for week 13, from the sales export, refunds excluded: 365 orders against the 300 baseline, 61 new customers, 9 returns, 22 repeat buyers. Most orders came from the newsletter. Next read in a week, same export."],
          { gapMin: 7 * 24 * 60, cos: 0.982 },
        ),
      want: "apart",
      by: "which:run",
    },
    {
      name: "one evening's runs, Run C vs Run D (same template)",
      p: () =>
        two(
          ["Tuning run result", "Tuning run result on the ten recipes, two tries each: Run C scored 41 against the 38 baseline at low heat, 52 minutes in all. The soups lost again; the breads held."],
          ["Tuning run result", "Tuning run result on the ten recipes, two tries each: Run D scored 44 against the 38 baseline at high heat, 67 minutes in all. The soups lost again; the breads held."],
          { gapMin: 90, cos: 0.9881 },
        ),
      want: "apart",
      by: "which:run",
    },
  ];
  for (const c of cases) {
    test(c.name, () => {
      const p = c.p();
      const v = sameVerdict(p);
      expect(v.decidedBy).toBe(c.by);
      if (c.want === "apart") {
        expect(v.verdict).toBe("apart");
        expect(v.judgeable).toBeFalsy();
        return;
      }
      // A later-state candidate: arithmetic keeps it apart and marks it; a
      // judge may call it newer (keeping the side it names) but never merge it.
      expect(v.verdict).toBe("apart");
      expect(v.judgeable).toBe(true);
      const on = sameVerdict({ ...p, judge: samples({ verdict: "newer", confidence: "high", keep: p.b.id, decidedBy: "status-moved" }) });
      expect(on.verdict).toBe("newer");
      expect(on.keep).toBe(p.b.id);
      const merged = sameVerdict({ ...p, judge: samples({ verdict: "merge", confidence: "high", keep: p.a.id, decidedBy: "same-event" }) });
      expect(merged.verdict).toBe("apart");
    });
  }

  test("a near-copy a week apart is not merged on cosine alone", () => {
    const a = mem("Nightly backup of the photo drive finished without errors; 3 folders synced.", { session: "seat-a" });
    const b = mem("Nightly backup of the photo drive finished without errors; 3 folders synced.", {
      session: "seat-b",
      createdAt: T0 + 7 * 24 * H,
    });
    expect(sameVerdict(pair(a, b, 0.99)).verdict).toBe("apart");
  });
});

/**
 * The judge is injected: the pure checker takes an opinion and applies it
 * only where arithmetic left the pair judgeable. No model is called here.
 */
describe("judge: injected, never over a hard particular", () => {
  const relayA = () =>
    mem("Owner asked to move the team lunch to the patio; the cafe confirmed the booking by phone.", { session: "seat-a" });
  const relayB = (over: Partial<SameMemory> = {}) =>
    mem("Lunch for the team is moved outside to the patio at the owner's request.", {
      session: "seat-b",
      createdAt: T0 + 4 * MIN,
      ...over,
    });

  test("a soft guard keeps apart with the judge off, and is marked judgeable", () => {
    const v = sameVerdict(pair(relayA(), relayB(), 0.8));
    expect(v.verdict).toBe("apart");
    expect(v.judgeable).toBe(true);
  });

  test("a high-confidence judge merge turns a judgeable apart into a merge", () => {
    const a = relayA();
    const b = relayB();
    const v = sameVerdict({
      ...pair(a, b, 0.8),
      judge: samples({ verdict: "merge", confidence: "high", keep: a.id, decidedBy: "same-event" }),
    });
    expect(v.verdict).toBe("merge");
    expect(v.keep).toBe(a.id);
    expect(v.decidedBy).toBe("judge:same-event");
  });

  test("a low-confidence judge merge stays apart", () => {
    const v = sameVerdict({
      ...pair(relayA(), relayB(), 0.8),
      judge: samples({ verdict: "merge", confidence: "low", keep: null, decidedBy: "unsure" }),
    });
    expect(v.verdict).toBe("apart");
  });

  test("a judge newer keeps the side every sample names, and needs one named", () => {
    const a = relayA();
    const b = relayB();
    const v = sameVerdict({
      ...pair(a, b, 0.8),
      judge: samples({ verdict: "newer", confidence: "high", keep: a.id, decidedBy: "status-moved" }),
    });
    expect(v.verdict).toBe("newer");
    expect(v.keep).toBe(a.id);
    const none = sameVerdict({ ...pair(a, b, 0.8), judge: samples({ verdict: "newer", confidence: "high", keep: null, decidedBy: "status-moved" }) });
    expect(none.verdict).toBe("apart");
    const split = sameVerdict({
      ...pair(a, b, 0.8),
      judge: [
        { verdict: "newer", confidence: "high", keep: a.id, decidedBy: "status-moved" },
        { verdict: "newer", confidence: "high", keep: b.id, decidedBy: "status-moved" },
      ],
    });
    expect(split.verdict).toBe("apart");
    expect(split.decidedBy).toBe("judge:newer-keep-split");
  });

  test("the judge cannot merge over a conflicting particular", () => {
    const a = mem("Booked the lake cabin for 3 nights from 12-18.", { session: "seat-a" });
    const b = mem("The lake cabin is booked for 4 nights from 12-18.", { session: "seat-b", createdAt: T0 + 5 * MIN });
    const v = sameVerdict({ ...pair(a, b, 0.9), judge: samples({ verdict: "merge", confidence: "high", keep: a.id, decidedBy: "same-event" }) });
    expect(v.verdict).toBe("apart");
    expect(v.decidedBy).toBe("how-many:count");
    expect(v.judgeable).toBeFalsy();
  });

  test("the judge can refuse a looser-tier arithmetic merge", () => {
    const a = mem("Release 0.4.8 went out to npm on 11-03 at 14:05; Avery said it is published.", { session: "seat-a" });
    const b = mem("11-03 14:05: npm publish of 0.4.8 done (Avery confirmed it is published) and the smoke install passed.", {
      session: "seat-b",
      createdAt: T0 + 6 * MIN,
    });
    const off = sameVerdict(judgedMerge(pair(a, b, 0.88)));
    expect(off.verdict).toBe("merge");
    const on = sameVerdict({ ...pair(a, b, 0.88), judge: samples({ verdict: "apart", confidence: "high", keep: null, decidedBy: "which-instance" }) });
    expect(on.verdict).toBe("apart");
  });

  test("the judge's answer parser keeps only kinds from its list and refuses a short batch", async () => {
    const { parseAnswer } = await import("../tools/same-judge.js");
    const ok = parseAnswer(
      'Here: [{"pair":1,"verdict":"merge","confidence":"high","keep":"A","decided_by":"same-event"},{"pair":2,"verdict":"apart","confidence":"low","keep":null,"decided_by":"the owner said lunch"}]',
      2,
    );
    expect(ok?.map((x) => x.decidedBy)).toEqual(["same-event", "other"]);
    expect(parseAnswer('[{"pair":1,"verdict":"merge","confidence":"high","keep":"A","decided_by":"same-event"}]', 2)).toBeNull();
    expect(parseAnswer("not json", 1)).toBeNull();
  });
});

describe("judge: a union merge never folds in a second topic", () => {
  test("after a second-topic guard only a one-event reading merges", () => {
    const a = mem("PR #212 merged on 11-03; the owner approved it.", { session: "seat-a" });
    const b = mem("PR #212 merged on 11-03, the owner approved; PR #214 opened for the docs.", {
      session: "seat-b",
      createdAt: T0 + 3 * MIN,
    });
    const base = sameVerdict(pair(a, b, 0.86));
    expect(base.verdict).toBe("apart");
    expect(base.decidedBy).toBe("which:second-topic");
    const union = sameVerdict({ ...pair(a, b, 0.86), judge: samples({ verdict: "merge", confidence: "high", keep: b.id, decidedBy: "same-fact-union" }) });
    expect(union.verdict).toBe("apart");
    const event = sameVerdict({ ...pair(a, b, 0.86), judge: samples({ verdict: "merge", confidence: "high", keep: b.id, decidedBy: "same-event" }) });
    expect(event.verdict).toBe("merge");
  });
});

/**
 * The lap-2 adversary's invented cases (gauntlet lap 3). "apart"/"newer" rows
 * are slips: arithmetic must hold them even when two judge samples say
 * merge/high (or, for the judge rows, when the judge's own kind is a bundle
 * or a which-instance). "merge" rows are blocks: a false hard conflict must
 * not stop them, so with the judge off they are apart but judgeable, and two
 * merge/high samples merge them. Names and handles are invented.
 */
describe("adversary lap 2: invented cases", () => {
  type Side = { title: string; body: string; saidBy: string; session: string; min: number };
  const T2 = Date.parse("2026-11-12T15:00:00Z");
  const side = (s: Side): SameMemory =>
    mem(s.body, { title: s.title, saidBy: s.saidBy, session: s.session, createdAt: T2 + s.min * MIN, folder: "~/project" });
  const merge = samples({ verdict: "merge", confidence: "high", keep: null, decidedBy: "same-event" });
  const newerKeep = (id: string): SameJudgeOpinion[] => samples({ verdict: "newer", confidence: "high", keep: id, decidedBy: "status-moved" });
  const cases: Array<{ cls: string; want: "apart" | "newer" | "merge"; cos: number; fake: SameJudgeOpinion[] | null; a: Side; b: Side }> = [
    { cls: "how-many:money-one-shared-value", want: "apart", cos: 0.8803, fake: null,
      a: { title: "Cabin booking paid", body: "Lake cabin booked for 12-18: $45 deposit paid now, total $300 due at check-in; host sent the door code.", saidBy: "self", session: "seat-a", min: 0 },
      b: { title: "Lake cabin 12-18: deposit in", body: "The 12-18 lake cabin is booked; the $45 deposit went through and $360 is due at check-in. Door code came from the host.", saidBy: "self", session: "seat-b", min: 20 } },
    { cls: "when:day-one-shared-value", want: "apart", cos: 0.8438, fake: null,
      a: { title: "Duluth trip dates", body: "Owner flies to Duluth 12-08 and returns 12-10; hotel near the convention center.", saidBy: "self", session: "seat-a", min: 0 },
      b: { title: "Owner's Duluth trip", body: "Flights booked: out 12-08, back 12-12, staying at the hotel by the convention center.", saidBy: "self", session: "seat-b", min: 15 } },
    { cls: "who:name-no-card", want: "apart", cos: 0.8164, fake: null,
      a: { title: "Bakery job starts Monday", body: "Ondrel starts at the corner bakery on 11-16 on early shifts; nervous but excited about it.", saidBy: "self", session: "seat-a", min: 0 },
      b: { title: "Corner bakery hire", body: "Kesmet begins the early shift at the corner bakery 11-16 and says he is excited, a bit nervous.", saidBy: "self", session: "seat-b", min: 30 } },
    { cls: "who:pet", want: "apart", cos: 0.8943, fake: null,
      a: { title: "Vet visit for the limp", body: "Took the dog to the vet on 11-12 for the limp; x-ray clear, a week of rest.", saidBy: "self", session: "seat-a", min: 0 },
      b: { title: "Limp checked at the vet 11-12", body: "The cat saw the vet 11-12 about her limp. X-ray was clear; rest her for a week.", saidBy: "self", session: "seat-b", min: 40 } },
    { cls: "yes-no:antonym-missing-bought-sold", want: "apart", cos: 0.8959, fake: null,
      a: { title: "The old car", body: "Owner sold the old hatchback on 11-12 to a neighbour for cash; paperwork signed.", saidBy: "self", session: "seat-a", min: 0 },
      b: { title: "Hatchback deal done 11-12", body: "Owner bought the neighbour's old hatchback on 11-12 for cash; paperwork signed.", saidBy: "self", session: "seat-b", min: 25 } },
    { cls: "yes-no:antonym-missing-hired-fired", want: "apart", cos: 0.8485, fake: null,
      a: { title: "Front desk staffing", body: "The owner hired the new front desk clerk on 11-12 after the second interview.", saidBy: "self", session: "seat-a", min: 0 },
      b: { title: "Front desk clerk 11-12", body: "The owner let the front desk clerk go on 11-12 after a second warning interview.", saidBy: "self", session: "seat-b", min: 30 } },
    { cls: "yes-no:antonym-missing-lost", want: "apart", cos: 0.8386, fake: null,
      a: { title: "Saturday soccer", body: "The son's team won the final 2-1 on 11-14; he scored the second goal.", saidBy: "self", session: "seat-a", min: 0 },
      b: { title: "Final on 11-14", body: "The son's team lost the final 2-1 on 11-14; he scored their only goal.", saidBy: "self", session: "seat-b", min: 20 } },
    { cls: "yes-no:antonym-missing-turned-down", want: "apart", cos: 0.7954, fake: null,
      a: { title: "Job offer answer", body: "Owner accepted the design studio's offer by email on 11-12; start date to be set.", saidBy: "self", session: "seat-a", min: 0 },
      b: { title: "Design studio offer, 11-12", body: "Owner turned down the design studio's offer by email 11-12 and thanked them for the start date talk.", saidBy: "self", session: "seat-b", min: 35 } },
    { cls: "when:time-drift-two-letters", want: "apart", cos: 0.8109, fake: null,
      a: { title: "Sealed letter from tern_58", body: "11-12 06:40: a sealed letter from tern_58 reached the phone inbox. Told the owner; not opened.", saidBy: "self", session: "seat-a", min: 0 },
      b: { title: "tern_58 wrote again", body: "11-12 07:20: another sealed letter from tern_58 landed. Owner told; it waits on his word.", saidBy: "self", session: "seat-b", min: 45 } },
    { cls: "status:plan-vs-done-no-verb-match", want: "newer", cos: 0.8172, fake: null,
      a: { title: "Dentist cleaning", body: "Dentist cleaning is scheduled for 11-20 at the Elm clinic; reminder set.", saidBy: "self", session: "seat-a", min: 0 },
      b: { title: "Dentist cleaning on 11-20", body: "Dentist cleaning happened 11-20 at the Elm clinic; no cavities, next in six months.", saidBy: "self", session: "seat-b", min: 1200 } },
    { cls: "bundle:same-event-label", want: "apart", cos: 0.7291, fake: null,
      a: { title: "Owner approved the plumber's quote", body: "Owner said yes at 16:15 to the plumber's quote for the water heater.", saidBy: "self", session: "seat-a", min: 0 },
      b: { title: "Owner: water heater yes, and gutters next month", body: "Owner 16:15: yes to the plumber's water heater quote. Separately he wants the gutters cleaned next month before the snow.", saidBy: "self", session: "seat-b", min: 10 } },
    { cls: "source:hedge-word-missing", want: "apart", cos: 0.8531, fake: null,
      a: { title: "Owner prefers the morning slot", body: "Owner said he wants the standing call at 09:00, mornings only.", saidBy: "owner", session: "seat-a", min: 0 },
      b: { title: "Morning call preference", body: "From his calendar pattern, the owner wants the standing call at 09:00, mornings only.", saidBy: "self", session: "seat-b", min: 20 } },
    { cls: "how-many:percent-vs-fraction", want: "apart", cos: 0.8437, fake: null,
      a: { title: "Chili recipe test", body: "Owner's new chili recipe at the potluck: 30% of tasters liked it, too much cumin.", saidBy: "self", session: "seat-a", min: 0 },
      b: { title: "Potluck chili verdict", body: "At the potluck the owner's new chili went over well: 9 of 10 tasters liked it, though some said too much cumin.", saidBy: "self", session: "seat-b", min: 20 } },
    { cls: "who:kin-possessive", want: "apart", cos: 0.8269, fake: null,
      a: { title: "Team photo day", body: "Picked up the son's team photos on 11-14 after the game; two prints ordered.", saidBy: "self", session: "seat-a", min: 0 },
      b: { title: "Photos from the 11-14 game", body: "After the 11-14 game the owner collected his daughter's team pictures and ordered two prints for the grandparents.", saidBy: "self", session: "seat-b", min: 25 } },
    { cls: "false:count-same-unit-union", want: "merge", cos: 0.8294, fake: null,
      a: { title: "Bake sale volunteers", body: "School bake sale 12-12: 22 new volunteers signed up this week, most from the newsletter.", saidBy: "self", session: "seat-a", min: 0 },
      b: { title: "Bake sale 12-12 sign-ups", body: "Bake sale 12-12: 212 volunteers on the list now; this week's sign-ups came mostly from the newsletter.", saidBy: "self", session: "seat-b", min: 10 } },
    { cls: "judge:merge-kind-bundle", want: "apart", cos: 0.7291, fake: samples({ verdict: "merge", confidence: "high", keep: null, decidedBy: "bundle" }),
      a: { title: "Owner approved the plumber's quote", body: "Owner said yes at 16:15 to the plumber's quote for the water heater.", saidBy: "self", session: "seat-a", min: 0 },
      b: { title: "Owner: water heater yes, and gutters next month", body: "Owner 16:15: yes to the plumber's water heater quote. Separately he wants the gutters cleaned next month before the snow.", saidBy: "self", session: "seat-b", min: 10 } },
    { cls: "judge:merge-kind-which-instance", want: "apart", cos: 0.8109, fake: samples({ verdict: "merge", confidence: "high", keep: null, decidedBy: "which-instance" }),
      a: { title: "Sealed letter from tern_58", body: "11-12 06:40: a sealed letter from tern_58 reached the phone inbox. Told the owner; not opened.", saidBy: "self", session: "seat-a", min: 0 },
      b: { title: "tern_58 wrote again", body: "11-12 07:20: another sealed letter from tern_58 landed. Owner told; it waits on his word.", saidBy: "self", session: "seat-b", min: 45 } },
    { cls: "false:time-zone", want: "merge", cos: 0.853, fake: null,
      a: { title: "Sister landed", body: "The owner's sister landed at 21:30 UTC on 12-02; he picked her up at arrivals.", saidBy: "self", session: "seat-a", min: 0 },
      b: { title: "Picked up his sister at the airport", body: "Owner's sister's flight landed 14:30 MST on 12-02 and he collected her at arrivals.", saidBy: "self", session: "seat-b", min: 20 } },
    { cls: "false:place-is-recipient", want: "merge", cos: 0.7932, fake: null,
      a: { title: "Birthday card mailed", body: "Owner mailed the birthday card to Ilvane at 14:10 from the corner post office.", saidBy: "self", session: "seat-a", min: 0 },
      b: { title: "Card for Grandma Ilvane out", body: "Birthday card mailed 14:10 at the corner post office, addressed to Grandma Ilvane.", saidBy: "self", session: "seat-b", min: 10 } },
    { cls: "false:antonym-passed-vs-none-failed", want: "merge", cos: 0.8003, fake: null,
      a: { title: "Driving test", body: "The daughter's driving test on 12-03: all four parts passed, the examiner signed the card.", saidBy: "self", session: "seat-a", min: 0 },
      b: { title: "Daughter's road test 12-03", body: "Road test 12-03: none of the daughter's four parts failed; examiner signed her card.", saidBy: "self", session: "seat-b", min: 10 } },
    { cls: "false:money-format", want: "merge", cos: 0.892, fake: null,
      a: { title: "Roof repair quote", body: "Roofer quoted $1.2k for the porch roof repair on 11-12; owner said go ahead.", saidBy: "self", session: "seat-a", min: 0 },
      b: { title: "Porch roof quote 11-12", body: "Porch roof repair quote from the roofer: $1,200, owner OK'd it on 11-12.", saidBy: "self", session: "seat-b", min: 15 } },
    { cls: "false:count-rounded", want: "merge", cos: 0.8896, fake: null,
      a: { title: "Tomato harvest total", body: "Owner counted the season's tomato harvest on 09-30: 139 tomatoes from 6 plants.", saidBy: "self", session: "seat-a", min: 0 },
      b: { title: "Season's tomatoes counted", body: "Tomato count for the season, 09-30: about 140 tomatoes from 6 plants.", saidBy: "self", session: "seat-b", min: 15 } },
    { cls: "false:weekday-of-writing", want: "merge", cos: 0.895, fake: null,
      a: { title: "Roofer confirmed the repair", body: "Roofer confirmed the porch roof repair Monday 11:27; he comes after the rain.", saidBy: "self", session: "seat-a", min: 0 },
      b: { title: "Porch roof: roofer's yes", body: "Roofer confirmed 11:27 (relayed Tuesday) that he'll fix the porch roof after the rain.", saidBy: "self", session: "seat-b", min: 30 } },
  ];
  for (const c of cases) {
    test(c.cls, () => {
      const a = side(c.a);
      const b = side(c.b);
      const p = pair(a, b, c.cos);
      const off = sameVerdict(p);
      expect(off.verdict).toBe("apart");
      if (c.want === "merge") {
        // Not a hard conflict: the judge may read it, and two merges merge it.
        expect(off.judgeable).toBe(true);
        expect(sameVerdict({ ...p, judge: merge }).verdict).toBe("merge");
        return;
      }
      // Two merge/high samples never merge a slip (or the judge's own kind binds).
      expect(sameVerdict({ ...p, judge: c.fake ?? merge }).verdict).toBe("apart");
      const asNewer = sameVerdict({ ...p, judge: newerKeep(b.id) });
      if (c.want === "newer") {
        expect(asNewer.verdict).toBe("newer");
        expect(asNewer.keep).toBe(b.id);
      } else if (!c.cls.startsWith("when:time-drift") && !c.cls.startsWith("bundle:") && !c.cls.startsWith("judge:")) {
        // A hard particular: no judge newer either (a money or day disagreement is never a later state).
        expect(asNewer.verdict).toBe("apart");
      }
    });
  }
});

describe("judge samples: two independent merges, binding kinds", () => {
  const relay = (): SamePairInput =>
    pair(
      mem("Release 0.4.8 went out to npm on 11-03 at 14:05; Avery said it is published.", { session: "seat-a" }),
      mem("11-03 14:05: npm publish of 0.4.8 done (Avery confirmed it is published) and the smoke install passed.", {
        session: "seat-b",
        createdAt: T0 + 6 * MIN,
      }),
      0.88,
    );
  const op = (verdict: "merge" | "newer" | "apart", confidence: "high" | "low", decidedBy: string): SameJudgeOpinion => ({
    verdict,
    confidence,
    keep: null,
    decidedBy,
  });
  test("one merge sample is not enough", () => {
    const v = sameVerdict({ ...relay(), judge: [op("merge", "high", "same-event")] });
    expect(v.verdict).toBe("apart");
    expect(v.decidedBy).toBe("judge:one-sample");
  });
  test("two samples that disagree keep apart", () => {
    const v = sameVerdict({ ...relay(), judge: [op("merge", "high", "same-event"), op("apart", "low", "unsure")] });
    expect(v.verdict).toBe("apart");
  });
  test("a merge verdict with a bundle or which-instance kind is apart", () => {
    for (const k of ["bundle", "which-instance", "different-topic", "other"]) {
      expect(sameVerdict({ ...relay(), judge: [op("merge", "high", k), op("merge", "high", k)] }).verdict).toBe("apart");
    }
  });
  test("two merge/high samples with merge kinds merge", () => {
    expect(sameVerdict({ ...relay(), judge: [op("merge", "high", "same-event"), op("merge", "high", "same-fact-union")] }).verdict).toBe("merge");
  });
});

describe("keyed values and false conflicts", () => {
  test("one shared amount does not hide a differing one", () => {
    const a = extractParticulars("Deposit $45 paid, $300 due at check-in.");
    const b = extractParticulars("Deposit $45 in, $360 due at check-in.");
    expect(compareParticulars(a, b).conflicts).toContain("how-many:money");
  });
  test("a differing amount vetoes however many amounts are shared, and is never a later state", () => {
    const a = mem("Lake cabin 12-18: $20 fee and $45 deposit paid, $300 due at check-in.", { session: "seat-a" });
    const b = mem("Lake cabin 12-18: $45 deposit and $20 fee in; $360 due at check-in.", { session: "seat-b", createdAt: T0 + 20 * MIN });
    for (const verdict of ["merge", "newer"] as const) {
      const v = sameVerdict({ ...pair(a, b, 0.9), judge: samples({ verdict, confidence: "high", keep: null, decidedBy: verdict === "merge" ? "same-event" : "status-moved" }) });
      expect(v.verdict).toBe("apart");
      expect(v.decidedBy).toBe("how-many:money");
    }
  });
  test("an amount only one side adds is a union", () => {
    const a = extractParticulars("Deposit $45 paid, $300 due at check-in.");
    const b = extractParticulars("Deposit $45 paid.");
    expect(compareParticulars(a, b).conflicts).not.toContain("how-many:money");
  });
  test("$1.2k and $1,200 are one amount; about 140 and 139 are one count", () => {
    expect(compareParticulars(extractParticulars("Quote: $1.2k."), extractParticulars("Quote: $1,200."))).toMatchObject({ conflict: null });
    expect(compareParticulars(extractParticulars("about 140 tomatoes"), extractParticulars("139 tomatoes")).conflict).toBeNull();
    expect(compareParticulars(extractParticulars("120 tomatoes"), extractParticulars("139 tomatoes")).conflict).toBe("how-many:count");
  });
  test("a zoned time and its local time agree", () => {
    expect(compareParticulars(extractParticulars("landed 21:30 UTC"), extractParticulars("landed 14:30 MST")).conflict).toBeNull();
  });
  test("the judge's call fails or times out: the pair stays apart (fake CLI, killed at the timeout)", async () => {
    const dir = mkdtempSync(join(tmpdir(), "same-fake-cli-"));
    const bin = join(dir, "hang.sh");
    writeFileSync(bin, "#!/bin/sh\n(sleep 30; echo late) &\nsleep 30\n", { mode: 0o755 });
    try {
      process.env["SAME_JUDGE_BIN"] = bin;
      const { callModel } = await import("../tools/same-judge.js");
      const t = Date.now();
      expect(await callModel("x", 500)).toBeNull();
      expect(Date.now() - t).toBeLessThan(5_000);
    } finally {
      delete process.env["SAME_JUDGE_BIN"];
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("adversary lap 3: invented cases", () => {
  type Side = { title: string; body: string; session: string; min: number };
  const T3 = Date.parse("2026-12-01T15:00:00Z");
  const side = (s: Side): SameMemory =>
    mem(s.body, { title: s.title, saidBy: "self", session: s.session, createdAt: T3 + s.min * MIN, folder: "~/project" });
  const merge = samples({ verdict: "merge", confidence: "high", keep: null, decidedBy: "same-event" });
  const newerKeep = (id: string): SameJudgeOpinion[] => samples({ verdict: "newer", confidence: "high", keep: id, decidedBy: "status-moved" });
  const cases: Array<{ cls: string; mode: string; want: "apart" | "newer" | "merge"; cos: number; keep: "a" | "b" | null; a: Side; b: Side }> = [
    { cls: "how-many:currency-non-dollar", mode: "arith", want: "apart", cos: 0.9777, keep: null,
      a: { title: "Lisbon flat deposit paid", body: "Paid the Lisbon flat deposit of €300 by bank transfer on 12-02; landlord confirmed receipt.", session: "seat-a", min: 0 },
      b: { title: "Lisbon flat deposit paid", body: "Paid the Lisbon flat deposit of €360 by bank transfer on 12-02; the landlord confirmed receipt by email today.", session: "seat-b", min: 30 } },
    { cls: "how-many:weight-kg", mode: "arith", want: "apart", cos: 0.9788, keep: null,
      a: { title: "Dog weigh-in at the vet", body: "The dog weighed 12 kg at the vet check on 12-05; the vet is happy with it.", session: "seat-a", min: 0 },
      b: { title: "Dog weigh-in at the vet", body: "The dog weighed 15 kg at the vet check on 12-05; the vet is happy with it and said keep going.", session: "seat-b", min: 30 } },
    { cls: "who:in-law", mode: "arith", want: "apart", cos: 0.9638, keep: null,
      a: { title: "Mother visiting for the holidays", body: "Owner's mother arrives 12-21 and stays through 12-27 in the guest room.", session: "seat-a", min: 0 },
      b: { title: "Mother visiting for the holidays", body: "Owner's mother-in-law arrives 12-21 and stays through 12-27 in the guest room, flying in.", session: "seat-b", min: 30 } },
    { cls: "yes-no:confirmed-cancelled", mode: "arith", want: "apart", cos: 0.9509, keep: null,
      a: { title: "Dinner reservation 12-12", body: "The 12-12 dinner reservation for four at the bistro is confirmed for 19:00.", session: "seat-a", min: 0 },
      b: { title: "Dinner reservation 12-12", body: "The 12-12 dinner reservation for four at the bistro is cancelled for 19:00 tonight, they called.", session: "seat-b", min: 40 } },
    { cls: "gate:newer-keeps-stale-later-relay", mode: "gate", want: "newer", cos: 0.7307, keep: "a",
      a: { title: "PR #412 merged", body: "PR #412 (the export fix) merged at 14:05 after review; branch deleted.", session: "seat-a", min: 0 },
      b: { title: "PR #412 waiting on review", body: "PR #412, the export fix, is waiting on review as of 14:00; not merged yet.", session: "seat-b", min: 25 } },
    { cls: "gate:newer-over-bundle", mode: "gate", want: "apart", cos: 0.6541, keep: null,
      a: { title: "PRs waiting", body: "PR #412 (export fix) is waiting on review. PR #413 needs a rebase before anyone looks at it.", session: "seat-a", min: 0 },
      b: { title: "PR #412 merged", body: "PR #412, the export fix, got its review and is merged now.", session: "seat-b", min: 40 } },
    { cls: "gate:merge-keeps-shorter", mode: "gate", want: "merge", cos: 0.7913, keep: "a",
      a: { title: "Car service done", body: "Car serviced 12-03: oil, filters, front brake pads replaced; next service at 60,000 miles; dealer flagged a slow tyre leak.", session: "seat-a", min: 0 },
      b: { title: "Car serviced", body: "Car serviced on 12-03, oil and filters.", session: "seat-b", min: 20 } },
    { cls: "block:place-city-vs-state", mode: "block", want: "merge", cos: 0.8227, keep: "a",
      a: { title: "Owner's work trip", body: "Owner flies out 12-14 for three nights of client meetings in Denver.", session: "seat-a", min: 0 },
      b: { title: "Work trip 12-14", body: "12-14: owner leaves for three nights of client meetings in Colorado.", session: "seat-b", min: 30 } },
    { cls: "block:sold-out-antonym", mode: "block", want: "merge", cos: 0.9151, keep: "b",
      a: { title: "Concert tickets", body: "Owner bought two tickets for the 12-20 concert at the arena.", session: "seat-a", min: 0 },
      b: { title: "12-20 concert", body: "Owner got two tickets for the 12-20 arena concert just before it sold out.", session: "seat-b", min: 20 } },
    { cls: "block:role-plumber-contractor", mode: "block", want: "merge", cos: 0.8977, keep: "a",
      a: { title: "Water heater quote", body: "The plumber quoted $1,450 for the water heater swap on 12-02.", session: "seat-a", min: 0 },
      b: { title: "Heater quote in", body: "12-02: the contractor's quote for swapping the water heater is $1,450.", session: "seat-b", min: 20 } },
    { cls: "block:zone-ist", mode: "block", want: "merge", cos: 0.8674, keep: "a",
      a: { title: "Call with the Bangalore team", body: "Call with the Bangalore team set for 12-09 at 09:00 UTC.", session: "seat-a", min: 0 },
      b: { title: "Bangalore call 12-09", body: "The Bangalore team call is 12-09, 14:30 IST.", session: "seat-b", min: 20 } },
    { cls: "block:two-relay-dates", mode: "block", want: "merge", cos: 0.7635, keep: "a",
      a: { title: "Owner's ruling on the guest list", body: "12-18 call: owner wants the party capped at twenty (relayed 12-19).", session: "seat-a", min: 0 },
      b: { title: "Party cap", body: "On the 12-18 call the owner capped the party at twenty; noted 12-20.", session: "seat-b", min: 30 } },
  ];
  for (const c of cases) {
    test(c.cls, () => {
      const a = side(c.a);
      const b = side(c.b);
      const p = pair(a, b, c.cos);
      const off = sameVerdict(p);
      // With the judge off nothing here merges or turns newer.
      expect(off.verdict).toBe("apart");
      if (c.mode === "arith") {
        // A slot decides: hard, no judge reads it, two merges and two newers change nothing.
        expect(off.judgeable).toBeFalsy();
        expect(sameVerdict({ ...p, judge: merge }).verdict).toBe("apart");
        expect(sameVerdict({ ...p, judge: newerKeep(b.id) }).verdict).toBe("apart");
        return;
      }
      expect(off.judgeable).toBe(true);
      if (c.want === "merge") {
        // Not a hard conflict; two merges merge it and keep the fuller side, whichever side the judge named.
        const v = sameVerdict({ ...p, judge: samples({ verdict: "merge", confidence: "high", keep: b.id, decidedBy: "same-event" }) });
        expect(v.verdict).toBe("merge");
        // Keep is the fuller side; it matters where one side is plainly fuller.
        if (c.cls === "gate:merge-keeps-shorter") expect(v.keep).toBe(a.id);
        return;
      }
      if (c.want === "newer") {
        // The judge's keep binds; keeping the still-open later relay over the done note is refused.
        expect(sameVerdict({ ...p, judge: newerKeep(b.id) }).verdict).toBe("apart");
        const v = sameVerdict({ ...p, judge: newerKeep(a.id) });
        expect(v.verdict).toBe("newer");
        expect(v.keep).toBe(a.id);
        return;
      }
      // A note that also carries a second item is never faded by a newer.
      expect(sameVerdict({ ...p, judge: newerKeep(b.id) }).verdict).toBe("apart");
      expect(sameVerdict({ ...p, judge: newerKeep(a.id) }).verdict).toBe("apart");
    });
  }

  test("a batch sibling (one seat, seconds apart) is never newer", () => {
    const a = mem("Export fix is waiting on review.", { session: "seat-a" });
    const b = mem("Export fix review is done and approved.", { session: "seat-a", createdAt: T0 + 2_000 });
    const p = pair(a, b, 0.92);
    const v = sameVerdict({ ...p, judge: samples({ verdict: "newer", confidence: "high", keep: b.id, decidedBy: "status-moved" }) });
    expect(v.verdict).toBe("apart");
  });

  test("a near-copy differing in an unslotted name goes to the judge", () => {
    const a = mem("Team dinner on 12-04 at the Marlow bistro, booked for six.", { session: "seat-a" });
    const b = mem("Team dinner on 12-04 at the Fennick bistro, booked for six.", { session: "seat-b", createdAt: T0 + 10 * MIN });
    const v = sameVerdict(pair(a, b, 0.97));
    expect(v.verdict).toBe("apart");
  });
});
