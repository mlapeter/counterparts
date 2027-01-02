/**
 * DEL1 (2026-12-10; board #137, Mike's option 1 with "remove it now"):
 * deleting a memory reaches the writing that mentions it.
 *
 *   1. The delete's answer names where else it is mentioned — my page, a
 *      chapter summary, a handoff — by place only, never by its words.
 *   2. From the delete on, the wake leaves those sentences out; the stored
 *      text waits for the night (tested in `del1-night.test.ts`).
 *   3. "Remove it now" cuts them at once; an undo restores the memory, not
 *      what was cut, and says so.
 *
 * Every check goes through a door: MCP `remember` remove (Claude Code's
 * server), `delete_memory` (claude.ai's), the console's `remove`, and the
 * wake a session starts with. Each test first shows the words ARE there, so
 * no "not there" is vacuous.
 *
 * Hermetic: one temp dir per test, removed after it.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { run } from "../src/adapters/cli/index.js";
import type { Io } from "../src/adapters/cli/index.js";
import { startDashboard } from "../src/adapters/dashboard/web/server.js";
import { CLAUDE_AI_HOST } from "../src/adapters/hosts.js";
import { openServer } from "../src/adapters/mcp/index.js";
import type { McpServer } from "../src/adapters/mcp/index.js";
import type { SpawnPlan } from "../src/adapters/spawn.js";
import { Counterpart } from "../src/core/counterpart.js";
import { CITATIONS_ONLY_NOTE, MENTIONS_KEY } from "../src/core/self/mentions.js";
import { SET_DOWN_META } from "../src/core/self/set-down.js";
import { WAKE_SHAPE_KEY } from "../src/core/self/tunables.js";

const SCOPE = "/work/pottery-site";
const SESSION = "s-del1";
const CEILING = 12_000;
/** The memory to delete: its distinctive words are "zqkiln", "feldspar", "Mira". */
const TITLE = "Mira's zqkiln glaze";
const VICTIM = "The zqkiln glaze is forty parts feldspar to thirty parts silica, the rest whiting: Mira's mix.";
/** On the page, found by its words. */
const PAGE_WORDS = "Lately Mira's zqkiln glaze and its feldspar have been the thing I keep coming back to.";
/** On the page, found by its cite (no shared words). */
const PAGE_CITED = "I promised to keep the batch notes in one place.";
const PAGE_KEEP = "I say what I do not know before I guess.";
const PAGE = ["## Core", "", PAGE_KEEP, "", "## Lately", "", `${PAGE_WORDS} ${PAGE_CITED}`, "", "Work has been steady."].join("\n");
const SUMMARY_WORDS = "Mixed the zqkiln glaze with Mira and wrote the feldspar ratio on the bucket.";
const SUMMARY_KEEP = "Then we swept the studio floor.";
const HANDOFF_WORDS = "Next: order more feldspar for Mira's zqkiln glaze.";
const HANDOFF_KEEP = "The kiln shelf also needs a new post.";
/** What must never be in a where-else answer, a record or an event. */
const FENCE = ["zqkiln", "feldspar", "silica", "whiting", "Mira", TITLE];

let root: string;
let dir: string;
let priorEnv: string | undefined;
const closers: (() => void | Promise<void>)[] = [];

beforeEach(() => {
  priorEnv = process.env["COUNTERPARTS_REQUIRE_EXPLICIT_DIR"];
  process.env["COUNTERPARTS_REQUIRE_EXPLICIT_DIR"] = "1";
  root = mkdtempSync(join(tmpdir(), "counterparts-del1-"));
  dir = join(root, "store");
});

afterEach(async () => {
  for (const c of closers.splice(0).reverse()) {
    try {
      await c();
    } catch {
      /* already closed */
    }
  }
  if (priorEnv === undefined) delete process.env["COUNTERPARTS_REQUIRE_EXPLICIT_DIR"];
  else process.env["COUNTERPARTS_REQUIRE_EXPLICIT_DIR"] = priorEnv;
  rmSync(root, { recursive: true, force: true });
});

/** Past `MIN_WORD_STORE`: below it a mention is found by its id alone. */
const FILLERS = 120;
const ORDINARY = ["shop hours", "weather", "rain", "tea", "the bus", "lunch", "the bank", "mail", "the dog", "groceries", "a podcast", "laundry"];

