/**
 * A FIX STANDS BESIDE THE PROBLEM IT FIXED (2026-12-23, the smaller #1074).
 *
 *   - `how: "resolved"` at every door: a `changed` pair with source `resolution`,
 *     nothing cut or hidden, the problem still current;
 *   - the night is shown a fix's problem even when their words share nothing,
 *     and is asked to settle the fix over it;
 *   - recall says "Since then: <the fix>" in front of the problem, never a
 *     deleted fix, nor one from a folder that is off or paused.
 *
 * Invented examples only. Hermetic: every test opens its own temp store and
 * removes it. No model is called: the "dreamer" is the test, calling the
 * module as the MCP tool does.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { run } from "../src/adapters/cli/index.js";
import { TITLE_ASKED_NOTE } from "../src/adapters/mcp/server-words.js";
import { CLAUDE_AI_HOST } from "../src/adapters/hosts.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import { toolDefinitions } from "../src/adapters/mcp/tools.js";
import { type ScopeMode, foldersOn, readScopes, setScope, writeScopes } from "../src/adapters/scopes.js";
import { Counterpart } from "../src/core/counterpart.js";
import { headOf, standingOf } from "../src/core/recall/index.js";
import { DREAM_TUNABLES } from "../src/core/dream/index.js";
import { NEIGHBOURS_HINT, RESOLUTION_SOURCE } from "../src/core/reconsolidation.js";
import type { PutInput } from "../src/core/store/index.js";
import { UNRESOLVED_META_KEY } from "../src/core/mint.js";

let dir: string;
const open: Counterpart[] = [];
let dateN = 0;

beforeEach(() => {
  dateN = 0;
  dir = mkdtempSync(join(tmpdir(), "counterparts-reversals-"));
});

afterEach(() => {
  for (const c of open.splice(0)) {
    try {
      c.close();
    } catch {
      /* already closed */
    }
  }
  rmSync(dir, { recursive: true, force: true });
});

const SESSION = "s-reversals";

function brain(): Counterpart {
  const c = Counterpart.open({ dir, identity: { name: "Robin" }, now: () => Date.now() + dateN * 86_400_000 });
  open.push(c);
  return c;
}
function date(n: number): string {
  return new Date(Date.UTC(2026, 8, 1) + n * 86_400_000).toISOString().slice(0, 10);
}
function nextDay(c: Counterpart): void {
  dateN += 1;
  c.store.advanceClock(date(dateN));
}
function mem(c: Counterpart, body: string, over: Partial<PutInput> = {}): string {
  const day = c.store.livedDay();
  return c.store.put({
    type: "memory",
    kind: "fact",
    about: "work",
    body,
    salience: { relevance: 0.5, emotional: 0.1, predictive: 0.5 },
    physics: { birthDay: day, lastUsedDay: day },
    ...over,
  } as PutInput);
}
/** A night through the MCP `dream` tool, the door the dreamer uses: begin, then propose these changes. */
async function dreamTool(c: Counterpart, changes: Record<string, unknown>[]): Promise<{ landed: Record<string, number>; fold: string | undefined }> {
  const s = new McpServer({ counterpart: c, session: SESSION, scope: "/proj" });
  const begin = await s.call("dream", { phase: "begin", session: SESSION });
  if (begin.isError === true) throw new Error("begin refused");
  const dream = begin.structuredContent["dream"] as string;
  const p = await s.call("dream", { phase: "propose", session: SESSION, dream, changes });
  if (p.isError === true || p.structuredContent["landed"] === undefined) throw new Error(`propose refused: ${JSON.stringify(p.structuredContent).slice(0, 300)}`);
  const made = (p.structuredContent["made"] as { action: string; id: string }[] | undefined) ?? [];
  return { landed: p.structuredContent["landed"] as Record<string, number>, fold: made.find((m) => m.action === "gist")?.id };
}
function payload(r: { content: readonly { text?: string }[] }): Record<string, unknown> {
  return JSON.parse(r.content[0]?.text ?? "{}") as Record<string, unknown>;
}

// Invented: a busy day's digest carries the incident in one line among others.
const INCIDENT =
  "Tue: the cellar steps iced over and the delivery lad slipped carrying the coal sack, barking his shin; also the parlour stove smoked all morning, and the tabby had four kittens behind the mangle.";
const FIX =
  "Thu: the cellar steps were salted and a rail put up, and the delivery lad has carried the coal sack down them twice since without slipping.";

