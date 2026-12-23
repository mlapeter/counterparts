/**
 * LOOSE LINES (2026-12-23, `src/adapters/mcp/facts-loose.ts`): off by default, a
 * small store's facts answer ends with the nearest memories it doesn't show, said
 * plainly not to be matches.
 *
 * Through the real `remember` and `recall` doors, with the real embedder (no
 * network: the model is a package file). Every store is a temp one, removed
 * after; every person and word is invented.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { openEmbedder } from "../src/adapters/claude-code/embed-client.js";
import { withEmbedderDefault } from "../src/adapters/config.js";
import { LOOSE_LABEL, LOOSE_LINES, LOOSE_STORE_MAX, LOOSE_WHOLE_CHARS, withLoose } from "../src/adapters/mcp/facts-loose.js";
import { RECALL_RESULT_CHARS } from "../src/adapters/mcp/deliberate.js";
import { openServer } from "../src/adapters/mcp/index.js";
import type { McpServer } from "../src/adapters/mcp/index.js";
import { setScope, writeScopes } from "../src/adapters/scopes.js";
import type { ScopeRegistry } from "../src/adapters/scopes.js";

const embedder = openEmbedder(withEmbedderDefault({}))!;
const NOW = Date.parse("2026-12-01T17:00:00Z");
const AT = "2026-12-01T17:00:00Z";

let root: string;
let clock: number;
const open: McpServer[] = [];

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "counterparts-loose-"));
  clock = NOW;
});
afterEach(() => {
  for (const s of open.splice(0)) {
    try {
      s.counterpart.close();
    } catch {
      /* already closed */
    }
  }
  rmSync(root, { recursive: true, force: true });
});

/** A server over the one temp store: on by default here, `loose: false` for today's. */
function serve(opts: { loose?: boolean; scope?: string; session?: string } = {}): McpServer {
  const s = openServer({
    dir: join(root, "store"),
    env: {},
    embedder,
    timeZone: "UTC",
    session: opts.session ?? "aaaaaaaa-1111-2222-3333-444444444444",
    scope: opts.scope ?? join(root, "here"),
    scopesFile: join(root, "scopes.json"),
    now: () => clock,
    storeNow: () => clock,
    ...(opts.loose === false ? {} : { looseLines: true }),
  });
  open.push(s);
  return s;
}

async function save(s: McpServer, text: string, more: Record<string, unknown> = {}): Promise<string> {
  clock += 60_000;
  const r = await s.call("remember", { text, kind: "fact", about: "owner", ...more });
  const id = (r.structuredContent as { id?: string }).id;
  if (r.isError === true || id === undefined) throw new Error(JSON.stringify(r.structuredContent));
  return id;
}

/** Delete it as a chat does: opened by id, then removed. */
async function forget(s: McpServer, id: string): Promise<void> {
  await s.call("recall", { ids: [id] });
  const r = (await s.call("remember", { remove: id })).structuredContent as { remove?: { ok?: boolean } };
  expect(r.remove?.ok).toBe(true);
}

interface Answer {
  readonly answer: string;
  readonly ids: readonly string[];
  readonly matched: number;
}
async function ask(s: McpServer, question: string, page?: number): Promise<Answer> {
  const r = await s.call("recall", { question, mode: "facts", ...(page === undefined ? {} : { page }) });
  expect(r.isError).not.toBe(true);
  return r.structuredContent as unknown as Answer;
}
const looseOf = (a: Answer): string => a.answer.split(LOOSE_LABEL)[1] ?? "";

const BAKERY = "They run a small bakery on Harrow Street and are up at four most mornings.";
const LIFE = [
  "Their sister Odile is moving to Ghent in the spring.",
  "The left knee clicks on the stairs since the fall in October.",
  "They swim at the lido on Sundays, forty lengths.",
  "Pilchard, a grey lurcher, sleeps on the landing.",
  "The boiler was replaced in November and still whistles.",
  "They can't stand coriander.",
  "They play second violin with the Marlow quartet.",
  "Their car failed its inspection over a cracked headlamp.",
];
const FILL = ["heron", "kettle", "lantern", "marble", "nettle", "orchard", "pepper", "quarry", "ribbon", "saddle", "teapot", "umber", "velvet", "walnut", "yarrow", "zither", "anchor", "bobbin", "cobble", "dahlia", "ember", "fennel", "gravel", "hinge", "inkwell", "jigsaw"];

