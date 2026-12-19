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
import type { SameMemory, SamePairInput } from "../src/core/sleep/same.js";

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
    expect(v.decidedBy).toBe("yes-no:negation");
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
      "On 11-03 at 14:05 Avery approved the spring dinner menu and venue booking. Separately, the garage door opener needs new batteries before winter weather arrives.",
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
    const v = sameVerdict(pair(a, b, 0.88));
    expect(v.verdict).toBe("merge");
    expect(v.decidedBy).toBe("close-and-shared");
    expect(v.keep).toBe(b.id);
  });

  test("further in meaning, held together by a shared strong anchor", () => {
    const a = mem("Deploy of commit 3be0f7a2 on 11-03 at 09:40, page checked.", { session: "seat-a" });
    const b = mem("Checked the site after the 09:40 deploy (3be0f7a2) on 11-03: clean.", {
      session: "seat-b",
      createdAt: T0 + 20 * MIN,
    });
    const v = sameVerdict(pair(a, b, 0.78));
    expect(v.verdict).toBe("merge");
    expect(v.decidedBy).toBe("anchored");
  });

  test("carry names the kinds of particular only the other side holds, never its text", () => {
    const a = mem("Backup on 11-03 finished; Avery checked it.", { session: "seat-a" });
    const b = mem("Backup on 11-03 at 14:05 finished; Avery checked it and it was fine overall.", {
      session: "seat-b",
      createdAt: T0 + MIN,
    });
    const v = sameVerdict(pair(a, b, 0.9));
    expect(v.verdict).toBe("merge");
    expect(v.keep).toBe(b.id);
    expect(v.carry).toBeNull();
    const w = sameVerdict(pair(b, mem("Backup on 11-03 at 14:05 finished.", { createdAt: T0 + MIN }), 0.9));
    expect(w.verdict).toBe("merge");
    expect(w.keep).toBe(b.id);
  });
});

describe("newer: a later state, never a blind merge", () => {
  test("not done, then done (same seat)", () => {
    const a = mem("The 11-03 restore drill is not done yet.", { session: "seat-a" });
    const b = mem("The 11-03 restore drill is done.", { session: "seat-a", createdAt: T0 + 2 * 3_600_000 });
    const v = sameVerdict(pair(a, b, 0.9));
    expect(v.verdict).toBe("newer");
    expect(v.keep).toBe(b.id);
    expect(v.decidedBy).toBe("yes-no:status-moved");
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

function buildStore(): string {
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
  ins.run("mem_000000000002", "memory", "fact", "authored", "11-03 14:05: npm publish of 0.4.8 done, Avery confirmed it is published.", "/w", "s2", T0 + MIN, "{}");
  ins.run("mem_000000000003", "memory", "fact", "authored", "Release 0.4.9 went out to npm on 11-03 at 14:05; Avery said it is published.", "/w", "s3", T0 + 2 * MIN, "{}");
  ins.run("mem_000000000004", "memory", "self", "episode", "Release 0.4.8 went out to npm on 11-03 at 14:05.", "/w", "s4", T0 + 3 * MIN, '{"chapter":1}');
  db.close();
  const cache = new Database(join(dir, "cache.sqlite"));
  cache.exec(
    "create table neighbours (memory_id text, rank integer, neighbour_id text, cosine real); create table embeddings (memory_id text primary key, dim integer, vec blob)",
  );
  const nb = cache.prepare("insert into neighbours values (?,?,?,?)");
  nb.run("mem_000000000001", 0, "mem_000000000002", 0.91);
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
    expect(rows[0]?.["cos"]).toBe(0.91);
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