describe("write: the doors take a fix, in few words", () => {
  test("`updates` and `how` name a fix on every host and both write doors; nothing asks for a change to be its own memory", () => {
    for (const host of [false, true, CLAUDE_AI_HOST] as const) {
      const defs = new Map(toolDefinitions(host).map((t) => [String(t["name"]), t]));
      for (const door of ["remember", "session_end"]) {
        const schema = JSON.stringify(defs.get(door)?.["inputSchema"]);
        expect(schema).toContain("Id of a memory this revises; a problem fixed, how: resolved.");
        expect(schema).toContain("resolved (a fix: the old stays)");
        expect(schema).toContain('"enum":["changed","corrected","open","resolved"]');
        expect(String(defs.get(door)?.["description"])).not.toContain("what changed since");
      }
      // Feelings carry on a `changed` alone: a fix leaves them where they are.
      expect(JSON.stringify(defs.get("remember"))).toContain("With changed, its feelings carry if none sent");
    }
    expect(NEIGHBOURS_HINT).toContain("If it fixes or answers one, how: resolved");
  });

  // The answer comes after the pair is made: it cannot be made again as `resolved`, undone here, or resent, so it gives
  // no advice about that; and the entry sent `resolved` reads as a resolution at every door (review of 53711468).
  const ADVICE = /how: resolved|about this one thing|one-topic/;
  const settledOn = (r: Record<string, unknown>): { ok?: unknown; how?: unknown; source?: unknown; note?: unknown } => (r["settled"] ?? {}) as { ok?: unknown };

  for (const door of ["remember", "session_end"] as const) {
    const write = async (s: McpServer, m: Record<string, unknown>): Promise<Record<string, unknown>> => {
      if (door === "remember") return payload(await s.call("remember", m));
      const { text, ...rest } = m;
      return (payload(await s.call("session_end", { session: SESSION, memories: [{ content: text, ...rest }] }))["outcomes"] as Record<string, unknown>[])[0]!;
    };

    test(`${door}: the answer to a fix says it is a resolution, with no word of a change`, async () => {
      const c = brain();
      const s = new McpServer({ counterpart: c, session: SESSION, scope: "/proj" });
      const incident = String(payload(await s.call("remember", { text: INCIDENT, title: "Tue: the lad slipped on the iced cellar steps; stove; kittens" }))["id"]);
      // A synonym the door reads as `resolved`: the pair says what it is, not the word sent.
      const fix = settledOn(await write(s, { text: FIX, title: "Cellar steps salted and railed", updates: incident, how: "mended" }));
      expect(fix.ok).toBe(true);
      expect(String(fix.note)).toContain("keeps its strength and stays current");
      expect(String(fix.note)).not.toMatch(ADVICE);
      expect(fix.source).toBe(RESOLUTION_SOURCE);
    });

    test(`${door}: a change's answer, and a plain close's, give no advice that can no longer be followed`, async () => {
      const c = brain();
      const s = new McpServer({ counterpart: c, session: SESSION, scope: "/proj" });
      const plan = String(payload(await s.call("remember", { text: "Wren and Mae plan to take the harbour cottage from the spring.", title: "Wren and Mae: the harbour cottage" }))["id"]);
      const off = settledOn(await write(s, { text: "Wren and Mae have given up the harbour cottage; they stay in the lane.", title: "Wren and Mae: the harbour cottage called off", updates: plan }));
      expect(off.ok).toBe(true);
      expect(off.source).toBeUndefined();
      expect(String(off.note ?? "")).not.toMatch(ADVICE);
      for (const [i, close] of [{ status: "done" }, { eventDate: "none" }, { unresolved: false }].entries()) {
        const thing = ["the chimney sweep", "the coal merchant", "the piano tuner"][i]!;
        const older = String(payload(await s.call("remember", { text: `Write to ${thing} about the spring visit.`, title: `Write to ${thing}`, ...("eventDate" in close ? { eventDate: date(9) } : { unresolved: true }) }))["id"]);
        const done = settledOn(await write(s, { text: `Wrote to ${thing} about the spring visit; done.`, title: `Wrote to ${thing}`, updates: older, ...close }));
        expect(done.ok).toBe(true);
        expect(String(done.note ?? "")).not.toMatch(ADVICE);
      }
    });
  }

});

// A plan in a memory about that one thing, and its calling-off (invented).
const PLAN = "Planned: the whole household goes to the county fair on Saturday, leaving at seven in the cart.";
const CALLED_OFF = "The county fair trip is off: the cart axle cracked, so nobody is going this Saturday after all.";

