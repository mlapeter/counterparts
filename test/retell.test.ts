/**
 * C1 (2026-12-16, Mike's decision): THE ENGINE SETTLES A NEAR-COPY ITSELF.
 *
 * A new memory that says an older one again (the embedder's cosine at
 * `RETELL_COSINE`, the words at `RETELL_WORDS`, same kind and `about`, neither
 * dated, nothing protected or core) is settled `changed` over it at once: actor
 * `detector`, source `retell`, on the trail, the result says so, and the
 * session can undo it (`settle {pair, undo: true}`) — only that kind of settle.
 *
 * Through the real doors: `remember`, `session_end`, `recall`, and the console's
 * `settle --undo`. On the real static table (potion-base-8M) except where a
 * case needs a closeness the table can't be made to give (a fake embedder,
 * said there). Hermetic: one temp dir per test.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { run } from "../src/adapters/cli/index.js";
import type { Io } from "../src/adapters/cli/index.js";
import { openStaticEmbedder } from "../src/adapters/claude-code/embed-client.js";
import { CLAUDE_AI_HOST } from "../src/adapters/hosts.js";
import { openServer } from "../src/adapters/mcp/index.js";
import type { McpServer, ToolResult } from "../src/adapters/mcp/index.js";
import type { SpawnPlan } from "../src/adapters/spawn.js";
import { CONTRADICTION_TUNABLES, RETELL_SOURCE, sameTelling } from "../src/core/reconsolidation.js";
import { similarity } from "../src/core/remember/index.js";
import { cosine } from "../src/core/physics/index.js";
import { Store } from "../src/core/store/index.js";
import type { Embedder } from "../src/core/store/index.js";

const SCOPE = "/work/retell";
const SESSION = "44444444-4444-4444-8444-444444444444";
const TABLE = openStaticEmbedder({ env: {} });
/** A word's vector as the detector reads it: only a whole English table entry has one. */
const wordNorm = (TABLE.embed as unknown as { wordNorm: (w: string) => number | null }).wordNorm;
const tabled = (w: string): number[] | null => (wordNorm(w) === null ? null : (TABLE.embed(w) as number[] | null));

/** One word changed. */
const A = "Their sister Ana lives in Lisbon and teaches piano to children at the conservatory.";
const A_AGAIN = "Their sister Ana lives in Lisbon and teaches piano to kids at the conservatory.";

/**
 * Mike's live /try/ session, 12-16 (`TRY-diagnosis.md`), read off the page. The
 * stored novelties were 0.44, 0.10 and 0.03: these reproduce them on the
 * static table, body only — R→A1 0.44, A1→A2 0.10, A2→B2 0.03. The two the
 * decision was made on are A1→A2 and A2→B2.
 */
const TRY = {
  R: "They're trying to get back into running.",
  A1: "They broke their ankle about four months ago (around August 2026) and haven't run since. They're trying to get back into running.",
  A2: "They broke their ankle about four months ago and haven't run since. They're trying to get back into running.",
  B2: "They're trying to get back into running after breaking their ankle four months ago; they haven't run since.",
  BOB: "Their co-worker Bob was running with them when they broke their ankle.",
};

let root: string;
let dir: string;
const open: { close(): void }[] = [];

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "counterparts-retell-")));
  dir = join(root, "store");
});

afterEach(() => {
  for (const c of open.splice(0)) {
    try {
      c.close();
    } catch {
      /* already closed */
    }
  }
  rmSync(root, { recursive: true, force: true });
});

function server(opts: { host?: string; embed?: Embedder } = {}): McpServer {
  const s = openServer({
    dir,
    env: {},
    scope: SCOPE,
    session: SESSION,
    embed: opts.embed ?? TABLE.embed,
    ...(opts.host === undefined ? {} : { host: opts.host }),
    lifecycle: { spawner: (_plan: SpawnPlan) => ({ pid: 4242 }) },
    manifestVersion: () => null,
  });
  open.push(s.counterpart);
  return s;
}