/** `n` ordinary memories, so the deleted one's words are rare against something. */
function fill(cp: Counterpart, n: number, from = 0): void {
  for (let i = from; i < from + n; i += 1) {
    cp.store.put({ type: "memory", kind: "fact", body: `An ordinary note number ${String(i)} about ${ORDINARY[i % ORDINARY.length] as string} and ${ORDINARY[(i * 5 + 3) % ORDINARY.length] as string}.` });
  }
}

function server(host?: string): McpServer {
  const s = openServer({
    dir,
    env: {},
    scope: SCOPE,
    ...(host === undefined ? {} : { host }),
    lifecycle: { spawner: (_plan: SpawnPlan) => ({ pid: 4242 }) },
    manifestVersion: () => null,
  });
  closers.push(() => s.counterpart.close());
  return s;
}

const sc = (r: { structuredContent: Record<string, unknown> }): Record<string, unknown> => r.structuredContent;
const said = (r: { structuredContent: Record<string, unknown>; content: { text?: string }[] }): string =>
  `${JSON.stringify(r.structuredContent)}\n${r.content.map((c) => c.text ?? "").join("\n")}`;

/** The memory, my page (one sentence by its words, one citing it), a chapter summary and a handoff that mention it. */
async function written(s: McpServer): Promise<{ id: string; session: string; summary: string; handoff: string }> {
  const cp = s.counterpart;
  const session = String((await s.call("wake", {})).structuredContent["session"] ?? SESSION);
  const id = String((await s.call("remember", { session, kind: "fact", text: VICTIM, title: TITLE })).structuredContent["id"]);
  expect(id.startsWith("mem_")).toBe(true);
  // Fillers, so the memory's words are rare against something.
  fill(cp, FILLERS);
  const page = cp.revisePage(PAGE, { reason: "a first page", by: "owner", trace: { cites: [], claims: [{ text: PAGE_CITED, cites: [id] }] } });
  expect(page.written).toBe(true);
  const ep = cp.appendEpisode(session, `We spent the afternoon in the studio. ${"We talked through the week, slowly, cup in hand. ".repeat(20)}`, { summary: `${SUMMARY_WORDS} ${SUMMARY_KEEP}`, title: "Studio afternoon", scope: SCOPE });
  const summary = cp.store.list({ type: "memory", source: "episode", originRef: ep.episodeId as string })[0] as string;
  expect(cp.store.row(summary)?.body).toContain(SUMMARY_WORDS);
  const h = cp.writeHandoff(`${HANDOFF_WORDS} ${HANDOFF_KEEP}`, { scope: SCOPE, session });
  expect(h.written).toBe(true);
  // Published once, as a boundary would: the delete republishes what exists.
  expect(cp.rebrief({ budgetBytes: CEILING, at: cp.store.today() }).published).toBe(true);
  // Shown in this conversation, so the delete may take it.
  await s.call("recall", { session, ids: [id] });
  return { id, session, summary, handoff: h.id as string };
}

/** The next session's wake, composed as a boundary composes it. */
function wakeText(cp: Counterpart): string {
  cp.rebrief({ budgetBytes: CEILING, at: cp.store.today() });
  return cp.wake(CEILING, { date: cp.store.today() }, { scope: SCOPE, session: SESSION }).text;
}

function fenced(text: string): void {
  for (const w of FENCE) expect(text).not.toContain(w);
}

/** The where-else sentences alone, out of an answer that also names the memory (its own "Deleted: …"). */
function whereElse(text: string): string {
  const m = /It(?:'s| was) also mentioned in .*?(?:at once\.|what's left\.)/.exec(text);
  expect(m).not.toBeNull();
  return m?.[0] ?? "";
}