describe("through remember: a plan called off is `changed`; a fix is `resolved`", () => {
  test("a plan called off, with updates: the plan reads earlier, now the change", async () => {
    const c = brain();
    nextDay(c);
    const s = new McpServer({ counterpart: c, session: SESSION, scope: "/proj" });
    const plan = String(payload(await s.call("remember", { text: PLAN, title: "Saturday: the county fair, all of us" }))["id"]);
    nextDay(c);
    const off = payload(await s.call("remember", { text: CALLED_OFF, updates: plan }));
    expect(off["stored"]).toBe(true);
    const offId = String(off["id"]);
    const byId = await s.call("recall", { ids: [plan] });
    const memories = (byId.structuredContent["memories"] as { id: string; standing?: string }[]) ?? [];
    expect(memories.find((m) => m.id === plan)?.standing).toBe(`earlier — now ${offId}`);
    expect(c.store.contradictionBetween(offId, plan)?.source).not.toBe(RESOLUTION_SOURCE);
  });

  test("a fix sent with how: resolved over a day's digest: nothing cut, nothing hidden, \"Since then\" in front, the digest's other topics still surface, no title carried", async () => {
    const c = brain();
    nextDay(c);
    nextDay(c);
    const s = new McpServer({ counterpart: c, session: SESSION, scope: "/proj" });
    const incidentId = String(payload(await s.call("remember", { text: INCIDENT, title: "Tue: the lad slipped on the iced cellar steps; stove; kittens", feelings: ["frightened (strong)"] }))["id"]);
    const before = c.store.row(incidentId)?.fade;
    nextDay(c);
    nextDay(c);
    const fix = payload(await s.call("remember", { text: FIX, updates: incidentId, how: "resolved" }));
    expect(fix["stored"]).toBe(true);
    const fixId = String(fix["id"]);
    // Both stand, so the incident's feelings stay its own (#1076's carry is for a change): none came to the fix,
    // and the incident's still count in the store-wide reads.
    expect(fix["feelings"]).toBeUndefined();
    expect(c.store.feelingsFor(fixId)).toHaveLength(0);
    expect(c.store.feelingsLive().map((f) => f.memory_id)).toContain(incidentId);
    // A strongly felt incident keeps its strength; it is not earlier and has no head.
    expect(c.store.row(incidentId)?.fade).toBe(before);
    expect(c.store.row(incidentId)?.fade).toBe(1);
    expect(headOf(c.store, incidentId)).toBeNull();
    const pair = c.store.contradictionBetween(fixId, incidentId);
    expect(pair).toMatchObject({ state: "settled", how: "changed", source: RESOLUTION_SOURCE, holds: fixId, over: incidentId });
    // The fix is its own thing: it does not take the incident's title.
    expect(c.store.row(fixId)?.title ?? "").not.toContain("slipped on the iced cellar steps; stove; kittens");
    // By id: the incident's standing names what came since, by its words; the fix points back.
    const byId = await s.call("recall", { ids: [incidentId] });
    const standing = ((byId.structuredContent["memories"] as { id: string; standing?: string }[]) ?? []).find((m) => m.id === incidentId)?.standing ?? "";
    expect(standing).toStartWith("since then: ");
    expect(standing).toContain(fixId);
    expect(standingOf(c.store, incidentId)?.prefix).toStartWith("Since then: ");
    expect(standingOf(c.store, fixId)?.suffix).toContain(`resolves [${incidentId}]`);
    // A turn about one of the digest's OTHER topics still reaches the digest, labelled.
    const turn = c.recallForTurn({ sessionId: "s-turn", text: "the tabby had four kittens behind the mangle" });
    expect([...turn.decision.surfaced, ...turn.decision.footnotes]).toContain(incidentId);
    expect(turn.injection).toContain("Since then: ");
    // Facts mode says it too.
    const facts = String((await s.call("recall", { question: "tabby kittens mangle cellar steps", mode: "facts" })).structuredContent["answer"]);
    expect(facts).toContain(`(${fixId})`);
    expect(facts).toContain("since then: ");
  });

  test("two fixes on one incident do not stack: the incident keeps its strength, the newest is named first", async () => {
    const c = brain();
    nextDay(c);
    const s = new McpServer({ counterpart: c, session: SESSION, scope: "/proj" });
    const incidentId = String(payload(await s.call("remember", { text: INCIDENT, title: "The lad slipped on the iced cellar steps" }))["id"]);
    nextDay(c);
    const first = String(payload(await s.call("remember", { text: FIX, title: "Cellar steps salted", updates: incidentId, how: "resolved" }))["id"]);
    nextDay(c);
    const second = String(
      payload(await s.call("remember", { text: "Sat: the cellar steps got a proper rubber tread and a lamp, and the delivery lad says they are the best steps on the round now.", title: "Cellar steps: tread and lamp", updates: incidentId, how: "resolved" }))["id"],
    );
    expect(c.store.row(incidentId)?.fade).toBe(1);
    const prefix = standingOf(c.store, incidentId)?.prefix ?? "";
    expect(prefix).toStartWith(`Since then: Cellar steps: tread and lamp [${second}], [${first}]`);
  });

  test("a resolution closes the reminder it resolves: the date is spent, not carried onto the fix", async () => {
    const c = brain();
    nextDay(c);
    const s = new McpServer({ counterpart: c, session: SESSION, scope: "/proj" });
    const ahead = date(dateN + 5);
    const dated = payload(await s.call("remember", { text: "The cellar steps are icy: get them salted before the coal comes.", title: "Salt the cellar steps", eventDate: ahead, remind: "plain" }));
    const datedId = String(dated["id"]);
    expect(c.store.row(datedId)?.event_date).toBe(ahead);
    nextDay(c);
    const fix = payload(await s.call("remember", { text: FIX, title: "Cellar steps salted and railed", updates: datedId, how: "resolved" }));
    const fixId = String(fix["id"]);
    expect(c.store.row(fixId)?.event_date ?? null).toBeNull();
    expect(c.store.readProse(fixId).meta["remind"] ?? null).toBeNull();
  });

  test("a resolution closes the open item it resolves: the thread does not move on to the fix, open", async () => {
    const c = brain();
    nextDay(c);
    const s = new McpServer({ counterpart: c, session: SESSION, scope: "/proj" });
    const open = String(payload(await s.call("remember", { text: "Still to sort: the cellar steps ice over every frost and someone will fall.", title: "The icy cellar steps", unresolved: true }))["id"]);
    expect(c.store.readProse(open).meta[UNRESOLVED_META_KEY]).toBe(true);
    nextDay(c);
    const fixId = String(payload(await s.call("remember", { text: FIX, title: "Cellar steps salted and railed", updates: open, how: "resolved" }))["id"]);
    expect(c.store.readProse(fixId).meta[UNRESOLVED_META_KEY] ?? false).not.toBe(true);
    expect(c.store.readProse(open).meta[UNRESOLVED_META_KEY] ?? false).not.toBe(true);
    // Still current and whole: a resolution, not a cut.
    expect(c.store.row(open)?.fade).toBe(1);
    expect(standingOf(c.store, open)?.prefix).toStartWith("Since then: Cellar steps salted and railed");
  });

  test("a fix archived by the owner is not named", async () => {
    const c = brain();
    nextDay(c);
    const s = new McpServer({ counterpart: c, session: SESSION, scope: "/proj" });
    const incidentId = String(payload(await s.call("remember", { text: INCIDENT, title: "The lad slipped on the iced cellar steps" }))["id"]);
    nextDay(c);
    const fixId = String(payload(await s.call("remember", { text: FIX, title: "Cellar steps salted", updates: incidentId, how: "resolved" }))["id"]);
    expect(standingOf(c.store, incidentId)?.prefix).toContain(fixId);
    c.store.archive(fixId, "owner-removed");
    expect(standingOf(c.store, incidentId)?.prefix ?? "").not.toContain(fixId);
  });
});