const sc = (r: ToolResult): Record<string, unknown> => r.structuredContent;
async function remember(s: McpServer, text: string, extra: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  return sc(await s.call("remember", { text, ...extra }));
}
const idOf = (r: Record<string, unknown>): string => String(r["id"]);
const neighbourIds = (r: Record<string, unknown>): string[] => ((r["neighbours"] as { id: string }[] | undefined) ?? []).map((n) => n.id);
const fade = (s: McpServer, id: string): number => s.counterpart.store.row(id)?.fade ?? 1;

describe("a near-copy is settled by the engine", () => {
  test("one word changed: retold names the older, a settled changed pair (detector, retell), not a neighbour, and recall shows it as earlier", async () => {
    const s = server();
    const a = idOf(await remember(s, A));
    const b = await remember(s, A_AGAIN);
    expect(b["stored"]).toBe(true);
    expect(b["retold"]).toMatchObject({ over: a });
    expect(String(b["retoldNote"])).toContain(`near-copy of ${a}`);
    expect(String(b["retoldNote"])).toContain("undo: true");
    expect(neighbourIds(b)).not.toContain(a);
    expect(b["neighboursHint"]).toBeUndefined();

    const store = s.counterpart.store;
    const pairId = String((b["retold"] as Record<string, unknown>)["pair"]);
    const pair = store.contradiction(pairId);
    expect(pair).toMatchObject({ state: "settled", how: "changed", source: RETELL_SOURCE, holds: idOf(b), over: a });
    const trail = store.contradictionSettles({ pairId });
    expect(trail.at(-1)).toMatchObject({ action: "settle", actor: "detector", undone: 0 });
    expect(String(trail.at(-1)?.why)).toContain("retold: near-copy");
    // Faded, not archived: its detail stays readable by id.
    expect(fade(s, a)).toBeLessThan(1);
    expect(store.row(a)?.archived).toBe(0);

    const read = JSON.stringify(sc(await s.call("recall", { ids: [a] })));
    expect(read).toContain("earlier");
    expect(read).toContain(idOf(b));

    // A writer settling the same pair hears it is settled, and how to undo.
    const again = sc(await s.call("remember", { settle: { holds: idOf(b), over: a, how: "changed", why: "same" } }));
    expect((again["settle"] as Record<string, unknown>)["reason"]).toBe("already-settled");
    expect(String((again["settle"] as Record<string, unknown>)["detail"])).toContain("undo: true");
  });

  test("protected, or core: no settle, no retold, still a neighbour", async () => {
    for (const how of ["protected", "core"] as const) {
      const s = server();
      const a = idOf(await remember(s, A));
      if (how === "protected") s.counterpart.store.updatePhysics(a, { protected: true });
      else s.counterpart.store.updatePhysics(a, { promotedIdentity: true });
      const b = await remember(s, A_AGAIN);
      expect(b["retold"]).toBeUndefined();
      expect(neighbourIds(b)).toContain(a);
      expect(s.counterpart.store.contradictionBetween(idOf(b), a)).toBeUndefined();
      s.counterpart.close();
      open.splice(open.indexOf(s.counterpart), 1);
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("a different about, or a different kind, at high cosine: no settle", async () => {
    const s = server();
    const a = idOf(await remember(s, A, { kind: "person" }));
    const otherKind = await remember(s, A_AGAIN, { kind: "fact" });
    expect(otherKind["retold"]).toBeUndefined();
    const b = idOf(await remember(s, "Their brother Rui lives in Porto and teaches violin to children at the conservatory.", { kind: "person" }));
    const otherAbout = await remember(s, "Their brother Rui lives in Porto and teaches violin to kids at the conservatory.", { kind: "person", about: "owner" });
    expect(otherAbout["retold"]).toBeUndefined();
    expect(s.counterpart.store.contradictionsOf([a, b]).get(a) ?? []).toEqual([]);
  });

  test("a new state in other words (meaning close, words apart) is not a retelling: the slot detector still proposes", async () => {
    // A fake embedder, the slot detector's own kind: the static table cannot be made to give cos >= 0.9 at words < 0.55.
    const TOPIC: Record<string, number> = { release: 0, published: 0, npm: 0, review: 0, waiting: 0 };
    const fake: Embedder = (text: string) => {
      const v = [0, 0, 0, 0.05];
      for (const w of text.toLowerCase().split(/[^a-z]+/)) if (TOPIC[w] !== undefined) v[0] = (v[0] ?? 0) + 1;
      return v;
    };
    const s = server({ embed: fake });
    const old = "The release is waiting on review.";
    const fresh = "Published to npm at last.";
    expect(similarity(old, fresh)).toBeLessThan(CONTRADICTION_TUNABLES.RETELL_WORDS);
    const a = idOf(await remember(s, old));
    const b = await remember(s, fresh);
    expect(b["retold"]).toBeUndefined();
    expect(b["slot"]).toMatchObject({ over: a });
  });

  /**
   * Different facts that read as copies by meaning AND by words (cos 0.90–0.99 on
   * the static table, words ≥ 0.55): the review of #1016's list, and the
   * builder's. Each must be kept as its own memory, the older not faded.
   */
  const DIFFERENT: [string, string][] = [
    ["Their son plays soccer every Saturday morning at the park near the school.", "Their daughter plays soccer every Saturday morning at the park near the school."],
    ["Their mother is allergic to peanuts and carries an epipen everywhere.", "Their father is allergic to peanuts and carries an epipen everywhere."],
    ["Weekly standup meeting with the design team every tuesday.", "Weekly standup meeting with the design team every thursday."],
    ["They like coffee in the morning.", "They don't like coffee in the morning."],
    ["They will attend the wedding in June.", "They won't attend the wedding in June."],
    ["They can drive a manual car.", "They cannot drive a manual car."],
    ["Their sister is pregnant with her first child.", "Their sister isn't pregnant with her first child."],
    ["They have two kids in elementary school.", "They have three kids in elementary school."],
    ["This is their first time visiting Japan.", "This is their second time visiting Japan."],
    // Done, then a plan: the done must not fade under the plan.
    ["They ran the half marathon in the spring.", "They plan to run the half marathon in the spring."],
    ["Anna renewed the car registration at the county office downtown on Monday morning, paying the fee with the blue card.", "Ben renewed the car registration at the county office downtown on Monday morning, paying the fee with the blue card."],
    ["Met with Sarah about the Q3 budget on Tuesday afternoon.", "Met with Sarah about the Q3 budget on Thursday afternoon."],
    ["The survey crew walked the alder path on morning number 3 of the autumn count.", "The survey crew walked the alder path on morning number 4 of the autumn count."],
    ["Mike renewed the car registration at the county office downtown on Monday morning, paying the fee with the blue card.", "Mike renewed the car registration at the county office downtown on Monday morning, paying the fee with the green card."],
    // The delta review of #1016: small words that carry the meaning.
    ["He plays soccer every Saturday morning at the park near the school.", "She plays soccer every Saturday morning at the park near the school."],
    ["His mother is allergic to peanuts and carries an epipen everywhere.", "Her mother is allergic to peanuts and carries an epipen everywhere."],
    ["Our dog sleeps on the couch in the living room every afternoon.", "Their dog sleeps on the couch in the living room every afternoon."],
    ["The rent on the downtown apartment went up this year.", "The rent on the downtown apartment went down this year."],
    ["They take the blood pressure medication before breakfast every day.", "They take the blood pressure medication after breakfast every day."],
    ["Maria is in the office on Fridays for the planning meeting.", "Maria is out of the office on Fridays for the planning meeting."],
    ["They are on the blood pressure medication for now.", "They are off the blood pressure medication for now."],
    ["The kitchen renovation came in over budget by a few thousand.", "The kitchen renovation came in under budget by a few thousand."],
    ["They must renew the passport before the trip to Portugal.", "They might renew the passport before the trip to Portugal."],
    ["They eat some meat at family dinners on holidays.", "They eat all meat at family dinners on holidays."],
    ["Sam and Alex are married and live near the lake.", "Sam and Alex were married and live near the lake."],
    // Kin and gender, and days, which read close by meaning (husband/wife 0.72, yesterday/tomorrow 0.70).
    ["Her husband works night shifts at the hospital downtown.", "Her wife works night shifts at the hospital downtown."],
    ["Their boyfriend is moving to Denver for a new job in March.", "Their girlfriend is moving to Denver for a new job in March."],
    ["Their uncle runs a bakery on the corner of Pine Street.", "Their aunt runs a bakery on the corner of Pine Street."],
    ["Their grandma knits scarves for the whole family every winter.", "Their grandpa knits scarves for the whole family every winter."],
    ["The dentist appointment for the kids was yesterday afternoon.", "The dentist appointment for the kids is tomorrow afternoon."],
    ["The plumber is coming today to fix the kitchen sink.", "The plumber is coming tomorrow to fix the kitchen sink."],
    ["Su hijo juega al futbol cada sabado en el parque.", "Su hija juega al futbol cada sabado en el parque."],
    ["Su hermano vive en Madrid y trabaja en un banco.", "Su hermana vive en Madrid y trabaja en un banco."],
    // Outside ASCII: the word rules read English only, so a line in another script is never settled.
    ["Встреча с Bob в офисе Acme про бюджет Q3.", "Встреча с Bob в офисе Acme про отпуск Q3."],
    ["Su hijo juega al fútbol cada sábado en el parque.", "Su hija juega al fútbol cada sábado en el parque."],
    // The third delta review: approximation, and one-sided modal or amount words.
    ["They quit their job at the bank last month.", "They almost quit their job at the bank last month."],
    ["They nearly quit their job at the bank last month.", "They quit their job at the bank last month."],
    ["They finished the marathon in Chicago.", "They almost finished the marathon in Chicago."],
    ["The kitchen renovation project is about done.", "The kitchen renovation project is done."],
    ["They move to Denver for the new job in the spring.", "They might move to Denver for the new job in the spring."],
    ["They eat meat at most meals with the family.", "They eat less meat at most meals with the family."],
    ["They go climbing on weekends with the team.", "They go climbing on weekends with the team less."],
    // Words off the English table match by root or not at all (subword pieces read them close).
    ["Il ragazzo gioca a calcio ogni sabato nel parco.", "La ragazza gioca a calcio ogni sabato nel parco."],
    ["Su esposo trabaja de noche en el hospital del centro.", "Su esposa trabaja de noche en el hospital del centro."],
  ];

  test("different facts that read as copies (son/daughter, mother/father, tuesday/thursday, like/don't, two/three, done/plan, Anna/Ben…): none settled", async () => {
    const v = (t: string): number[] => TABLE.embed(t) as number[];
    const T = CONTRADICTION_TUNABLES;
    for (const [first, second] of DIFFERENT) {
      // Both numeric gates pass: only the word-by-word reading tells them apart.
      expect(cosine(v(first), v(second))).toBeGreaterThanOrEqual(T.RETELL_COSINE);
      expect(similarity(first, second)).toBeGreaterThanOrEqual(T.RETELL_WORDS);
      expect(sameTelling(first, second, tabled)).toBe(false);
      const s = server();
      const a = idOf(await remember(s, first));
      const b = await remember(s, second);
      expect([second, b["retold"]]).toEqual([second, undefined]);
      expect(fade(s, a)).toBe(1);
      s.counterpart.close();
      open.splice(open.indexOf(s.counterpart), 1);
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("mother/father with titles of their own: still two memories", async () => {
    const s = server();
    const a = idOf(await remember(s, DIFFERENT[1]?.[0] as string, { title: "Mother's peanut allergy" }));
    const b = await remember(s, DIFFERENT[1]?.[1] as string, { title: "Father's peanut allergy" });
    expect(b["retold"]).toBeUndefined();
    expect(fade(s, a)).toBe(1);
  });

  test("two open tasks, kitchen and bathroom: neither fades the other off Still open", async () => {
    const s = server();
    const a = idOf(await remember(s, "Need to call the plumber about the kitchen sink leak this week.", { unresolved: true }));
    const b = await remember(s, "Need to call the plumber about the bathroom sink leak this week.", { unresolved: true });
    expect(b["retold"]).toBeUndefined();
    expect(fade(s, a)).toBe(1);
    // An open item is never settled this way, even by a copy that differs in one small word,
    // which settles when neither is open.
    const copy = "Need to call the plumber about kitchen sink leak this week.";
    const c = await remember(s, copy, { unresolved: true });
    expect(c["retold"]).toBeUndefined();
    expect(fade(s, a)).toBe(1);
    const t = server();
    const d = idOf(await remember(t, "Need to call the electrician about porch light this week."));
    const e = await remember(t, "Need to call the electrician about the porch light this week.");
    expect((e["retold"] as Record<string, unknown> | undefined)?.["over"]).toBe(d);
  });

  test("the same project note in another folder: each folder keeps its own", async () => {
    const text = "The deploy script needs the staging key rotated before the next release.";
    const alpha = openServer({ dir, env: {}, scope: "/work/alpha", session: SESSION, embed: TABLE.embed, lifecycle: { spawner: (_plan: SpawnPlan) => ({ pid: 4242 }) }, manifestVersion: () => null });
    open.push(alpha.counterpart);
    const a = idOf(await remember(alpha, text, { kind: "project" }));
    alpha.counterpart.close();
    open.splice(open.indexOf(alpha.counterpart), 1);
    const beta = openServer({ dir, env: {}, scope: "/work/beta", session: "66666666-6666-4666-8666-666666666666", embed: TABLE.embed, lifecycle: { spawner: (_plan: SpawnPlan) => ({ pid: 4242 }) }, manifestVersion: () => null });
    open.push(beta.counterpart);
    const b = await remember(beta, `${text} `, { kind: "project" });
    expect(b["stored"]).toBe(true);
    expect(b["retold"]).toBeUndefined();
    expect(beta.counterpart.store.row(a)?.fade ?? 1).toBe(1);
  });

  test("narrower than novelty under 0.1, on purpose: a telling that adds one content word is not settled", async () => {
    const s = server();
    const a = idOf(await remember(s, "Prefers aisle seats on long flights."));
    const b = await remember(s, "Prefers aisle seats on long flights, always.");
    const v = (t: string): number[] => TABLE.embed(t) as number[];
    expect(cosine(v("Prefers aisle seats on long flights."), v("Prefers aisle seats on long flights, always."))).toBeGreaterThan(0.95);
    expect(b["retold"]).toBeUndefined();
    expect(fade(s, a)).toBe(1);
  });

  test("still settled: kids/children, photo/picture, broke/breaking", async () => {
    const pairs: [string, string][] = [
      ["Kids love the lake cabin in summer.", "Children love the lake cabin in summer."],
      ["They framed a photo of the lake cabin for the hallway.", "They framed a picture of the lake cabin for the hallway."],
      ["They broke their wrist skiing last winter.", "They were breaking their wrist skiing last winter."],
    ];
    for (const [first, second] of pairs) {
      const s = server();
      const a = idOf(await remember(s, first));
      const b = await remember(s, second);
      expect([second, (b["retold"] as Record<string, unknown> | undefined)?.["over"]]).toEqual([second, a]);
      s.counterpart.close();
      open.splice(open.indexOf(s.counterpart), 1);
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("no window: a copy from weeks ago still settles", async () => {
    const s = server();
    const a = idOf(await remember(s, A));
    for (const d of ["2027-01-01", "2027-01-05", "2027-01-10", "2027-01-15", "2027-01-20", "2027-01-25", "2027-01-30", "2027-02-04", "2027-02-09"]) s.counterpart.store.advanceClock(d);
    expect(s.counterpart.store.livedDay() - (s.counterpart.store.row(a)?.birth_day ?? 0)).toBeGreaterThan(CONTRADICTION_TUNABLES.SLOT_WINDOW_DAYS);
    const b = await remember(s, A_AGAIN);
    expect(b["retold"]).toMatchObject({ over: a });
  });

  test("a memory held for removal is not settled under its near-copy", async () => {
    const s = server();
    const a = idOf(await remember(s, A));
    await s.call("recall", { ids: [a] });
    expect((sc(await s.call("remember", { remove: { id: a } }))["remove"] as Record<string, unknown>)["ok"]).toBe(true);
    const b = await remember(s, A_AGAIN);
    expect(b["stored"]).toBe(true);
    expect(b["retold"]).toBeUndefined();
    expect(s.counterpart.store.contradictionBetween(idOf(b), a)).toBeUndefined();
  });

  test("a write that names the memory in updates settles it as declared, and the engine adds nothing", async () => {
    const s = server();
    const a = idOf(await remember(s, A));
    const b = await remember(s, A_AGAIN, { updates: a, how: "changed" });
    expect(b["retold"]).toBeUndefined();
    expect(b["settled"]).toMatchObject({ ok: true, how: "changed", over: a });
    expect(s.counterpart.store.contradictionBetween(idOf(b), a)?.source).not.toBe(RETELL_SOURCE);
  });

  test("the night's own writing settles a retelling too", async () => {
    const s = server();
    const a = idOf(await remember(s, A));
    const scope = (s as unknown as { scope: string }).scope;
    const out = await s.counterpart.submitJot({ content: A_AGAIN, kind: "fact" }, { session: SESSION, scope, night: true });
    expect(out.deposited).toBe(true);
    expect(out.retold).toMatchObject({ over: a });
  });

  test("a dated memory and its near-copy are not settled", async () => {
    const s = server();
    const a = idOf(await remember(s, "Dentist cleaning with Dr Okafor at the Elm Street clinic, bring the insurance card.", { eventDate: "2027-01-12" }));
    const b = await remember(s, "Dentist cleaning with Dr Okafor at the Elm Street clinic, bring the insurance card along.");
    expect(b["retold"]).toBeUndefined();
    expect(s.counterpart.store.contradictionBetween(idOf(b), a)).toBeUndefined();
  });

  test("through session_end: the second entry retells an older memory and settles", async () => {
    const s = server();
    const a = idOf(await remember(s, A));
    const out = sc(
      await s.call("session_end", {
        memories: [
          { content: "The studio's kiln shelf needs a new post before the next firing.", kind: "fact" },
          { content: A_AGAIN, kind: "fact" },
        ],
      }),
    );
    const results = (out["results"] ?? out["outcomes"]) as Record<string, unknown>[];
    expect(results[0]?.["retold"]).toBeUndefined();
    expect(results[1]?.["retold"]).toMatchObject({ over: a });
    expect(s.counterpart.store.contradictionBetween(String(results[1]?.["id"]), a)?.source).toBe(RETELL_SOURCE);
  });

  test("the /try/ pairs: A1→A2 (novelty 0.10) and A2→B2 (0.03) settle; the Bob memory does not", async () => {
    // The numbers first, so a change of table shows here.
    const v = (t: string): number[] => TABLE.embed(t) as number[];
    expect(Math.round((1 - cosine(v(TRY.A1), v(TRY.A2))) * 100) / 100).toBe(0.1);
    expect(Math.round((1 - cosine(v(TRY.A2), v(TRY.B2))) * 100) / 100).toBe(0.03);

    const s = server();
    const r = idOf(await remember(s, TRY.R));
    const a1 = await remember(s, TRY.A1);
    expect(a1["retold"]).toBeUndefined(); // novelty 0.44 against R: a different memory
    const a2 = await remember(s, TRY.A2);
    expect(a2["retold"]).toMatchObject({ over: idOf(a1) });
    const b2 = await remember(s, TRY.B2);
    expect(b2["retold"]).toMatchObject({ over: idOf(a2) });
    // What B2 lists beside it is not the pile the engine just settled.
    expect(neighbourIds(b2)).not.toContain(idOf(a1));
    expect(neighbourIds(b2)).not.toContain(idOf(a2));
    const bob = await remember(s, TRY.BOB);
    expect(bob["retold"]).toBeUndefined();
    expect(s.counterpart.store.row(r)?.fade ?? 1).toBe(1);
  });
});

describe("the session's undo", () => {
  for (const host of [undefined, CLAUDE_AI_HOST]) {
    test(`settle {pair, undo: true} restores the older's strength and standing (${host ?? "local"})`, async () => {
      const s = server(host === undefined ? {} : { host });
      const a = idOf(await remember(s, A));
      const before = fade(s, a);
      const b = await remember(s, A_AGAIN);
      const pairId = String((b["retold"] as Record<string, unknown>)["pair"]);
      expect(fade(s, a)).toBeLessThan(before);

      const undone = sc(await s.call("remember", { settle: { pair: pairId, undo: true } }));
      expect(undone["reason"]).toBe("settle-only");
      const out = undone["settle"] as Record<string, unknown>;
      expect(out).toMatchObject({ ok: true, undo: true, pair: pairId, restored: a, state: "withdrawn" });
      expect(fade(s, a)).toBeCloseTo(before, 9);
      const pair = s.counterpart.store.contradiction(pairId);
      expect(pair?.state).toBe("withdrawn");
      expect(s.counterpart.store.contradictionSettles({ pairId }).at(-1)?.actor).toBe("session");
      expect(JSON.stringify(sc(await s.call("recall", { ids: [a] })))).not.toContain("earlier");

      // A second undo says it is done already.
      const twice = (sc(await s.call("remember", { settle: { pair: pairId, undo: true } }))["settle"]) as Record<string, unknown>;
      expect(twice).toMatchObject({ ok: false, reason: "already-undone" });

      // A later write does not settle that pair again.
      await remember(s, "Their sister Ana lives in Lisbon and teaches piano to young children at the conservatory.");
      expect(s.counterpart.store.contradiction(pairId)?.state).toBe("withdrawn");
      expect(s.counterpart.store.contradictionsOf([a]).get(a)?.filter((p) => (p.a === idOf(b) || p.b === idOf(b)) && p.state === "settled") ?? []).toEqual([]);
    });
  }

  test("refused on a writer's settle and on the owner's; the console's settle --undo still works", async () => {
    const s = server();
    const x = idOf(await remember(s, "The garden shed roof leaks over the potting bench when it rains hard."));
    const y = idOf(await remember(s, "The garden shed roof was patched with new felt on Saturday."));
    const settled = sc(await s.call("remember", { settle: { holds: y, over: x, how: "changed", why: "patched" } }));
    const pairId = String((settled["settle"] as Record<string, unknown>)["pair"]);
    const refused = (sc(await s.call("remember", { settle: { pair: pairId, undo: true } }))["settle"]) as Record<string, unknown>;
    expect(refused).toMatchObject({ ok: false, reason: "not-engine-settled" });
    expect(s.counterpart.store.contradiction(pairId)?.state).toBe("settled");

    // The engine's own, undone by the owner at the console.
    const a = idOf(await remember(s, A));
    const b = await remember(s, A_AGAIN);
    const retell = String((b["retold"] as Record<string, unknown>)["pair"]);
    s.counterpart.close();
    open.splice(open.indexOf(s.counterpart), 1);
    const out: string[] = [];
    const io: Io = { out: (l) => out.push(l), err: (l) => out.push(l) };
    expect(await run(["settle", "--undo", retell, "--dir", dir], { io })).toBe(0);
    const r = Store.open({ dir, observer: true });
    expect(r.contradiction(retell)?.state).toBe("withdrawn");
    expect(r.row(a)?.fade ?? 1).toBe(1);
    r.close();

    // The owner's own settle, from the console: a session's undo is refused.
    const p = idOf({ id: (await (async () => {
      expect(await run(["settle", "--holds", idOf(b), "--against", a, "--how", "changed", "--why", "mine", "--dir", dir], { io })).toBe(0);
      const q = Store.open({ dir, observer: true });
      const id = q.contradictionBetween(idOf(b), a)?.id;
      q.close();
      return id;
    })()) });
    const again = server();
    const owner = (sc(await again.call("remember", { settle: { pair: p, undo: true } }))["settle"]) as Record<string, unknown>;
    expect(owner).toMatchObject({ ok: false, reason: "not-engine-settled" });
    expect(again.counterpart.store.contradiction(p)?.state).toBe("settled");
  });
});