describe("the delete's answer says where else it is mentioned, by place only", () => {
  test("MCP remember remove: page, chapter summary and handoff named without the words; the record holds keys only; the wake leaves the sentences out at once; the stored text waits for the night", async () => {
    const s = server();
    const w = await written(s);
    const cp = s.counterpart;
    // NOT VACUOUS: the wake carries the page's sentences and the handoff's.
    const before = wakeText(cp);
    expect(before).toContain(PAGE_WORDS);
    expect(before).toContain(PAGE_CITED);
    expect(before).toContain("order more feldspar");

    const r = await s.call("remember", { session: w.session, remove: { id: w.id } });
    const answer = r.structuredContent["remove"] as Record<string, unknown>;
    const note = String(answer["note"]);
    expect(note).toContain("It's also mentioned in my page (2 sentences), one chapter summary");
    expect(note).toContain("and one handoff (in pottery-site)");
    expect(note).toContain("rewritten without it tonight (up to a day)");
    expect(note).toContain('Say "remove it now"');
    const places = answer["alsoMentioned"] as { page: number; summaries: { chapter: string; date: string }[]; handoffs: { folder: string }[]; handoffsElsewhere: number };
    expect(places.page).toBe(2);
    expect(places.summaries).toHaveLength(1);
    expect(places.summaries[0]?.chapter).toMatch(/^epi_[0-9a-f]+#1$/);
    expect(places.handoffs).toEqual([{ folder: "pottery-site" }]);
    expect(places.handoffsElsewhere).toBe(0);
    // No row id: an id is a door to the words.
    expect(JSON.stringify(places)).not.toContain(w.summary);
    expect(JSON.stringify(places)).not.toContain(w.handoff);
    expect(note).not.toContain(w.summary);
    expect(note).not.toContain(w.handoff);
    // THE FENCE: the where-else part and its fields carry no word of it, nor its title.
    fenced(whereElse(note));
    fenced(JSON.stringify(places));
    // The record: ids and sentence keys only.
    const record = cp.store.getMeta(MENTIONS_KEY) ?? "";
    expect(record).toContain(w.id);
    fenced(record);
    for (const line of [PAGE_WORDS, PAGE_CITED, SUMMARY_WORDS, HANDOFF_WORDS]) expect(record).not.toContain(line);

    // The wake leaves them out from now on; the rest stays.
    const after = wakeText(cp);
    expect(after).not.toContain(PAGE_WORDS);
    expect(after).not.toContain(PAGE_CITED);
    expect(after).not.toContain("order more feldspar");
    expect(after).toContain(PAGE_KEEP);
    expect(after).toContain(HANDOFF_KEEP);
    // A new session's wake, from the published bundle (the chat's own server, no ceiling of its own).
    const chat = said(await server(CLAUDE_AI_HOST).call("wake", {}));
    expect(chat).not.toContain(PAGE_WORDS);
    expect(chat).not.toContain(PAGE_CITED);
    // The stored text waits for the night (or "remove it now").
    expect(cp.self.page()?.body).toContain(PAGE_WORDS);
    expect(cp.store.readProse(w.summary).body).toContain(SUMMARY_WORDS);
  });

  test("the shaped wake (on for every new install): the page's and the handoff's sentences leave with the delete, the rest stays", async () => {
    const s = server();
    const w = await written(s);
    const cp = s.counterpart;
    cp.store.setMeta(WAKE_SHAPE_KEY, "on");
    const shaped = (): string => cp.wake(CEILING, { date: cp.store.today() }, { scope: SCOPE, session: SESSION }).text;
    const before = shaped();
    expect(before).toContain(PAGE_WORDS);
    expect(before).toContain("order more feldspar");
    await s.call("remember", { session: w.session, remove: { id: w.id } });
    const after = shaped();
    expect(after).not.toContain("zqkiln");
    expect(after).not.toContain("feldspar");
    expect(after).toContain(PAGE_KEEP);
    expect(after).toContain(HANDOFF_KEEP);
  });

  test("remove it now, a turn later: the page, the summary and the handoff are cut at once; no set-down keeps the line; undo restores the memory and says the cut text stays cut", async () => {
    const s = server();
    const w = await written(s);
    const cp = s.counterpart;
    await s.call("remember", { session: w.session, remove: { id: w.id } });
    const r = await s.call("remember", { session: w.session, remove: { id: w.id, now: true } });
    const text = said(r);
    expect(text).toContain("It was also mentioned in my page (2 sentences)");
    expect(text).toContain("those sentences are cut now");
    fenced(whereElse(text));
    const page = cp.self.page()?.body ?? "";
    expect(page).not.toContain(PAGE_WORDS);
    expect(page).not.toContain(PAGE_CITED);
    expect(page).toContain(PAGE_KEEP);
    expect(page).toContain("Work has been steady.");
    expect(cp.self.page()?.by).toBe("session");
    // Its other cites stay, the deleted one goes.
    expect(JSON.stringify(cp.self.page()?.trace ?? {})).not.toContain(w.id);
    expect(cp.store.readProse(w.summary).body).toBe(SUMMARY_KEEP);
    expect(cp.store.readProse(w.handoff).body).toBe(HANDOFF_KEEP);
    // No set-down memory keeps a cut line (they are memories, and the wake quotes them).
    const denied = new Set(cp.store.deniedIds());
    for (const id of cp.store.list({ type: "memory", archived: false })) {
      if (denied.has(id)) continue;
      const doc = cp.store.readProse(id);
      if (doc.meta[SET_DOWN_META] !== undefined) expect(doc.body).not.toContain("zqkiln");
    }
    // Undo: the memory is back; what was cut is not, and the answer says so.
    const u = await s.call("remember", { session: w.session, remove: { id: w.id, undo: true } });
    expect(said(u)).toContain("What was already cut from my page, journal, summaries or handoffs because of it isn't put back (earlier versions");
    expect(cp.store.readProse(w.id).body).toBe(VICTIM);
    expect(cp.self.page()?.body).not.toContain(PAGE_WORDS);
    expect(cp.store.getMeta(MENTIONS_KEY) ?? "").not.toContain(w.id);
  });

  test("undo before the night: the wake shows the page's sentences again, and the answer says tonight's rewrite is off", async () => {
    const s = server();
    const w = await written(s);
    const cp = s.counterpart;
    await s.call("remember", { session: w.session, remove: { id: w.id } });
    expect(wakeText(cp)).not.toContain(PAGE_WORDS);
    const u = await s.call("remember", { session: w.session, remove: { id: w.id, undo: true } });
    expect(said(u)).toContain("Tonight's rewrite of the text that mentions it is off.");
    expect(wakeText(cp)).toContain(PAGE_WORDS);
    expect(wakeText(cp)).toContain("order more feldspar");
  });

  test("delete_memory on claude.ai: the same answer, and now: true cuts at once", async () => {
    const s = server(CLAUDE_AI_HOST);
    const w = await written(s);
    const r = await s.call("delete_memory", { id: w.id, now: true });
    expect(r.isError ?? false).toBe(false);
    const text = said(r);
    expect(text).toContain("It was also mentioned in my page (2 sentences), one chapter summary");
    fenced(whereElse(text));
    expect(s.counterpart.self.page()?.body).not.toContain(PAGE_WORDS);
    expect(s.counterpart.store.readProse(w.handoff).body).toBe(HANDOFF_KEEP);
  });

  test("precision on a store of a few hundred: sentences sharing only the store's everyday project words with a long deleted memory are not mentions", async () => {
    const s = server();
    const cp = s.counterpart;
    const session = String((await s.call("wake", {})).structuredContent["session"]);
    // Three hundred memories over a shared working vocabulary: every one of these words is in dozens.
    const pool = ["release", "tarball", "dashboard", "kiln", "glaze", "hosted", "wake", "handoff", "summary", "session", "branch", "review", "night", "dream", "page", "studio", "bucket", "shelf", "order", "batch"];
    for (let i = 0; i < 300; i += 1) {
      const words = [0, 3, 7, 11].map((k) => pool[(i * 7 + k * 5) % pool.length]);
      cp.store.put({ type: "memory", kind: "fact", body: `Note ${String(i)}: the ${words.join(" and the ")} came up again today.` });
    }
    const long = `The release tarball, the dashboard review and the hosted wake all moved today; the kiln glaze batch waited on the studio shelf, and the handoff summary named the branch. Only the vrelnox token was new.`;
    const id = String((await s.call("remember", { session, kind: "fact", text: long })).structuredContent["id"]);
    const unrelated = "Lately the dashboard review and the release tarball have taken most mornings.";
    expect(cp.revisePage(["## Lately", "", unrelated, "", "Work has been steady."].join("\n"), { reason: "page", by: "owner" }).written).toBe(true);
    const h = cp.writeHandoff("Next: the hosted wake review, then the release branch.", { scope: SCOPE, session });
    expect(h.written).toBe(true);
    await s.call("recall", { session, ids: [id] });
    const r = await s.call("remember", { session, remove: { id, now: true } });
    const answer = r.structuredContent["remove"] as Record<string, unknown>;
    expect(answer["ok"]).toBe(true);
    expect(answer["alsoMentioned"]).toBeUndefined();
    expect(cp.self.page()?.body).toContain(unrelated);
    expect(cp.store.readProse(h.id as string).body).toContain("hosted wake review");
  });

  test("a memory mentioned nowhere else: the answer says nothing more, and no record is left", async () => {
    const s = server();
    const session = String((await s.call("wake", {})).structuredContent["session"]);
    const id = String((await s.call("remember", { session, kind: "fact", text: "The ferry to the qlorbin islands leaves at noon." })).structuredContent["id"]);
    await s.call("recall", { session, ids: [id] });
    const r = await s.call("remember", { session, remove: { id } });
    expect(said(r)).not.toContain("also mentioned");
    expect(s.counterpart.store.getMeta(MENTIONS_KEY)).toBeUndefined();
  });
});

// ── the console ─────────────────────────────────────────────────────────────

function io(answers: string[] = []): { io: Io; out: string[]; err: string[] } {
  const out: string[] = [];
  const err: string[] = [];
  return {
    out,
    err,
    io: {
      out: (l: string) => out.push(l),
      err: (l: string) => err.push(l),
      prompt: async () => answers.shift() ?? "",
    },
  };
}

describe("fix round: precision, what is hidden where, and what an id opens", () => {
  /** A store of `n` memories, a page, a summary and a handoff of near misses, and the memory to delete; deleted with now: true. */
  async function youngStore(n: number): Promise<{ s: McpServer; answer: Record<string, unknown> }> {
    const s = server();
    const cp = s.counterpart;
    const session = String((await s.call("wake", {})).structuredContent["session"]);
    fill(cp, Math.max(0, n - 1));
    const id = String((await s.call("remember", { session, kind: "fact", text: "My sister Anna moved to Portland in March to start nursing school." })).structuredContent["id"]);
    expect(cp.revisePage(["## Lately", "", "Mike's mother visits from Portland in March.", "", "Nursing school schedules came up at lunch.", "", "Work has been steady."].join("\n"), { reason: "page", by: "owner" }).written).toBe(true);
    cp.appendEpisode(session, `A quiet afternoon. ${"We talked the week through, slowly. ".repeat(20)}`, { summary: "Planned a March trip to Portland for the conference. Then lunch.", title: "Afternoon", scope: SCOPE });
    expect(cp.writeHandoff("Next: book the Portland flights for March.", { scope: SCOPE, session }).written).toBe(true);
    await s.call("recall", { session, ids: [id] });
    const r = await s.call("remember", { session, remove: { id, now: true } });
    return { s, answer: r.structuredContent["remove"] as Record<string, unknown> };
  }

  for (const n of [15, 40, 60]) {
    test(`a young store (${String(n)} memories): near misses sharing "Portland" and "March" survive a delete with now: true`, async () => {
      const { s, answer } = await youngStore(n);
      expect(answer["ok"]).toBe(true);
      expect(answer["alsoMentioned"]).toBeUndefined();
      // Said honestly: in a store this young only citations are looked for.
      expect(String(answer["note"])).toContain(CITATIONS_ONLY_NOTE);
      const page = s.counterpart.self.page()?.body ?? "";
      expect(page).toContain("Mike's mother visits from Portland in March.");
      expect(page).toContain("Nursing school schedules came up at lunch.");
      const wake = wakeText(s.counterpart);
      expect(wake).toContain("Mike's mother visits from Portland in March.");
      expect(wake).toContain("book the Portland flights for March");
    });
  }

  test("past the young-store line too, two shared words are not a mention", async () => {
    const { s, answer } = await youngStore(150);
    expect(answer["alsoMentioned"]).toBeUndefined();
    expect(String(answer["note"])).not.toContain(CITATIONS_ONLY_NOTE);
    expect(s.counterpart.self.page()?.body).toContain("Mike's mother visits from Portland in March.");
  });

  test("a memory in a script that writes no spaces: a sentence with some of its words is not cut, the same sentence is", async () => {
    const s = server();
    const cp = s.counterpart;
    const session = String((await s.call("wake", {})).structuredContent["session"]);
    fill(cp, FILLERS);
    const words = "我的妹妹三月搬到了波特兰去读护理学校";
    const near = "三月我去了波特兰";
    const id = String((await s.call("remember", { session, kind: "fact", text: `${words}。` })).structuredContent["id"]);
    expect(cp.revisePage(["## Lately", "", `${words}。`, "", `${near}。`, "", "Work has been steady."].join("\n"), { reason: "page", by: "owner" }).written).toBe(true);
    await s.call("recall", { session, ids: [id] });
    const r = await s.call("remember", { session, remove: { id, now: true } });
    // In its own words since 2027-01-02 (`store/page-words.ts`); by a few of them, never.
    expect((r.structuredContent["remove"] as Record<string, unknown>)["alsoMentioned"]).toMatchObject({ page: 1 });
    expect(cp.self.page()?.body).not.toContain(words);
    expect(cp.self.page()?.body).toContain(near);
  });

  test("a page with no headings whose every sentence mentions it is never cleared: it waits, out of the wake", async () => {
    const s = server();
    const cp = s.counterpart;
    const session = String((await s.call("wake", {})).structuredContent["session"]);
    fill(cp, FILLERS);
    const id = String((await s.call("remember", { session, kind: "fact", text: VICTIM, title: TITLE })).structuredContent["id"]);
    expect(cp.revisePage(PAGE_WORDS, { reason: "page", by: "owner" }).written).toBe(true);
    await s.call("recall", { session, ids: [id] });
    await s.call("remember", { session, remove: { id, now: true } });
    const page = cp.self.page();
    expect(page?.body).toBe(PAGE_WORDS);
    expect(page?.reason).toBe("page");
    expect(wakeText(cp)).not.toContain("zqkiln");
  });

  test("before the night, self_page's read and recall by id on the summary and the handoff leave the sentences out", async () => {
    const s = server();
    const w = await written(s);
    await s.call("remember", { session: w.session, remove: { id: w.id } });
    const read = said(await s.call("self_page", { session: w.session }));
    expect(read).not.toContain(PAGE_WORDS);
    expect(read).toContain(PAGE_KEEP);
    const sum = said(await s.call("recall", { session: w.session, ids: [w.summary] }));
    expect(sum).toContain(SUMMARY_KEEP);
    expect(sum).not.toContain(SUMMARY_WORDS);
    const ho = said(await s.call("recall", { session: w.session, ids: [w.handoff] }));
    expect(ho).toContain(HANDOFF_KEEP);
    expect(ho).not.toContain(HANDOFF_WORDS);
  });

  test("a summary cut to nothing is blanked, not just archived: recall by its id says nothing of it", async () => {
    const s = server();
    const cp = s.counterpart;
    const session = String((await s.call("wake", {})).structuredContent["session"]);
    fill(cp, FILLERS);
    const id = String((await s.call("remember", { session, kind: "fact", text: VICTIM, title: TITLE })).structuredContent["id"]);
    const ep = cp.appendEpisode(session, `A studio afternoon. ${"We talked the week through, slowly. ".repeat(20)}`, { summary: SUMMARY_WORDS, title: "Studio", scope: SCOPE });
    const summary = cp.store.list({ type: "memory", source: "episode", originRef: ep.episodeId as string })[0] as string;
    const h = cp.writeHandoff(HANDOFF_WORDS, { scope: SCOPE, session });
    await s.call("recall", { session, ids: [id] });
    await s.call("remember", { session, remove: { id, now: true } });
    expect(cp.store.row(summary)?.archived).toBe(1);
    expect(cp.store.row(summary)?.body).not.toContain("zqkiln");
    expect(said(await s.call("recall", { session, ids: [summary] }))).not.toContain(SUMMARY_WORDS);
    expect(cp.store.row(h.id as string)?.body).not.toContain("zqkiln");
    expect(said(await s.call("recall", { session, ids: [h.id as string] }))).not.toContain(HANDOFF_WORDS);
  });

  test("another folder's handoff is counted, not named; with no night set to run, the answer promises no 'tonight'", async () => {
    const s = server();
    const w = await written(s);
    const cp = s.counterpart;
    expect(cp.writeHandoff(`Elsewhere: ${HANDOFF_WORDS}`, { scope: "/work/secret-client", session: w.session }).written).toBe(true);
    cp.dreams.setSetting("off", { by: "owner" });
    const r = await s.call("remember", { session: w.session, remove: { id: w.id } });
    const answer = r.structuredContent["remove"] as Record<string, unknown>;
    const note = String(answer["note"]);
    expect(note).toContain("2 handoffs (in pottery-site; 1 in another folder)");
    expect(note).not.toContain("secret-client");
    expect(JSON.stringify(answer["alsoMentioned"])).not.toContain("secret-client");
    expect((answer["alsoMentioned"] as { handoffsElsewhere: number }).handoffsElsewhere).toBe(1);
    expect(note).toContain("when a night next runs (none is set to run now)");
    expect(note).not.toContain("tonight");
  });

  test("a sentence mentioning two deleted memories comes back only when both are present again: delete A, delete B, undo A keeps the page's, the summary's and the handoff's sentences hidden; undo B shows them", async () => {
    const s = server();
    const w = await written(s);
    const cp = s.counterpart;
    const b = String((await s.call("remember", { session: w.session, kind: "fact", text: "Mira's zqkiln glaze takes its feldspar from the north quarry." })).structuredContent["id"]);
    await s.call("recall", { session: w.session, ids: [b] });
    await s.call("remember", { session: w.session, remove: { id: w.id } });
    const second = await s.call("remember", { session: w.session, remove: { id: b } });
    // B owns the same sentences (searched in the stored text, not the hidden).
    const places = (second.structuredContent["remove"] as Record<string, unknown>)["alsoMentioned"] as { page: number; summaries: unknown[]; handoffs: unknown[] };
    expect(places.page).toBeGreaterThanOrEqual(1);
    expect(places.summaries).toHaveLength(1);
    expect(places.handoffs).toHaveLength(1);
    const hidden = async (): Promise<string> =>
      [wakeText(cp), said(await s.call("self_page", { session: w.session })), said(await s.call("recall", { session: w.session, ids: [w.summary] })), said(await s.call("recall", { session: w.session, ids: [w.handoff] }))].join("\n");
    await s.call("recall", { session: w.session, handle: "deleted" });
    await s.call("remember", { session: w.session, remove: { id: w.id, undo: true } });
    const afterA = await hidden();
    expect(afterA).not.toContain(PAGE_WORDS);
    expect(afterA).not.toContain(SUMMARY_WORDS);
    expect(afterA).not.toContain(HANDOFF_WORDS);
    // Only cited by A, so A's return brings that one back.
    expect(afterA).toContain(PAGE_CITED);
    await s.call("remember", { session: w.session, remove: { id: b, undo: true } });
    const afterB = await hidden();
    expect(afterB).toContain(PAGE_WORDS);
    expect(afterB).toContain(SUMMARY_WORDS);
    expect(afterB).toContain(HANDOFF_WORDS);
  });

  test("a page held past its room waits to be kept: the cut leaves the page, the item stays waiting, and after the keep the next cut takes it", async () => {
    const s = server();
    const w = await written(s);
    const cp = s.counterpart;
    await s.call("remember", { session: w.session, remove: { id: w.id } });
    // A nightly door's page past its room, keeping the sentence: refused and held.
    const long = "Lately the shop has been a long quiet row of small careful days, one after another. ".repeat(60).trim();
    const held = cp.revisePage(PAGE.replace("Work has been steady.", `Work has been steady. ${long}`), { reason: "day's end", by: "writer", session: "s-night" });
    expect(held.written).toBe(false);
    expect(held.reason).toBe("past-room");
    expect(cp.self.heldPageWaiting()).toBe(true);
    const first = cp.cutMentions({ by: "owner", night: true });
    expect(first.pageWaits).toBe(true);
    expect(first.settled).toBe(0);
    expect(cp.self.page()?.body).toContain(PAGE_WORDS);
    expect(wakeText(cp)).not.toContain(PAGE_WORDS);
    // The keep (a run's end, or a later boundary) is not refused: the version did not move.
    expect(cp.self.keepHeldPage({ sinceAt: 0 })?.written).toBe(true);
    expect(cp.self.page()?.body).toContain("a long quiet row");
    const second = cp.cutMentions({ by: "owner", night: true });
    expect(second.page).toBe(1);
    expect(second.settled).toBe(1);
    expect(cp.self.page()?.body).not.toContain(PAGE_WORDS);
    expect(cp.self.page()?.body).toContain("a long quiet row");
  });
});

describe("the console's remove", () => {
  test("the dry run and the removal name where else, by place only; the wake leaves the sentences out; remove <id> --now afterwards cuts them", async () => {
    const s = server();
    const w = await written(s);
    await s.counterpart.close();
    closers.length = 0;

    const dry = io();
    expect(await run(["remove", "--dir", dir, "--", w.id], { io: dry.io, env: {} })).toBe(0);
    const plan = dry.out.join("\n");
    expect(plan).toContain("also mentioned in (rewritten without it tonight, or at once with --now): my page (2 sentences), one chapter summary");
    fenced(plan.split("\n").find((l) => l.includes("also mentioned in")) ?? "");

    const real = io([w.id]);
    expect(await run(["remove", "--dir", dir, "--confirm", "--", w.id], { io: real.io, env: {} })).toBe(0);
    const done = real.out.join("\n");
    expect(done).toContain(`Removed ${w.id}.`);
    expect(done).toContain("It's also mentioned in my page (2 sentences)");
    expect(done).toContain(`Run \`counterparts remove ${w.id} --now\` to cut them at once.`);
    fenced(whereElse(done));

    let cp = Counterpart.open({ dir });
    try {
      expect(wakeText(cp)).not.toContain(PAGE_WORDS);
      expect(cp.self.page()?.body).toContain(PAGE_WORDS);
    } finally {
      cp.close();
    }

    const now = io();
    expect(await run(["remove", "--dir", dir, "--now", "--", w.id], { io: now.io, env: {} })).toBe(0);
    expect(now.out.join("\n")).toContain("cut now: my page, 1 chapter summary, 1 handoff.");
    cp = Counterpart.open({ dir });
    try {
      expect(cp.self.page()?.body).not.toContain(PAGE_WORDS);
      expect(cp.self.page()?.by).toBe("owner");
      expect(cp.store.readProse(w.summary).body).toBe(SUMMARY_KEEP);
      expect(cp.store.readProse(w.handoff).body).toBe(HANDOFF_KEEP);
    } finally {
      cp.close();
    }
  });

  test("--confirm --now cuts in the same command", async () => {
    const s = server();
    const w = await written(s);
    await s.counterpart.close();
    closers.length = 0;
    const real = io([w.id]);
    expect(await run(["remove", "--dir", dir, "--confirm", "--now", "--", w.id], { io: real.io, env: {} })).toBe(0);
    const done = real.out.join("\n");
    expect(done).toContain("those sentences are cut now");
    const cp = Counterpart.open({ dir });
    try {
      expect(cp.self.page()?.body).not.toContain(PAGE_WORDS);
      expect(cp.store.readProse(w.handoff).body).toBe(HANDOFF_KEEP);
    } finally {
      cp.close();
    }
  });

  test("the dashboard (its remove shells to the console): the plan and the removal say where else, and now: true cuts it", async () => {
    const s = server();
    const w = await written(s);
    await s.counterpart.close();
    closers.length = 0;
    const config = join(root, "claude-code.json");
    writeFileSync(config, JSON.stringify({ dataDir: dir, injectionBudgetBytes: 9000, embedder: { enabled: false } }));
    const running = await startDashboard({ dir, port: 0, config });
    const post = async (body: Record<string, unknown>): Promise<string> => {
      const res = await fetch(`${running.url}/api/action/remove`, {
        method: "POST",
        headers: { origin: running.url, "content-type": "application/json", "x-counterparts-token": running.token },
        body: JSON.stringify(body),
      });
      const json = (await res.json()) as Record<string, unknown>;
      return [...((json["out"] as string[]) ?? []), ...((json["err"] as string[]) ?? [])].join("\n");
    };
    try {
      const plan = await post({ id: w.id });
      expect(plan).toContain("also mentioned in (rewritten without it tonight, or at once with --now): my page (2 sentences)");
      const gone = await post({ id: w.id, confirm: w.id });
      expect(gone).toContain(`--now\` to cut them at once.`);
      fenced(whereElse(gone));
      const cut = await post({ id: w.id, now: true });
      expect(cut).toContain("cut now: my page, 1 chapter summary, 1 handoff.");
    } finally {
      await running.stop();
    }
    const cp = Counterpart.open({ dir });
    try {
      expect(cp.self.page()?.body).not.toContain(PAGE_WORDS);
    } finally {
      cp.close();
    }
  });
});