describe("night: a fix is resolved, a plan called off is changed", () => {
  test("the launch asks for it, and only over a memory about that one thing", () => {
    const c = brain();
    const prompt = c.dreams.launchPrompt({ session: SESSION });
    expect(prompt).toContain("settle it over the problem itself (the leak, the failed build, the quarrel), how: resolved, not only over a request or plan for the fix: a fix may resolve both the problem and the request, so settle each. holds is the memory that says it was done, never the request.");
    expect(prompt).toContain("A plan dropped or news taken back: settle it over the plan, how: changed. Only over a memory about that one thing, not a day of several.");
    expect(prompt).toContain("If it eased because something since fixed or answered it, also settle that memory over it, how: resolved.");
    expect(prompt).toContain("how: changed|corrected|open|resolved");
  });

  test("through the MCP dream tool: a fix resolved over a digest, then folded: the digest keeps its strength and its other topics, and says since then", async () => {
    const c = brain();
    nextDay(c);
    nextDay(c);
    const incident = mem(c, INCIDENT, { title: "Tue: the lad slipped on the cellar steps; stove; kittens" });
    nextDay(c);
    nextDay(c);
    const fix = mem(c, FIX, { title: "The cellar steps are salted and railed now" });
    const other = mem(c, "Thu: the chimney sweep came for the parlour stove and it draws properly again.");
    const s = new McpServer({ counterpart: c, session: SESSION, scope: "/proj" });
    const begin = await s.call("dream", { phase: "begin", session: SESSION });
    expect(begin.isError ?? false).toBe(false);
    const dreamId = begin.structuredContent["dream"] as string;
    const p = await s.call("dream", {
      phase: "propose",
      session: SESSION,
      dream: dreamId,
      changes: [
        { action: "settle", holds: fix, over: incident, how: "resolved", why: "the steps were salted and railed since the slip" },
        { action: "gist", fold: true, kind: "fact", title: "The house this week: what holds now", text: "The cellar steps are salted and railed; the parlour stove draws again.", sources: [fix, other] },
      ],
    });
    expect(p.isError ?? false).toBe(false);
    expect(JSON.stringify(p.structuredContent)).toContain("settled-resolved");
    expect(c.store.row(incident)?.fade).toBe(1);
    expect(headOf(c.store, incident)).toBeNull();
    expect(standingOf(c.store, incident)?.prefix).toBe(`Since then: The cellar steps are salted and railed now [${fix}]: `);
    // The fold does not claim the incident as earlier: it is not.
    const fold = c.store.contradictionsOf([fix]).get(fix)?.find((x) => x.source === "fold")?.holds as string;
    expect(standingOf(c.store, fold)?.suffix ?? "").not.toContain(incident);
    // Another topic of the digest still reaches it on a turn.
    const turn = c.recallForTurn({ sessionId: "s-turn", text: "the tabby had four kittens behind the mangle" });
    expect([...turn.decision.surfaced, ...turn.decision.footnotes]).toContain(incident);
  });

  test("through the MCP dream tool: a fix whose words share nothing with the incident still arrives beside it, cued by a person they share; a routine memory about them is not cued", async () => {
    const c = brain();
    nextDay(c);
    const jem = c.schemas.mention({ name: "Jem", kind: "person", source: "Jem", chunkRef: "card-jem", aliases: [], day: c.store.livedDay() });
    if (!jem.ok || jem.id === null) throw new Error("no card");
    const s = new McpServer({ counterpart: c, session: SESSION, scope: "/proj" });
    const incident = String(payload(await s.call("remember", { text: "Sunday: the rowing boat swamped off the jetty and Jem hauled everyone out by their collars.", title: "The boat swamped off the jetty", feelings: ["frightened (strong)"] }))["id"]);
    const routine = String(payload(await s.call("remember", { text: "Jem swept the yard and stacked the kindling by the back door.", title: "Jem swept the yard", salience: 0.2 }))["id"]);
    // Some unrelated memories, so the shared person is a rare cue.
    for (let i = 0; i < 6; i++) await s.call("remember", { text: `Filler ${String(i)}: the parish bell was rung at noon for the market, as every Tuesday.`, title: `Market bell ${String(i)}` });
    const first = await s.call("dream", { phase: "begin", session: SESSION });
    const d1 = first.structuredContent["dream"] as string;
    await s.call("dream", { phase: "propose", session: SESSION, dream: d1, changes: [] });
    await s.call("dream", { phase: "journal", session: SESSION, dream: d1, title: "t", text: "A quiet night." });
    nextDay(c);
    nextDay(c);
    const fix = String(payload(await s.call("remember", { text: "Thursday: Jem brought back tarred oakum from the chandler and every seam was caulked by noon.", title: "Every seam caulked" }))["id"]);
    expect(c.store.subjectsOf(fix)).toContain(jem.id);
    const begin = await s.call("dream", { phase: "begin", session: SESSION });
    expect(begin.isError ?? false).toBe(false);
    const bundle = String(begin.structuredContent["bundle"] ?? JSON.stringify(begin.structuredContent));
    const freshLine = bundle.split("\n").find((l) => l.includes(" · cued: ")) ?? "";
    expect(freshLine).not.toBe("");
    expect(bundle).toContain("The boat swamped off the jetty");
    // The bundle object says which: the incident is cued beside the fix, the routine one is not.
    const b = c.dreams.begin({ session: SESSION, scope: "/proj" });
    if (!b.ok) throw new Error(b.reason);
    const entry = b.bundle.fresh.find((f) => f.id === fix);
    expect(entry?.cued ?? []).toContain(incident);
    expect(entry?.cued ?? []).not.toContain(routine);
  });

  test("the night's room: cued older memories come from their own budget, so every new memory still gets its place", async () => {
    const build = async (cued: number): Promise<{ fresh: string[]; cuedSeen: number; waiting: number }> => {
      const was = DREAM_TUNABLES.CUED;
      (DREAM_TUNABLES as { CUED: number }).CUED = cued;
      try {
        const sub = mkdtempSync(join(tmpdir(), "counterparts-reversals-room-"));
        try {
          let n = 0;
          const c = Counterpart.open({ dir: sub, identity: { name: "Robin" }, now: () => Date.now() + n * 86_400_000 });
          const next = (): void => {
            n += 1;
            c.store.advanceClock(new Date(Date.UTC(2026, 8, 1) + n * 86_400_000).toISOString().slice(0, 10));
          };
          next();
          for (const name of ["Jem", "Ada"]) c.schemas.mention({ name, kind: "person", source: name, chunkRef: `card-${name}`, aliases: [], day: c.store.livedDay() });
          const s = new McpServer({ counterpart: c, session: SESSION, scope: "/proj" });
          for (let i = 0; i < 12; i++) await s.call("remember", { text: `Older, felt ${String(i)}: Jem and Ada quarrelled about the ${String(i)}th fence post by the lane and both were upset for days.`, title: `Jem and Ada, the fence post ${String(i)}`, feelings: ["frightened (strong)"] });
          const d = await s.call("dream", { phase: "begin", session: SESSION });
          await s.call("dream", { phase: "propose", session: SESSION, dream: d.structuredContent["dream"] as string, changes: [] });
          await s.call("dream", { phase: "journal", session: SESSION, dream: d.structuredContent["dream"] as string, title: "t", text: "Quiet." });
          next();
          next();
          for (let i = 0; i < 40; i++) await s.call("remember", { text: `New ${String(i)}: Jem mended the ${String(i)}th rail of the gate while Ada held the lantern, and it held.`, title: `The gate rail ${String(i)}` });
          const b = c.dreams.begin({ session: SESSION, scope: "/proj" });
          if (!b.ok) throw new Error(b.reason);
          const out = { fresh: b.bundle.fresh.map((f) => f.id), cuedSeen: b.bundle.fresh.reduce((k, f) => k + (f.cued?.length ?? 0), 0), waiting: b.bundle.queue.waiting };
          c.close();
          return out;
        } finally {
          rmSync(sub, { recursive: true, force: true });
        }
      } finally {
        (DREAM_TUNABLES as { CUED: number }).CUED = was;
      }
    };
    const without = await build(0);
    const withCued = await build(3);
    expect(withCued.cuedSeen).toBeGreaterThan(0);
    expect(withCued.fresh.length).toBe(without.fresh.length);
    expect(withCued.waiting).toBe(without.waiting);
  });

  test("through the MCP dream tool: one fix resolves both the incident and the request for the fix; each reads since then", async () => {
    const c = brain();
    nextDay(c);
    const incident = mem(c, "Sun: the attic pipe burst and brought down the plaster in the back bedroom; nobody was in it.", { title: "The attic pipe burst" });
    nextDay(c);
    const request = mem(c, "Mon: asked the plumber whether the attic pipe can be lagged; he said Thursday.", { title: "Lagging asked for, Thursday" });
    nextDay(c);
    nextDay(c);
    const fix = mem(c, "Thu: the plumber put in a new length of attic pipe and lagged it end to end.", { title: "Attic pipe replaced and lagged" });
    const out = await dreamTool(c, [
      { action: "settle", holds: fix, over: incident, how: "resolved", why: "replaced since it burst" },
      { action: "settle", holds: fix, over: request, how: "resolved", why: "the lagging asked for went in" },
    ]);
    expect(out.landed["settled-resolved"]).toBe(2);
    for (const id of [incident, request]) {
      expect(c.store.row(id)?.fade).toBe(1);
      expect(standingOf(c.store, id)?.prefix).toBe(`Since then: Attic pipe replaced and lagged [${fix}]: `);
    }
  });

});

