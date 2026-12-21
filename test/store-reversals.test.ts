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

import { stopAsk } from "../src/adapters/claude-code/hooks.js";
import { codexStopAsk } from "../src/adapters/codex/words.js";
import { CLAUDE_AI_HOST } from "../src/adapters/hosts.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import { desktopWriteUpAsk } from "../src/adapters/mcp/server-words.js";
import { REMEMBER_CHANGED, SESSION_END_CHANGED, toolDefinitions } from "../src/adapters/mcp/tools.js";
import { Counterpart } from "../src/core/counterpart.js";
import { standingOf } from "../src/core/recall/index.js";
import { NOT_INHERITED } from "../src/core/recall/standing.js";
import { DREAM_MERGE_SOURCE, NEIGHBOURS_HINT, RETELL_SOURCE } from "../src/core/reconsolidation.js";
import type { PutInput } from "../src/core/store/index.js";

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
      const said = host === CLAUDE_AI_HOST ? REMEMBER_CHANGED : "news and what changed since";
      expect(remember).toContain(said);
      expect(remember.indexOf(said) + said.length).toBeLessThanOrEqual(2_048);
      const end = String(defs.get("session_end")?.["description"]);
      expect(end).toContain(SESSION_END_CHANGED);
      expect(end.indexOf(SESSION_END_CHANGED) + SESSION_END_CHANGED.length).toBeLessThanOrEqual(2_048);
      // The field says what it is for, not only how to close a done one.
      const props = (defs.get("remember")?.["inputSchema"] as { properties: Record<string, { description?: string }> }).properties;
      expect(props["updates"]?.description).toContain("a plan changed or called off");
    }
  });

  test("the Stop ask, Codex's ask, the chat write-up ask and the neighbours hint name a plan dropped and a problem fixed", () => {
    const clause = "`updates` anything dated or open now done; what changed since (a plan dropped, a problem fixed) its own entry, `updates` its id if in view";
    expect(stopAsk("s1", 2)).toContain(clause);
    expect(codexStopAsk("s1", 2, undefined)).toContain(clause);
    expect(desktopWriteUpAsk("s1")).toContain(clause);
    expect(NEIGHBOURS_HINT).toContain("a plan called off, a problem fixed");
  });

  test("the served tools/list carries the words (the MCP door itself)", async () => {
    const c = brain();
    const s = new McpServer({ counterpart: c, session: SESSION, scope: "/proj" });
    const res = (await s.handle({ jsonrpc: "2.0", id: 1, method: "tools/list" } as never)) as { result?: { tools?: { name: string; description: string }[] } };
    const remember = res.result?.tools?.find((t) => t.name === "remember");
    expect(remember?.description).toContain("news and what changed since");
  });
});

describe("through remember: a fix written as its own memory, with updates, stands over the incident", () => {
  test("recall by id of the incident reads earlier, now the fix; the fix carries the pointer back", async () => {
    const c = brain();
    nextDay(c);
    nextDay(c);
    const s = new McpServer({ counterpart: c, session: SESSION, scope: "/proj" });
    const incident = payload(await s.call("remember", { text: INCIDENT, title: "Tue: the lad slipped on the iced cellar steps; stove; kittens" }));
    expect(incident["stored"]).toBe(true);
    const incidentId = String(incident["id"]);
    nextDay(c);
    nextDay(c);
    const fix = payload(await s.call("remember", { text: FIX, title: "The cellar steps are salted and railed now", updates: incidentId }));
    expect(fix["stored"]).toBe(true);
    const fixId = String(fix["id"]);
    const byId = await s.call("recall", { ids: [incidentId] });
    const memories = (byId.structuredContent["memories"] as { id: string; standing?: string }[]) ?? [];
    expect(memories.find((m) => m.id === incidentId)?.standing).toBe(`earlier — now ${fixId}`);
    expect(standingOf(c.store, fixId)?.suffix).toContain(`earlier: [${incidentId}]`);
  });
});

