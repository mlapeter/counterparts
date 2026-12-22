/**
 * WHAT CHANGED IS ITS OWN MEMORY, AND A FIX STANDS OVER ITS INCIDENT
 * (2026-12-21, the story bench's two "was true, then changed" losses).
 *
 *   - write: every write door says a change to something already held (a plan
 *     called off, news taken back, a problem since fixed) is its own memory,
 *     with `updates`; the Stop ask (Claude Code, Codex), the chat write-up ask,
 *     `session_end` and the neighbours hint say it too;
 *   - through `remember` with `updates`, a fix written as its own memory makes
 *     the incident read "earlier — now <fix>" when it is opened by id;
 *   - night: the dream's launch asks it to settle a resolution over what it
 *     resolves; a fix settled over its incident and then folded leaves the
 *     fold's line naming the incident as earlier, in ambient recall too, so
 *     the incident no longer drops out of a turn without a trace.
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
import { stopAsk } from "../src/adapters/claude-code/hooks.js";
import { codexStopAsk } from "../src/adapters/codex/words.js";
import { CLAUDE_AI_HOST } from "../src/adapters/hosts.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import { desktopWriteUpAsk } from "../src/adapters/mcp/server-words.js";
import { REMEMBER_CHANGED, SESSION_END_CHANGED, toolDefinitions } from "../src/adapters/mcp/tools.js";
import { Counterpart } from "../src/core/counterpart.js";
import { headOf, standingOf } from "../src/core/recall/index.js";
import { NOT_INHERITED } from "../src/core/recall/standing.js";
import { CAME_UP_TUNABLES } from "../src/core/came-up.js";
import { DREAM_TUNABLES } from "../src/core/dream/index.js";
import { DREAM_MERGE_SOURCE, NEIGHBOURS_HINT, RESOLUTION_SOURCE, RETELL_SOURCE } from "../src/core/reconsolidation.js";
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

describe("write: a change to something held is asked for at every write door", () => {
  test("remember and session_end say it on every host, inside the 2,048 characters an older client is served", () => {
    for (const host of [false, true, CLAUDE_AI_HOST] as const) {
      const defs = new Map(toolDefinitions(host).map((t) => [String(t["name"]), t]));
      const remember = String(defs.get("remember")?.["description"]);
      // Every host but claude.ai says it in the summary, short (the small writer tier's room);
      // claude.ai's own `remember` words carry the sentence.
      const said = host === CLAUDE_AI_HOST ? REMEMBER_CHANGED : "what changed since (its own memory, not a day's digest)";
      expect(remember).toContain(said);
      expect(remember.indexOf(said) + said.length).toBeLessThanOrEqual(2_048);
      // session_end: every host but claude.ai, whose tool list keeps master's words (the claude.ai trim, 12-22).
      const end = String(defs.get("session_end")?.["description"]);
      if (host === CLAUDE_AI_HOST) expect(end).not.toContain(SESSION_END_CHANGED);
      else {
        expect(end).toContain(SESSION_END_CHANGED);
        expect(end.indexOf(SESSION_END_CHANGED) + SESSION_END_CHANGED.length).toBeLessThanOrEqual(2_048);
      }
      // The `how` field names a fix; what `updates` is for is said in its own words (below).
      const props = (defs.get("remember")?.["inputSchema"] as { properties: Record<string, { description?: string; enum?: string[] }> }).properties;
      expect(props["how"]?.enum).toContain("resolved");
      expect(props["how"]?.description).toContain("resolved (a fix: the old stays)");
    }
  });

  test("`updates` says before the write what to settle over, and that a fix is `resolved`, on every host and both write doors", () => {
    for (const host of [false, true, CLAUDE_AI_HOST] as const) {
      const defs = new Map(toolDefinitions(host).map((t) => [String(t["name"]), JSON.stringify(t["inputSchema"])]));
      for (const door of ["remember", "session_end"]) expect(defs.get(door)).toContain("Id of a one-topic memory this revises; a problem fixed, how: resolved.");
      // Feelings carry on a `changed` alone: a resolution and an open leave them where they are.
      expect(defs.get("remember")).toContain("With changed, its feelings carry if none sent");
    }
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

  test("the Stop ask, Codex's ask, the chat write-up ask and the neighbours hint name a plan dropped and a problem fixed", () => {
    const clause = "`updates` anything dated or open now done; what changed since is its own one-topic entry and title, linked if its id is in view (a plan dropped; a fix, how resolved)";
    expect(stopAsk("s1", 2)).toContain(clause);
    expect(codexStopAsk("s1", 2, undefined)).toContain(clause);
    expect(desktopWriteUpAsk("s1")).toContain(clause);
    expect(NEIGHBOURS_HINT).toContain("a plan called off, a problem fixed");
    expect(NEIGHBOURS_HINT).toContain("If it fixes or answers one, how: resolved");
  });

  test("the served tools/list carries the words (the MCP door itself)", async () => {
    const c = brain();
    const s = new McpServer({ counterpart: c, session: SESSION, scope: "/proj" });
    const res = (await s.handle({ jsonrpc: "2.0", id: 1, method: "tools/list" } as never)) as { result?: { tools?: { name: string; description: string }[] } };
    const remember = res.result?.tools?.find((t) => t.name === "remember");
    expect(remember?.description).toContain("what changed since (its own memory, not a day's digest)");
  });
});

// A plan in a memory about that one thing, and its calling-off (invented).
const PLAN = "Planned: the whole household goes to the county fair on Saturday, leaving at seven in the cart.";
const CALLED_OFF = "The county fair trip is off: the cart axle cracked, so nobody is going this Saturday after all.";

describe("through remember: a plan called off is `changed`; a fix is `resolved`", () => {
  test("a plan called off, with updates: the plan reads earlier, now the change; an untitled change does not take the plan's title", async () => {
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
    // The change's words are not the plan's said again: it is not titled as the plan.
    expect(c.store.row(offId)?.title ?? "").not.toBe("Saturday: the county fair, all of us");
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

  test("a deleted fix is not named", async () => {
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

describe("write: a long write's answer asks for a change in it to be its own memory", () => {
  test("switched on: a day's digest gets the hint, with the earlier open plan its people cue; a short write and one sent with updates do not; off (the default), none", async () => {
    const was = CAME_UP_TUNABLES.ON;
    CAME_UP_TUNABLES.ON = true;
    try {
    const c = brain();
    nextDay(c);
    for (const name of ["Wren", "Mae"]) {
      const card = c.schemas.mention({ name, kind: "person", source: name, chunkRef: `card-${name}`, aliases: [], day: c.store.livedDay() });
      if (!card.ok) throw new Error("no card");
    }
    const earlier = new McpServer({ counterpart: c, session: "s-before", scope: "/proj" });
    const plan = String(payload(await earlier.call("remember", { text: "Wren and Mae may move their pottery stall to the harbour market in spring.", title: "Wren and Mae's stall may move", status: "proposed" }))["id"]);
    nextDay(c);
    const s = new McpServer({ counterpart: c, session: SESSION, scope: "/proj" });
    const digest =
      "Fri: baking-day; the loaves came out hollow-sounding and right. Wren and Mae came by with a jug of milk and said they have given up the harbour idea for now, which was a relief to their mother. The post was a day late again. In the evening the wind got up and rattled the casement, and the kitten cried in the yard until someone let it in. Mamma's cold is better, and she sat up for supper and asked for the newspaper to be read aloud.";
    const long = payload(await s.call("remember", { text: digest, title: "Fri: baking-day and the post" }));
    expect(String(long["changesHint"])).toContain("write that change as its own memory too");
    expect(JSON.stringify(long["cued"] ?? [])).toContain(plan);
    const short = payload(await s.call("remember", { text: "The kiln fires at cone six for the stoneware glaze.", title: "Kiln" }));
    expect(short["changesHint"]).toBeUndefined();
    const linked = payload(await s.call("remember", { text: digest.replace("Fri:", "Sat:"), title: "Sat: the same again", updates: plan, how: "changed" }));
    expect(linked["changesHint"]).toBeUndefined();
    CAME_UP_TUNABLES.ON = false;
    const off = payload(await s.call("remember", { text: digest.replace("Fri:", "Sun:"), title: "Sun: once more" }));
    expect(off["changesHint"]).toBeUndefined();
    } finally {
      CAME_UP_TUNABLES.ON = was;
    }
  });
});

describe("night: a fix is resolved, a plan called off is changed; a fold names its parts' earlier versions", () => {
  test("the launch asks for it, and only over a memory about that one thing", () => {
    const c = brain();
    const prompt = c.dreams.launchPrompt({ session: SESSION });
    expect(prompt).toContain("settle it over the problem itself (the fall, the leak, the failure), how: resolved, not only over a request or plan for the fix: a fix may resolve both the incident and the request, so settle each");
    expect(prompt).toContain("A plan dropped or news taken back: settle it over the plan, how: changed. Only over a memory about that one thing, not a day of several.");
    expect(prompt).toContain("If it eased because something since fixed or answered it, also settle that memory over it, how: resolved.");
    expect(prompt).toContain("how: changed|corrected|open|resolved");
    // A week's fold dropped a pending piece of news in four of four bench runs (12-21), and its part faded behind it.
    expect(prompt).toContain("What holds now keeps what is still pending by its part's status (planned, proposed or asked, or an open item)");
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
    const incident = String(payload(await s.call("remember", { text: "Sunday: the old cob went down on the ice by the pump and Jem caught the bridle just in time.", title: "The cob went down on the ice", feelings: ["frightened (strong)"] }))["id"]);
    const routine = String(payload(await s.call("remember", { text: "Jem swept the yard and stacked the kindling by the back door.", title: "Jem swept the yard", salience: 0.2 }))["id"]);
    // Some unrelated memories, so the shared person is a rare cue.
    for (let i = 0; i < 6; i++) await s.call("remember", { text: `Filler ${String(i)}: the parish bell was rung at noon for the market, as every Tuesday.`, title: `Market bell ${String(i)}` });
    const first = await s.call("dream", { phase: "begin", session: SESSION });
    const d1 = first.structuredContent["dream"] as string;
    await s.call("dream", { phase: "propose", session: SESSION, dream: d1, changes: [] });
    await s.call("dream", { phase: "journal", session: SESSION, dream: d1, title: "t", text: "A quiet night." });
    nextDay(c);
    nextDay(c);
    const fix = String(payload(await s.call("remember", { text: "Thursday: Jem brought back frost nails from the farrier and they were all fitted by noon.", title: "Frost nails fitted" }))["id"]);
    expect(c.store.subjectsOf(fix)).toContain(jem.id);
    const begin = await s.call("dream", { phase: "begin", session: SESSION });
    expect(begin.isError ?? false).toBe(false);
    const bundle = String(begin.structuredContent["bundle"] ?? JSON.stringify(begin.structuredContent));
    const freshLine = bundle.split("\n").find((l) => l.includes(" · cued: ")) ?? "";
    expect(freshLine).not.toBe("");
    expect(bundle).toContain("The cob went down on the ice");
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
    const incident = mem(c, "Sun: the old horse went down on the ice by the pump, with Papa at the bridle; neither was hurt.", { title: "The old horse went down on the ice" });
    nextDay(c);
    const request = mem(c, "Mon: asked Papa whether the smith may put frost studs in the old horse's shoes; he said Thursday.", { title: "Frost studs asked for, Thursday" });
    nextDay(c);
    nextDay(c);
    const fix = mem(c, "Thu: the smith put six frost studs in the old horse's shoes; Papa said they would do very well.", { title: "Frost studs in, Thursday" });
    const out = await dreamTool(c, [
      { action: "settle", holds: fix, over: incident, how: "resolved", why: "studded since the fall" },
      { action: "settle", holds: fix, over: request, how: "resolved", why: "the studs asked for went in" },
    ]);
    expect(out.landed["settled-resolved"]).toBe(2);
    for (const id of [incident, request]) {
      expect(c.store.row(id)?.fade).toBe(1);
      expect(standingOf(c.store, id)?.prefix).toBe(`Since then: Frost studs in, Thursday [${fix}]: `);
    }
  });

  test("a plan called off settled changed, then folded: the fold's line says earlier: [plan], by id and on a turn", async () => {
    const c = brain();
    nextDay(c);
    nextDay(c);
    const plan = mem(c, PLAN, { title: "Saturday: the county fair, all of us" });
    nextDay(c);
    nextDay(c);
    const off = mem(c, CALLED_OFF, { title: "The county fair trip is off" });
    const other = mem(c, "Thu: the wheelwright will look at the cracked cart axle on Monday.");
    const out = await dreamTool(c, [
        { action: "settle", holds: off, over: plan, how: "changed", why: "the trip was called off" },
        { action: "gist", fold: true, kind: "fact", title: "The household this week: what holds now", text: "No fair this Saturday; the cart axle waits for the wheelwright.", sources: [off, other] },
      ]);
    expect(out.landed["folded"]).toBe(1);
    expect(out.landed["settled-changed"]).toBe(1);
    const fold = out.fold as string;
    expect(standingOf(c.store, plan)?.prefix).toBe(`Earlier (now [${fold}]): `);
    const st = standingOf(c.store, fold);
    expect(st?.suffix).toContain(`earlier: [${plan}]`);
    expect(st?.suffix).toContain("folds in [");
    const turn = c.recallForTurn({ sessionId: "s-turn", text: "the whole household going to the county fair on Saturday in the cart" });
    expect([...turn.decision.surfaced, ...turn.decision.footnotes]).toContain(fold);
    expect(turn.injection).toContain(`earlier: [${plan}]`);
    // A deleted earlier memory is not named by the fold.
    c.store.archive(plan, "owner-removed");
    expect(standingOf(c.store, fold)?.suffix ?? "").not.toContain(plan);
  });

  test("a part's own fold pointers, and a pointer to the fold itself, are not repeated as earlier", async () => {
    const c = brain();
    nextDay(c);
    const a = mem(c, "Mon: the garden gate latch was mended with a new spring.");
    const b = mem(c, "Mon: the hedge was trimmed along the lane side.");
    const out = await dreamTool(c, [{ action: "gist", fold: true, kind: "fact", title: "The garden on Monday", text: "The gate latch is mended and the hedge trimmed.", sources: [a, b] }]);
    const fold = out.fold as string;
    const st = standingOf(c.store, fold);
    expect(st?.suffix).not.toContain("earlier:");
  });
  test("in the launch's order too: fold the fix first, then settle it over the incident in the same night", async () => {
    const c = brain();
    nextDay(c);
    nextDay(c);
    const incident = mem(c, PLAN, { title: "Saturday: the county fair" });
    nextDay(c);
    nextDay(c);
    const fix = mem(c, CALLED_OFF);
    const other = mem(c, "Thu: the wheelwright will look at the cracked cart axle on Monday.");
    const out = await dreamTool(c, [
        { action: "gist", fold: true, kind: "fact", title: "The household this week", text: "No fair this Saturday; the axle waits.", sources: [fix, other] },
        { action: "settle", holds: fix, over: incident, how: "changed", why: "the trip was called off" },
      ]);
    expect(out.landed["settled-changed"]).toBe(1);
    const fold = out.fold as string;
    expect(standingOf(c.store, incident)?.prefix).toBe(`Earlier (now [${fold}]): `);
    expect(standingOf(c.store, fold)?.suffix).toContain(`earlier: [${incident}]`);
  });

  test("a near-copy under a part is not inherited: the names recall spells are reconsolidation's", () => {
    expect([...NOT_INHERITED].sort()).toEqual([DREAM_MERGE_SOURCE, RETELL_SOURCE].sort());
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

describe("the note that asks for a title can be followed as written", () => {
  for (const door of ["remember", "session_end"] as const) {
    test(`${door}: sent again at the new memory's id, in slightly different words, with a title`, async () => {
      const c = brain();
      const s = new McpServer({ counterpart: c, session: SESSION, scope: "/proj" });
      const write = async (m: Record<string, unknown>): Promise<Record<string, unknown>> => {
        if (door === "remember") return payload(await s.call("remember", m));
        const { text, ...rest } = m;
        return (payload(await s.call("session_end", { session: SESSION, memories: [{ content: text, ...rest }] }))["outcomes"] as Record<string, unknown>[])[0]!;
      };
      const cases = [
        // [the older memory, the write that is asked for a title, the same point again, its title]
        [{ title: "Dentist, Wednesday", text: "Dentist appointment on Wednesday at nine; bring the insurance card.", eventDate: date(9), remind: "plain" }, { text: "They rang: it is at eleven now, not nine.", eventDate: date(9) }, "They rang to say it is now at eleven rather than nine.", "Dentist, now at eleven"],
        [{ title: "File the taxes", text: "File the taxes by Friday.", eventDate: date(9), remind: "plain", status: "planned" }, { text: "The taxes were filed this morning.", status: "done" }, "Filed the taxes this morning.", "Taxes filed"],
        [{ title: "The icy cellar steps", text: "The cellar steps iced over and the delivery lad slipped on them." }, { text: "The cellar steps were salted and railed, and the lad has not slipped since.", how: "resolved" }, "The cellar steps are salted and have a rail now; the lad has not slipped since.", "Cellar steps salted"],
      ] as const;
      for (const [older, newer, again, title] of cases) {
        const old = String(payload(await s.call("remember", older))["id"]);
        const first = await write({ ...newer, updates: old });
        expect(first["titleAsked"]).toBe(TITLE_ASKED_NOTE);
        const id = String(first["id"]);
        const before = { old: c.store.row(old), first: c.store.row(id) };
        // A title with the same text is refused, which is why the note says different words.
        if (door === "remember") expect((await write({ text: newer.text, title, updates: id }))["reason"]).toBe("duplicate-content");
        const second = await write({ text: again, title, updates: id });
        expect(second["stored"]).toBe(true);
        expect((second["settled"] as { ok?: unknown; over?: unknown })).toMatchObject({ ok: true, over: id });
        expect(second["titleAsked"]).toBeUndefined();
        const now = c.store.row(String(second["id"]));
        expect(now?.title).toBe(title);
        // What the first write said still holds on it: the day kept, the done still done; the old one is not touched again.
        expect(now?.event_date ?? null).toBe(before.first?.event_date ?? null);
        expect(now?.status ?? null).toBe(before.first?.status ?? null);
        expect(c.store.row(old)?.fade).toBe(before.old?.fade);
        // From a changed one, recall leads to the titled one. (A resolved one names the fix it was settled with.)
        if (!("how" in newer)) expect(standingOf(c.store, old)?.prefix ?? "").toContain(String(second["id"]));
      }
    });
  }
});