describe("counterparts settle: a resolution in plain words", () => {
  test("--how resolved, and the list after it, say both memories stand; nothing holds over anything", async () => {
    const c = brain();
    const incident = mem(c, INCIDENT);
    const fix = mem(c, FIX);
    c.close();
    const settle = async (...args: string[]): Promise<string> => {
      const out: string[] = [];
      expect(await run(["settle", ...args, "--dir", dir], { io: { out: (l: string) => void out.push(l), err: (l: string) => void out.push(l) } })).toBe(0);
      return out.join("\n");
    };
    const done = await settle("--holds", fix, "--against", incident, "--how", "resolved", "--why", "salted since");
    expect(done).toMatch(new RegExp(`^Settled ctr_\\w+: resolved — ${fix} resolves ${incident}, and both memories stand\\.`));
    const list = await settle();
    expect(list).toContain(`resolved: ${fix} resolves ${incident}, both stand — you, lived day`);
    for (const text of [done, list]) expect(text).not.toMatch(/: changed|changed:|holds over/);
  });
});

/** The label a turn puts in front of the problem, if any. */
const sinceLine = (injection: string | null): string => (injection ?? "").split("\n").find((l) => l.includes("Since then: ")) ?? "";

/** Unrelated memories, so the problem's own words are rare enough to reach it. */
async function filler(s: McpServer): Promise<void> {
  for (let i = 0; i < 6; i++) await s.call("remember", { text: `Filler ${String(i)}: the parish bell was rung at noon for the market, as every Tuesday.`, title: `Market bell ${String(i)}` });
}

