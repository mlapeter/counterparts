/**
 * W2 (2026-12-20): an answer closes the ask in any folder.
 *
 * AS1 (#977, narrowed in #1015) shows a `status: done` write the open ask it
 * may answer. Its neighbours already read every folder, so `remember` in one
 * folder was already shown another folder's ask (the controls below). What
 * did not reach across: `session_end` carried no line at all (POLISH 12-17,
 * since its own ask lists this session's open items, never another
 * folder's); the line ignored the folder setting; and a long dump spent its
 * neighbour room before a late answer. Now: an ask from another folder is
 * named at `session_end` too, with its folder; a folder set off or paused
 * never has its ask pushed into another folder's result; and the close,
 * made from the answering folder, drops the ask from the asking folder's
 * Still open.
 *
 * Real path: `remember`, `session_end` and `recall` through MCP, two folders,
 * one temp store. Invented text only. Hermetic: each test makes its own store
 * and removes it.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Counterpart } from "../src/core/counterpart.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import { recordSession } from "../src/adapters/sessions.js";
import { setScope, writeScopes } from "../src/adapters/scopes.js";
import { OPEN_ASK_NOTE } from "../src/core/reconsolidation.js";

const ALPHA = "/work/alpha";
const BETA = "/work/beta";

let dir: string;
const opened: Counterpart[] = [];
let clock = Date.UTC(2026, 11, 14, 15);
const now = (): number => clock;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "counterparts-w2-ask-"));
  clock = Date.UTC(2026, 11, 14, 15);
});

afterEach(() => {
  for (const c of opened.splice(0)) {
    try {
      c.close();
    } catch {
      /* already closed */
    }
  }
  rmSync(dir, { recursive: true, force: true });
});

function brain(): Counterpart {
  const c = Counterpart.open({ dir, now, timeZone: "UTC" });
  opened.push(c);
  return c;
}

function as(c: Counterpart, session: string, scope: string, scopesFile?: string): McpServer {
  recordSession(dir, { sessionId: session, scope, phase: "start" });
  return new McpServer({ counterpart: c, session, scope, registryDir: dir, now, ...(scopesFile === undefined ? {} : { scopesFile }) });
}

type Near = { id: string; openAsk?: string; folder?: string };

async function remember(s: McpServer, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const r = await s.call("remember", args);
  expect(r.isError ?? false).toBe(false);
  expect(typeof r.structuredContent["id"]).toBe("string");
  return r.structuredContent;
}

const near = (out: Record<string, unknown> | undefined): Near[] => ((out?.["neighbours"] as Near[] | undefined) ?? []);
const flagged = (out: Record<string, unknown> | undefined): Near[] => near(out).filter((n) => n.openAsk !== undefined);

const ASK = {
  title: "Waiting on the bakery about the lemon cake order",
  text: "Asked Dana whether the bakery can take the lemon cake order for Saturday; waiting on her answer.",
  status: "asked",
  unresolved: true,
};
const ANSWER = {
  title: "Bakery lemon cake order answered",
  content: "Dana said yes: the bakery takes the lemon cake order for Saturday, pickup at ten.",
  status: "done",
};

/** Alpha asks; the clock moves a day on. */
async function asked(c: Counterpart): Promise<string> {
  const a = as(c, "s-alpha", ALPHA);
  const id = (await remember(a, ASK))["id"] as string;
  clock += 24 * 3_600_000;
  return id;
}

async function sessionEnd(s: McpServer, session: string, memories: Record<string, unknown>[]): Promise<Record<string, unknown>[]> {
  const r = await s.call("session_end", { session, memories });
  expect(r.isError ?? false).toBe(false);
  return r.structuredContent["outcomes"] as Record<string, unknown>[];
}