describe("night: a resolution settled over its incident, then folded, still names the incident", () => {
  test("the launch asks for it", () => {
    const c = brain();
    const prompt = c.dreams.launchPrompt({ session: SESSION });
    expect(prompt).toContain("- Since then: when a newer memory mends, answers or calls off what an earlier one left standing");
    expect(prompt).toContain("settle {holds: the newer, over: the earlier, how: changed, why}");
  });

  test("through the dream tool: settle the fix over the incident, fold the fix into the week; the fold's line says earlier: [incident], by id and on a turn", () => {
    const c = brain();
    nextDay(c);
    nextDay(c);
    const incident = mem(c, INCIDENT, { title: "The delivery lad slipped on the iced cellar steps" });
    nextDay(c);
    nextDay(c);
    const fix = mem(c, FIX, { title: "Thu: steps salted and railed; the stove swept; the parish tea" });
    const other = mem(c, "Thu: the chimney sweep came for the parlour stove and it draws properly again.");
    const begun = c.dreams.begin({ session: SESSION, scope: "/proj" });
    if (!begun.ok) throw new Error(`begin refused: ${begun.reason}`);
    const dream = begun.bundle.dream;
    const out = c.dreams.propose({
      dream,
      session: SESSION,
      changes: [
        { action: "settle", holds: fix, over: incident, how: "changed", why: "the steps were salted and railed since the slip" },
        { action: "gist", fold: true, kind: "fact", title: "The house this week: what holds now", text: "The cellar steps are salted and railed; the parlour stove draws again.", sources: [fix, other] },
      ] as never,
    });
    if (!out.ok) throw new Error(`propose refused: ${out.reason}`);
    expect(out.results[0]).toMatchObject({ ok: true });
    expect(out.results[1]).toMatchObject({ ok: true, reason: "folded" });
    const fold = out.results[1]?.id as string;
    // The incident points at the chain's end; the fold now points back.
    expect(standingOf(c.store, incident)?.prefix).toBe(`Earlier (now [${fold}]): `);
    const st = standingOf(c.store, fold);
    expect(st?.suffix).toContain(`earlier: [${incident}]`);
    expect(st?.suffix).toContain("folds in [");
    // A turn about the incident: the fold's line carries the pointer wherever it shows.
    const turn = c.recallForTurn({ sessionId: "s-turn", text: "the delivery lad slipped on the iced cellar steps with the coal sack" });
    const shown = [...turn.decision.surfaced, ...turn.decision.footnotes];
    expect(shown).toContain(fold);
    expect(turn.injection).toContain(`earlier: [${incident}]`);
  });

  test("a part's own fold pointers, and a pointer to the fold itself, are not repeated as earlier", () => {
    const c = brain();
    nextDay(c);
    const a = mem(c, "Mon: the garden gate latch was mended with a new spring.");
    const b = mem(c, "Mon: the hedge was trimmed along the lane side.");
    const begun = c.dreams.begin({ session: SESSION, scope: "/proj" });
    if (!begun.ok) throw new Error(`begin refused: ${begun.reason}`);
    const out = c.dreams.propose({
      dream: begun.bundle.dream,
      session: SESSION,
      changes: [{ action: "gist", fold: true, kind: "fact", title: "The garden on Monday", text: "The gate latch is mended and the hedge trimmed.", sources: [a, b] }] as never,
    });
    if (!out.ok) throw new Error(`propose refused: ${out.reason}`);
    const fold = out.results[0]?.id as string;
    const st = standingOf(c.store, fold);
    expect(st?.suffix).not.toContain("earlier:");
  });
  test("in the launch's order too: fold the fix first, then settle it over the incident in the same night", () => {
    const c = brain();
    nextDay(c);
    nextDay(c);
    const incident = mem(c, INCIDENT, { title: "The delivery lad slipped on the iced cellar steps" });
    nextDay(c);
    nextDay(c);
    const fix = mem(c, FIX);
    const other = mem(c, "Thu: the chimney sweep came for the parlour stove and it draws properly again.");
    const begun = c.dreams.begin({ session: SESSION, scope: "/proj" });
    if (!begun.ok) throw new Error(`begin refused: ${begun.reason}`);
    const out = c.dreams.propose({
      dream: begun.bundle.dream,
      session: SESSION,
      changes: [
        { action: "gist", fold: true, kind: "fact", title: "The house this week", text: "The cellar steps are salted and railed; the stove draws.", sources: [fix, other] },
        { action: "settle", holds: fix, over: incident, how: "changed", why: "salted and railed since the slip" },
      ] as never,
    });
    if (!out.ok) throw new Error(`propose refused: ${out.reason}`);
    expect(out.results[1]).toMatchObject({ ok: true, reason: "settled-changed" });
    const fold = out.results[0]?.id as string;
    expect(standingOf(c.store, incident)?.prefix).toBe(`Earlier (now [${fold}]): `);
    expect(standingOf(c.store, fold)?.suffix).toContain(`earlier: [${incident}]`);
  });

  test("a near-copy under a part is not inherited: the names recall spells are reconsolidation's", () => {
    expect([...NOT_INHERITED].sort()).toEqual([DREAM_MERGE_SOURCE, RETELL_SOURCE].sort());
  });
});