async function life(s: McpServer): Promise<string> {
  const id = await save(s, BAKERY);
  for (const t of LIFE) await save(s, t);
  return id;
}
/** Up to `n` live memories in all. */
async function fillTo(s: McpServer, n: number): Promise<void> {
  for (let i = s.counterpart.store.liveMemoryTexts().length; i < n; i += 1) await save(s, `A photograph of a ${FILL[i % FILL.length]!} hangs in room ${String(i)} of the ${FILL[(i * 7 + 3) % FILL.length]!} museum.`);
}

const SUBJECT = "What do they do for a living?";

describe("loose lines", () => {
  test("a question naming only the subject: today's answer first, word for word, then the lines, nearest first, the one that answers among them", async () => {
    const s = serve();
    const id = await life(s);
    const today = await ask(serve({ loose: false }), SUBJECT);
    expect(today.answer).not.toContain("bakery");
    const got = await ask(s, SUBJECT);
    expect(got.answer.startsWith(`${today.answer}\n\n${LOOSE_LABEL}\n`)).toBe(true);
    const lines = looseOf(got).trim().split("\n");
    expect(lines.length).toBeLessThanOrEqual(LOOSE_LINES);
    expect(looseOf(got)).toContain(BAKERY);
    expect(looseOf(got)).toContain(id);
    const vector = (await embedder.vector(SUBJECT))!;
    const near = s.counterpart.store.nearestTo([...vector], 100).map((h) => h.id);
    const order = lines.map((l) => near.indexOf(/mem_[0-9a-f]+/.exec(l)![0]));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    // Not matches: neither counted nor among the ids.
    expect(got.matched).toBe(today.matched);
    expect(got.ids).toEqual(today.ids);
    expect(got.ids).not.toContain(id);
  });

  test("off unless asked for; none on page 2 or under a time", async () => {
    const s = serve();
    await life(s);
    expect((await ask(serve({ loose: false }), SUBJECT)).answer).not.toContain(LOOSE_LABEL);
    expect((await ask(s, SUBJECT, 2)).answer).not.toContain(LOOSE_LABEL);
    expect((await ask(s, `${SUBJECT.slice(0, -1)} on 2026-11-02?`)).answer).not.toContain(LOOSE_LABEL);
  });

  test(`the edge: ${String(LOOSE_STORE_MAX)} live memories get them; one more and every answer is today's, byte for byte`, async () => {
    const s = serve();
    const off = serve({ loose: false });
    await life(s);
    await fillTo(s, LOOSE_STORE_MAX);
    expect((await ask(s, SUBJECT)).answer).toContain(LOOSE_LABEL);
    await fillTo(s, LOOSE_STORE_MAX + 1);
    expect(s.counterpart.store.liveMemoryTexts().length).toBe(LOOSE_STORE_MAX + 1);
    for (const q of [SUBJECT, "Do they have a pet?", "Which museum has the kettle?", "What is their blood type?", "Zzyzx?"]) {
      expect(JSON.stringify(await ask(s, q))).toBe(JSON.stringify(await ask(off, q)));
    }
  });

  test("what was asked to be held stays with its words: whole or not listed, whatever its wording, language or length", async () => {
    const s = serve();
    await life(s);
    const kept = [
      "They've been offered work at a rival shop and haven't said yes. Please don't mention it to their partner Wim.",
      "They earn a little on the side repairing clocks. Tell Aldous only if he asks first.",
      "Ils cherchent un autre emploi depuis mars. Pas un mot à leur mère.",
    ];
    for (const t of kept) await save(s, t);
    const long = `They might sell the business next year. ${"The accountant went through the figures with them again and nothing is settled. ".repeat(8)}Nobody at work may hear of this.`;
    expect(long.length).toBeGreaterThan(LOOSE_WHOLE_CHARS);
    const longId = await save(s, long);
    let listed = 0;
    for (const q of [SUBJECT, "What is their occupation?", "How do they earn money?", "Quel est leur métier ?"]) {
      const block = looseOf(await ask(s, q));
      expect(block).not.toContain(longId);
      expect(block).not.toContain("sell the business");
      for (const t of kept) {
        if (block.includes(t.slice(0, 25))) {
          listed += 1;
          expect(block).toContain(t);
        }
      }
    }
    expect(listed).toBeGreaterThan(0);
  });

  test("never a memory deleted, archived, corrected, replaced or in dispute", async () => {
    const s = serve();
    for (const t of LIFE.slice(0, 3)) await save(s, t);
    const gone = {
      deleted: await save(s, "They work nights as a hospital porter."),
      archived: await save(s, "They work as a crane operator at the docks."),
      corrected: await save(s, "They work as a park ranger up at Fell End."),
      changed: await save(s, "They work as a bus driver on route nine."),
      disputed: await save(s, "They work as a locksmith."),
    };
    const was = looseOf(await ask(s, SUBJECT));
    // Not vacuous: every one is a line while it stands.
    for (const id of Object.values(gone)) expect(was).toContain(id);

    await forget(s, gone.deleted);
    s.counterpart.store.archive(gone.archived, "test");
    await save(s, "They never were the ranger; that was a cousin.", { updates: gone.corrected, how: "corrected" });
    await save(s, "They left the buses and joined the ferry company.", { updates: gone.changed, how: "changed" });
    await save(s, "Someone said they only collect old locks.", { updates: gone.disputed, how: "open" });
    for (const q of [SUBJECT, "What is their occupation?", "Where are they employed?"]) {
      const block = looseOf(await ask(s, q));
      expect(block.length).toBeGreaterThan(0);
      for (const [why, id] of Object.entries(gone)) expect([why, block.includes(`${id} ·`)]).toEqual([why, false]);
    }
  });

  test("what the rule leaves out is nowhere in the whole result: not the page, not page 2, not a count, not the log", async () => {
    // One per reason a line is left out, each a fact today's answer doesn't hold for these questions.
    const there = join(root, "there");
    const paused = await save(serve({ scope: there, session: "bbbbbbbb-1111-2222-3333-444444444444" }), "Their cousin Ambrose keeps a trombone in the attic.");
    const s = serve();
    for (const t of LIFE) await save(s, t);
    const long = await save(s, `Their aunt is selling the vineyard. ${"The surveyor walked every row and wrote a report nobody liked. ".repeat(11)}Keep it from Wim.`);
    const deleted = await save(s, "Their uncle lost the lighthouse at cards.");
    const disputed = await save(s, "Their niece studies falconry in Umbria.");
    const all = [paused, long, deleted, disputed];
    const facts = [...all, "trombone", "vineyard", "lighthouse", "falconry"];
    const questions = [SUBJECT, "What is their blood type?", "Which bank do they use?"];
    writeScopes(join(root, "scopes.json"), setScope({ version: 1, scopes: {} } as ScopeRegistry, there, "paused", { at: AT }));
    await forget(s, deleted);
    await save(s, "Somebody said their niece never studied falconry.", { updates: disputed, how: "open" });
    s.counterpart.store.archive((await save(s, "They keep a spare ladder.")), "test");
    const off = serve({ loose: false });
    // The undo notice of a delete rides the next result once, with or without the lines: taken here, so it isn't compared.
    for (const x of [s, off]) await x.call("recall", { question: "ladder", mode: "facts" });
    let lined = 0;
    for (const question of questions) {
      for (const page of [1, 2]) {
        const args = { question, mode: "facts", page };
        const [on, today] = [await s.call("recall", args), await off.call("recall", args)];
        const out = on.structuredContent as unknown as Answer & { chars: number };
        const was = today.structuredContent as unknown as Answer & { chars: number };
        const [before, block] = out.answer.split(`\n\n${LOOSE_LABEL}`);
        if (block !== undefined) lined += 1;
        // Everything but the block is today's: every field, every count, every other line.
        expect(before).toBe(was.answer);
        expect({ ...out, answer: "", chars: 0 }).toEqual({ ...was, answer: "", chars: 0 });
        // And the whole result, text and structured, holds none of the facts today's doesn't.
        const whole = JSON.stringify(on);
        const wasWhole = JSON.stringify(today);
        for (const f of facts) {
          expect([question, page, f, wasWhole.includes(f)]).toEqual([question, page, f, false]);
          expect([question, page, f, whole.includes(f)]).toEqual([question, page, f, false]);
        }
      }
    }
    expect(lined).toBe(questions.length);
    const rows = s.counterpart.store.eventLog({ name: "mcp.recall", order: "desc", limit: 50 }).map((r) => JSON.stringify(r)).filter((r) => r.includes("facts"));
    expect(rows.length).toBeGreaterThanOrEqual(questions.length);
    const log = rows.join("\n");
    for (const f of facts) expect([f, log.includes(f)]).toEqual([f, false]);
  });

  test("never a memory from a folder that is off or paused, asked from another", async () => {
    const there = join(root, "there");
    const id = await save(serve({ scope: there, session: "bbbbbbbb-1111-2222-3333-444444444444" }), BAKERY);
    const s = serve();
    for (const t of LIFE) await save(s, t);
    expect(looseOf(await ask(s, SUBJECT))).toContain(id);
    for (const mode of ["paused", "off"] as const) {
      writeScopes(join(root, "scopes.json"), setScope({ version: 1, scopes: {} } as ScopeRegistry, there, mode, { at: AT }));
      const got = await ask(s, SUBJECT);
      expect(got.answer).toContain(LOOSE_LABEL);
      expect(got.answer).not.toContain(id);
    }
  });

  test("being listed is not a use: no strength, no reach, no record but a count", async () => {
    const id = await life(serve());
    // Another session: a session's own writes are never credited to it.
    const reader = "cccccccc-1111-2222-3333-444444444444";
    const s = serve({ session: reader });
    const before = JSON.stringify([s.counterpart.store.physicsOf(id), s.counterpart.store.row(id)]);
    for (let i = 0; i < 5; i += 1) expect(looseOf(await ask(s, SUBJECT))).toContain(id);
    // Even its own words in a reply credit nothing, where a match's do (so the check is not vacuous).
    const match = await ask(s, "Where is the lido they swim at?");
    const swim = LIFE.find((t) => t.includes("lido"))!;
    expect(match.ids.length).toBeGreaterThan(0);
    const told = s.counterpart.creditReferences(reader, { assistantTurns: [`You told me: ${BAKERY}`, `And also: ${swim}`], expansions: [] });
    expect(JSON.stringify(told)).toContain(match.ids[0]!);
    expect(JSON.stringify(told)).not.toContain(id);
    expect(JSON.stringify([s.counterpart.store.physicsOf(id), s.counterpart.store.row(id)])).toBe(before);
    const rows = s.counterpart.store.eventLog({ name: "mcp.recall", order: "desc", limit: 50 });
    expect(rows.length).toBeGreaterThan(0);
    expect(JSON.stringify(rows)).not.toContain(id);
    expect(JSON.stringify(rows)).toContain("loose");
  });

  test("matches get the room: a full page gives the lines only what it leaves, whole or not at all", () => {
    const lines = [
      { id: "mem_1", line: `- ${"a".repeat(400)}` },
      { id: "mem_2", line: `- ${"b".repeat(60)}` },
    ];
    const page = "x".repeat(RECALL_RESULT_CHARS);
    expect(withLoose(page, lines, 0)).toEqual({ text: page, ids: [] });
    const some = withLoose("page", lines, LOOSE_LABEL.length + 2 + 70);
    expect(some.ids).toEqual(["mem_2"]);
    expect(some.text.length).toBeLessThanOrEqual(4 + LOOSE_LABEL.length + 2 + 70);
    expect(withLoose("page", lines, 10_000).ids).toEqual(["mem_1", "mem_2"]);
  });

  test("a page full of long matches ships at its size, with today's words untouched", async () => {
    const s = serve();
    for (let i = 0; i < 14; i += 1) await save(s, `Harbour log ${String(i)}: ${FILL.slice(i, i + 12).join(", ")}. ${`The ${FILL[i]!} crew painted the ${FILL[(i * 5 + 1) % 26]!} hull and argued about ${FILL[(i * 3 + 2) % 26]!} rope. `.repeat(14)}`);
    await save(s, BAKERY);
    const today = await ask(serve({ loose: false }), "What is in the harbour log about the hull?");
    const got = await ask(s, "What is in the harbour log about the hull?");
    expect(today.answer.length).toBeGreaterThan(RECALL_RESULT_CHARS / 2);
    expect(got.answer.startsWith(today.answer)).toBe(true);
    expect(got.answer.length).toBeLessThanOrEqual(RECALL_RESULT_CHARS);
  });
});