describe("W2: an answer in another folder is shown the open ask", () => {
  test("control (green on master but for the folder): remember in beta names alpha's ask first, with its folder", async () => {
    const c = brain();
    const ask = await asked(c);
    const b = as(c, "s-beta", BETA);
    const out = await remember(b, { title: ANSWER.title, text: ANSWER.content, status: "done" });
    const first = near(out)[0];
    expect(first?.id).toBe(ask);
    expect(first?.openAsk).toBe(OPEN_ASK_NOTE);
    // New: the folder it was asked in.
    expect(first?.folder).toBe(ALPHA);
  });

  test("session_end in beta: a done entry is shown alpha's ask, with its id, folder and the close", async () => {
    const c = brain();
    const ask = await asked(c);
    const b = as(c, "s-beta", BETA);
    const outcomes = await sessionEnd(b, "s-beta", [ANSWER]);
    const shown = flagged(outcomes[0]);
    expect(shown.map((n) => n.id)).toEqual([ask]);
    expect(shown[0]?.openAsk).toBe(OPEN_ASK_NOTE);
    expect(shown[0]?.folder).toBe(ALPHA);
  });

  test("control: session_end in alpha itself carries no line (its own ask lists its own, POLISH 12-17)", async () => {
    const c = brain();
    await asked(c);
    const a2 = as(c, "s-alpha-2", ALPHA);
    const outcomes = await sessionEnd(a2, "s-alpha-2", [ANSWER]);
    expect(flagged(outcomes[0])).toEqual([]);
    expect(JSON.stringify(outcomes)).not.toContain(OPEN_ASK_NOTE);
  });

  test("session_end: once the call's neighbour room is spent, one late answer still gets its ask, and only one", async () => {
    const c = brain();
    const ask = await asked(c);
    const a2 = as(c, "s-alpha-2", ALPHA);
    const ask2 = (await remember(a2, { title: "Waiting on the plumber about the kitchen tap", text: "Asked the plumber whether he can fix the dripping kitchen tap on Thursday; waiting on his answer.", status: "asked", unresolved: true }))["id"] as string;
    // Near memories already in beta, so the dump's first entries each list a full set of neighbours.
    const pre = as(c, "s-beta-pre", BETA);
    const shed = (n: number): string => `Garden shed plan note ${String(n)}: the cedar shed roof, the cedar shed door and the cedar shed floor boards for the garden shed.`;
    for (let i = 1; i <= 4; i++) await remember(pre, { title: `Garden shed plan, note ${String(i)}`, text: shed(i) });
    const b = as(c, "s-beta", BETA);
    const filler = [5, 6, 7, 8].map((n) => ({ title: `Garden shed plan, note ${String(n)}`, content: shed(n) }));
    const late2 = { title: "Plumber fixed the kitchen tap", content: "The plumber said yes and fixed the dripping kitchen tap on Thursday.", status: "done" };
    const outcomes = await sessionEnd(b, "s-beta", [...filler, ANSWER, late2]);
    expect(outcomes.length).toBe(6);
    // The room (12 a call) is truly spent by the first four.
    expect(outcomes.slice(0, 4).reduce((n, o) => n + near(o).length, 0)).toBe(12);
    expect(flagged(outcomes[4]).map((n) => n.id)).toEqual([ask]);
    expect(near(outcomes[5])).toEqual([]);
    // The control: with room, the second answer is shown its own ask, so the cap is what held it back.
    const b2 = as(c, "s-beta-2", BETA);
    const alone = await sessionEnd(b2, "s-beta-2", [{ ...late2, title: "Plumber fixed the kitchen tap, again", content: `${late2.content} Checked again.` }]);
    expect(flagged(alone[0]).map((n) => n.id)).toEqual([ask2]);
  });

  test("a folder set off or paused never has its ask pushed into another folder's result; on, it does", async () => {
    const c = brain();
    const ask = await asked(c);
    const file = join(dir, "scopes.json");
    for (const mode of ["off", "paused"] as const) {
      writeScopes(file, setScope(null, ALPHA, mode, { at: "2026-09-01" }));
      const b = as(c, `s-beta-${mode}`, BETA, file);
      const out = await remember(b, { title: `${ANSWER.title} (${mode})`, text: `${ANSWER.content} Noted in the ${mode} run.`, status: "done" });
      expect(flagged(out)).toEqual([]);
      const ended = await sessionEnd(b, `s-beta-${mode}`, [{ ...ANSWER, title: `${ANSWER.title}, ended (${mode})`, content: `${ANSWER.content} Ended in the ${mode} run.` }]);
      expect(flagged(ended[0])).toEqual([]);
    }
    writeScopes(file, setScope(null, ALPHA, "on", { at: "2026-09-01" }));
    const b = as(c, "s-beta-on", BETA, file);
    const out = await remember(b, { title: `${ANSWER.title} (on)`, text: `${ANSWER.content} Noted in the on run.`, status: "done" });
    expect(flagged(out).map((n) => n.id)).toEqual([ask]);
  });

  test("closed from beta as the line says, the ask leaves alpha's Still open", async () => {
    const c = brain();
    const ask = await asked(c);
    const a = as(c, "s-alpha-look", ALPHA);
    const before = (await a.call("recall", { handle: "still open" })).structuredContent;
    expect(((before["items"] as { id: string }[] | undefined) ?? []).map((i) => i.id)).toContain(ask);
    const b = as(c, "s-beta", BETA);
    const outcomes = await sessionEnd(b, "s-beta", [ANSWER]);
    const answer = outcomes[0]?.["id"] as string;
    expect(flagged(outcomes[0]).map((n) => n.id)).toEqual([ask]);
    const settled = (await b.call("remember", { settle: { holds: answer, over: ask, how: "changed", why: "answered" } })).structuredContent;
    expect((settled["settle"] as Record<string, unknown>)["ok"]).toBe(true);
    const a2 = as(c, "s-alpha-after", ALPHA);
    const after = (await a2.call("recall", { handle: "still open" })).structuredContent;
    expect(((after["items"] as { id: string }[] | undefined) ?? []).map((i) => i.id)).not.toContain(ask);
  });
});