describe("end to end: days apart, through the tools", () => {
  const PROBLEM = "Sunday: the rowing boat swamped off the jetty and Jem hauled everyone out by their collars.";
  const MEND = "Thursday: Jem brought back tarred oakum from the chandler and every seam was caulked by noon.";
  const UNRELATED = "Sunday: Ada's kite tore on the hawthorn and she cried all the way home.";

  /** The problem, an unrelated felt trouble, some filler, a quiet night; then days later the fix, saved plainly. */
  async function week(c: Counterpart): Promise<{ s: McpServer; problem: string; unrelated: string; fix: string }> {
    nextDay(c);
    for (const name of ["Jem", "Ada"]) c.schemas.mention({ name, kind: "person", source: name, chunkRef: `card-${name}`, aliases: [], day: c.store.livedDay() });
    const s = new McpServer({ counterpart: c, session: SESSION, scope: "/proj" });
    const save = async (m: Record<string, unknown>): Promise<string> => String(payload(await s.call("remember", m))["id"]);
    const problem = await save({ text: PROBLEM, title: "The boat swamped off the jetty", feelings: ["frightened (strong)"] });
    const unrelated = await save({ text: UNRELATED, title: "Ada's kite tore", feelings: ["sad (strong)"] });
    await filler(s);
    await dreamTool(c, []);
    const quiet = await s.call("dream", { phase: "begin", session: SESSION });
    await s.call("dream", { phase: "journal", session: SESSION, dream: quiet.structuredContent["dream"] as string, title: "t", text: "A quiet night." });
    for (let i = 0; i < 4; i++) nextDay(c);
    const fix = await save({ text: MEND, title: "Every seam caulked" });
    return { s, problem, unrelated, fix };
  }

  test("a problem, days later a fix, a night that is shown both, then recall of the problem shows the fix; the unrelated trouble shows nothing", async () => {
    const c = brain();
    const { s, problem, unrelated, fix } = await week(c);
    expect(standingOf(c.store, problem)).toBeNull();
    // The night: the problem is the fix's cued memory, and the unrelated trouble is not.
    const seen = c.dreams.begin({ session: SESSION, scope: "/proj" });
    if (!seen.ok) throw new Error(seen.reason);
    const cued = seen.bundle.fresh.find((f) => f.id === fix)?.cued ?? [];
    expect(cued).toContain(problem);
    expect(cued).not.toContain(unrelated);
    const out = await dreamTool(c, [{ action: "settle", holds: fix, over: cued[0], how: "resolved", why: "caulked since it swamped" }]);
    expect(out.landed["settled-resolved"]).toBe(1);
    nextDay(c);
    // The turn's own recall, facts mode, and the id.
    const turn = c.recallForTurn({ sessionId: "s-next", text: "is the rowing boat safe off the jetty?" });
    expect(sinceLine(turn.injection)).toContain(`Since then: Every seam caulked [${fix}]`);
    const facts = String((await s.call("recall", { question: "rowing boat swamped jetty", mode: "facts" })).structuredContent["answer"]);
    expect(facts).toContain(`since then: Every seam caulked (${fix})`);
    const byId = JSON.stringify((await s.call("recall", { ids: [problem, fix] })).structuredContent);
    expect(byId).toContain(`since then: Every seam caulked (${fix})`);
    expect(byId).toContain(`resolves ${problem}`);
    // Beside the unrelated trouble: nothing.
    expect(standingOf(c.store, unrelated)).toBeNull();
    expect(sinceLine(c.recallForTurn({ sessionId: "s-kite", text: "Ada's kite tore on the hawthorn" }).injection)).toBe("");
  });

  test("the same by a direct write, with no night", async () => {
    const c = brain();
    nextDay(c);
    const s = new McpServer({ counterpart: c, session: SESSION, scope: "/proj" });
    const problem = String(payload(await s.call("remember", { text: INCIDENT, title: "The lad slipped on the iced cellar steps", feelings: ["frightened (strong)"] }))["id"]);
    await filler(s);
    for (let i = 0; i < 3; i++) nextDay(c);
    const fix = String(payload(await s.call("remember", { text: FIX, title: "Cellar steps salted", updates: problem, how: "resolved" }))["id"]);
    const turn = c.recallForTurn({ sessionId: "s-next", text: "the delivery lad slipped on the iced cellar steps, barking his shin" });
    expect(sinceLine(turn.injection)).toContain(`Since then: Cellar steps salted [${fix}]`);
  });

  test("a write that says `resolved` at an unrelated problem is held, and nothing shows beside it", async () => {
    const c = brain();
    nextDay(c);
    const s = new McpServer({ counterpart: c, session: SESSION, scope: "/proj" });
    const kite = String(payload(await s.call("remember", { text: UNRELATED, title: "Ada's kite tore" }))["id"]);
    nextDay(c);
    await s.call("remember", { text: "The parlour chimney was swept and the stove draws properly again.", title: "Chimney swept", updates: kite, how: "resolved" });
    expect(standingOf(c.store, kite)).toBeNull();
    expect(c.store.contradictionsOf([kite]).get(kite) ?? []).toHaveLength(0);
  });

  test("a fix that was itself changed later is named by what holds now", async () => {
    const c = brain();
    nextDay(c);
    const problem = mem(c, INCIDENT, { title: "The lad slipped" });
    const fix = mem(c, FIX, { title: "Steps salted and railed" });
    const failed = mem(c, "Sat: the rail on the cellar steps came away from the wall and the salt has washed off; the steps are as bad as before.", { title: "The rail came away" });
    await dreamTool(c, [
      { action: "settle", holds: fix, over: problem, how: "resolved", why: "railed since" },
      { action: "settle", holds: failed, over: fix, how: "changed", why: "the rail came away" },
    ]);
    const prefix = standingOf(c.store, problem)?.prefix ?? "";
    expect(prefix).toContain(`Since then: The rail came away [${failed}]`);
    expect(prefix).not.toContain("salted and railed");
  });
});

describe("a deleted or paused memory is never in the line", () => {
  let turns = 0;
  const set = (file: string, folder: string, mode: ScopeMode): void => {
    writeScopes(file, setScope(readScopes(file).registry, folder, mode, { at: "2026-09-01T00:00:00.000Z" }));
  };
  /** Everywhere the line can be read: a turn, facts mode, the id. */
  async function everywhere(c: Counterpart, s: McpServer, problem: string, scopes?: string): Promise<string> {
    turns += 1;
    const turn = c.recallForTurn({ sessionId: `s-turn-${String(turns)}`, text: "the delivery lad slipped on the iced cellar steps" }, { scope: "/proj", ...(scopes === undefined ? {} : { foldersOn: () => foldersOn(scopes) }) });
    expect(turn.injection ?? "").toContain(problem);
    const facts = String((await s.call("recall", { question: "delivery lad slipped cellar steps coal sack", mode: "facts" })).structuredContent["answer"]);
    expect(facts).toContain(problem);
    const byId = JSON.stringify((await s.call("recall", { ids: [problem] })).structuredContent);
    const lines = facts.split("\n").filter((l) => l.includes("since then"));
    return [sinceLine(turn.injection), ...lines, /since then[^"]*/.exec(byId)?.[0] ?? ""].join("|");
  }

  test("deleted through delete_memory: gone from the line at once, held or removed now", async () => {
    for (const now of [false, true]) {
      const c = brain();
      nextDay(c);
      const s = new McpServer({ counterpart: c, session: SESSION, scope: "/proj", host: CLAUDE_AI_HOST });
      await filler(s);
      const problem = String(payload(await s.call("remember", { text: `${INCIDENT} (${String(now)})`, title: "The lad slipped on the iced cellar steps" }))["id"]);
      const fix = String(payload(await s.call("remember", { text: `${FIX} (${String(now)})`, title: "Cellar steps salted", updates: problem, how: "resolved" }))["id"]);
      expect(await everywhere(c, s, problem)).toContain("Cellar steps salted");
      const gone = await s.call("delete_memory", { id: fix, ...(now ? { now: true } : {}) });
      expect(gone.isError ?? false).toBe(false);
      const after = await everywhere(c, s, problem);
      expect(after).not.toContain(fix);
      expect(after).not.toContain("Cellar steps salted");
    }
  });

  test("written in a folder since paused or turned off: not named from another folder, on a turn, in facts, or by id", async () => {
    const aside = mkdtempSync(join(tmpdir(), "counterparts-fix-scopes-"));
    try {
    for (const mode of ["paused", "off"] as const) {
      const c = brain();
      nextDay(c);
      const scopes = join(aside, `scopes-${mode}.json`);
      const here = new McpServer({ counterpart: c, session: SESSION, scope: "/proj", scopesFile: scopes });
      await filler(here);
      const there = new McpServer({ counterpart: c, session: "s-there", scope: "/private", scopesFile: scopes });
      set(scopes, "/proj", "on");
      set(scopes, "/private", "on");
      const problem = String(payload(await here.call("remember", { text: `${INCIDENT} (${mode})`, title: "The lad slipped on the iced cellar steps" }))["id"]);
      const fix = String(payload(await there.call("remember", { text: `${FIX} (${mode})`, title: "Cellar steps salted", updates: problem, how: "resolved" }))["id"]);
      expect(await everywhere(c, here, problem, scopes)).toContain("Cellar steps salted");
      set(scopes, "/private", mode);
      const after = await everywhere(c, here, problem, scopes);
      expect(after).not.toContain(fix);
      expect(after).not.toContain("Cellar steps salted");
    }
    } finally {
      rmSync(aside, { recursive: true, force: true });
    }
  });
});

describe("the readers that call an older memory no longer current leave a fixed problem alone", () => {
  test("a fix is not told as putting the person's words behind it", async () => {
    const c = brain();
    nextDay(c);
    const s = new McpServer({ counterpart: c, session: SESSION, scope: "/proj" });
    const problem = String(payload(await s.call("remember", { text: INCIDENT, title: "The lad slipped", saidBy: "owner" }))["id"]);
    const fix = payload(await s.call("remember", { text: FIX, title: "Cellar steps salted", updates: problem, how: "resolved" }));
    expect((fix["settled"] as Record<string, unknown>)["theirs"]).toBeUndefined();
  });

  test("folded into a week and fixed: the summary's line that leads with the problem says so", async () => {
    const c = brain();
    nextDay(c);
    const problem = mem(c, INCIDENT, { title: "The lad slipped on the iced cellar steps" });
    const other = mem(c, "Mon: the garden gate latch was mended with a new spring.");
    nextDay(c);
    const fix = mem(c, FIX, { title: "Cellar steps salted" });
    await dreamTool(c, [
      { action: "settle", holds: fix, over: problem, how: "resolved", why: "salted since" },
      { action: "gist", fold: true, kind: "fact", title: "The house that week", text: "A frosty week; the gate latch was mended.", sources: [problem, other] },
    ]);
    nextDay(c);
    const turn = c.recallForTurn({ sessionId: "s-turn", text: "the delivery lad slipped on the iced cellar steps with the coal sack" });
    expect(turn.injection ?? "").toContain("Since then: Cellar steps salted");
  });
});
