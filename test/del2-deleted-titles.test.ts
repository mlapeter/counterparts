/**
 * DEL2 (2026-12-15): a delete reaches the listing.
 *
 * Found live on claude.ai (DIR3 step 4): a chat saved "Prefers morning
 * flights" and wrote a chapter titled the same; a later chat deleted the
 * memory, and the model said "Counterparts still has a listing for the earlier
 * test chat, titled 'Prefers morning flights'". The listing was the wake's
 * "Where this folder stands" line (and recall's `[journal]` rows, the
 * `handoffs` handle): the chapter's title, and its first sentence.
 *
 *   1. A title that quotes the deleted memory's (a chapter's, a chapter
 *      summary's) is taken off at once: a name, not prose. Undo puts it back.
 *   2. The journal's own sentences that mention it are DEL1's prose: told in
 *      the answer, left out of the wake and recall, cut on "remove it now" or
 *      at night. Found by its quoted title too, so a new store (below
 *      `MIN_WORD_STORE`, every new claude.ai store) finds them.
 *
 * Through the doors: claude.ai's `wake`, `remember`, `chapter`, `recall` and
 * `delete_memory` (one server serving every chat, as hosted's tenant does),
 * and Claude Code's `remember` remove. Each test first shows the words ARE
 * there, so no "not there" is vacuous. No fillers: a young store, as the
 * reviewer's is.
 *
 * Hermetic: one temp dir per test, removed after it. Invented words only.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CLAUDE_AI_HOST } from "../src/adapters/hosts.js";
import { openServer } from "../src/adapters/mcp/index.js";
import type { McpServer } from "../src/adapters/mcp/index.js";
import type { SpawnPlan } from "../src/adapters/spawn.js";
import { SHOWN_BEFORE_NOTE } from "../src/adapters/mcp/server-words.js";
import { TITLE_CUT_REASON, titleQuotes } from "../src/core/self/deleted-titles.js";

const SCOPE = "/work/travel";
const DAY_MS = 86_400_000;
const CEILING = 12_000;
const TITLE = "Prefers vrelnox morning flights";
const VICTIM = "Sam prefers vrelnox morning flights, never the late ones.";
const KEEP_TITLE = "Lisbon trip in May";
const KEEP = "Sam is planning a trip to Lisbon in May.";
const CHAPTER_WORDS = "Sam said he prefers vrelnox morning flights for the trip.";
const CHAPTER_KEEP = "We talked through the Lisbon plans over coffee.";
const CHAPTER = `${CHAPTER_WORDS} ${CHAPTER_KEEP} ${"The rest of the hour went to hotels and trains. ".repeat(6)}`;
const SUMMARY = "Planned the Lisbon trip and the hotels.";
/** The memory's own words: never in a place or a line once it is deleted. */
const WORD = "vrelnox";

let root: string;
let dir: string;
let priorEnv: string | undefined;
const closers: (() => void | Promise<void>)[] = [];

beforeEach(() => {
  priorEnv = process.env["COUNTERPARTS_REQUIRE_EXPLICIT_DIR"];
  process.env["COUNTERPARTS_REQUIRE_EXPLICIT_DIR"] = "1";
  root = mkdtempSync(join(tmpdir(), "counterparts-del2-"));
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

/** claude.ai's server as hosted opens it (one per store, every chat through it), or Claude Code's. */
function server(host: "claude.ai" | "local", clock?: () => number): McpServer {
  const s = openServer({
    dir,
    env: {},
    ...(clock === undefined ? {} : { now: clock, storeNow: clock }),
    ...(host === "claude.ai" ? { host: CLAUDE_AI_HOST, removal: { erasedBy: "hosted" as const } } : { scope: SCOPE }),
    lifecycle: { spawner: (_plan: SpawnPlan) => ({ pid: 4242 }) },
    manifestVersion: () => null,
  });
  closers.push(() => s.counterpart.close());
  return s;
}

const sc = (r: { structuredContent: Record<string, unknown> }): Record<string, unknown> => r.structuredContent;
const text = (r: { structuredContent: Record<string, unknown>; content: { text?: string }[] }): string =>
  `${JSON.stringify(r.structuredContent)}\n${r.content.map((c) => c.text ?? "").join("\n")}`;

/** A recall answer's own words, without the held-for-removal notice (which names a deleted memory on purpose, for its undo). */
function answerOf(r: { structuredContent: Record<string, unknown> }): string {
  const { heldForRemoval: _held, ...rest } = r.structuredContent;
  return JSON.stringify(rest);
}

/** Chat A: two memories, and a chapter titled after one of them (with its summary). */
async function chatA(s: McpServer, session?: string): Promise<{ session: string; victim: string; keep: string; episode: string; summary: string }> {
  const sid = session ?? String(sc(await s.call("wake", {}))["session"]);
  const keep = String(sc(await s.call("remember", { session: sid, kind: "fact", text: KEEP, title: KEEP_TITLE, about: "owner" }))["id"]);
  const victim = String(sc(await s.call("remember", { session: sid, kind: "fact", text: VICTIM, title: TITLE, about: "owner" }))["id"]);
  const ch = sc(await s.call("chapter", { session: sid, title: TITLE, text: CHAPTER, summary: SUMMARY }));
  expect(ch["stored"]).toBe(true);
  const episode = String(ch["episodeId"]);
  const summary = s.counterpart.store.list({ type: "memory", source: "episode", originRef: episode })[0] as string;
  expect(s.counterpart.store.row(summary)?.title).toBe(TITLE);
  return { session: sid, victim, keep, episode, summary };
}

/** Every recall road a chat takes to the chapter: by words, by meaning, by time, by id, the handoffs handle. */
const roads = (episode: string): readonly Record<string, unknown>[] => [
  { question: "morning flights for the trip", mode: "facts" },
  { question: "morning flights for the trip", mode: "meaning" },
  { question: "where did we leave off", mode: "facts" },
  { ids: [episode] },
  { handle: "handoffs" },
];

/** A new chat's wake, after a boundary composed the bundle. */
async function wakeOf(s: McpServer): Promise<string> {
  s.counterpart.rebrief({ budgetBytes: CEILING, at: s.counterpart.store.today() });
  return text(await s.call("wake", {}));
}

describe("claude.ai: delete_memory reaches the listing", () => {
  test("the chapter's title goes at once, its sentence is told, left out of the wake and recall, and offered for a cut; undo puts the title back", async () => {
    const s = server("claude.ai");
    const a = await chatA(s);
    // NOT VACUOUS: the next chat's wake lists the chat by the chapter's title and its sentence.
    const before = await wakeOf(s);
    expect(before).toContain(`"${TITLE}" (${a.episode}). ${CHAPTER_WORDS}`);

    // Chat B: every recall road shows it before the delete; then shown, then deleted.
    const b = String(sc(await s.call("wake", {}))["session"]);
    for (const args of roads(a.episode)) expect(answerOf(await s.call("recall", { session: b, ...args }))).toContain(WORD);
    await s.call("recall", { session: b, ids: [a.victim] });
    const del = await s.call("delete_memory", { session: b, id: a.victim });
    expect(del.isError ?? false).toBe(false);
    const note = String(sc(del)["note"]);
    expect(note).toContain("Its title is also off one chapter and one chapter summary named after it.");
    expect(note).toContain(SHOWN_BEFORE_NOTE);
    expect(note).toContain(`It's also mentioned in one journal chapter (${a.episode}`);
    expect(note).toContain('Say "remove it now" to cut them at once.');
    // Places only: past its own "Deleted: …", the answer never says the memory's words.
    expect(note.replace(/^Deleted: "[^"]*"\./, "")).not.toContain(WORD);
    expect(sc(del)["titlesCut"]).toEqual({ chapters: 1, summaries: 1 });
    expect((sc(del)["alsoMentioned"] as { chapters: unknown[] }).chapters).toEqual([{ chapter: a.episode, date: expect.any(String) }]);

    // Stored: the titles are off (kept in the version the cut left), the journal's sentence waits for the night.
    const store = s.counterpart.store;
    expect(store.row(a.episode)?.title ?? null).toBeNull();
    expect(store.row(a.summary)?.title ?? null).toBeNull();
    expect(store.versions(a.episode).at(-1)?.reason).toBe(TITLE_CUT_REASON);
    expect(store.readProse(a.episode).body).toContain(CHAPTER_WORDS);

    // Every road a chat takes: the wake, recall by words, by meaning, by time, by id, the handoffs handle.
    const after = await wakeOf(s);
    expect(after).not.toContain(WORD);
    // Listed by its id alone, never by its first words.
    expect(after).toContain(`"untitled chapter" (${a.episode})`);
    expect(after).toContain(KEEP);
    for (const args of roads(a.episode)) {
      const r = answerOf(await s.call("recall", { session: b, ...args }));
      expect(r).not.toContain(WORD);
      // The chapter is still there to be found, without the sentence.
      if (args["mode"] !== "meaning") expect(r).toContain(a.episode);
    }

    // Undo: the memory, and the titles the delete took, come back; the sentence is in the wake again.
    const u = await s.call("delete_memory", { session: b, id: a.victim, undo: true });
    expect(String(sc(u)["note"])).toContain("Its title is back on what was named after it.");
    expect(store.row(a.episode)?.title).toBe(TITLE);
    expect(store.row(a.summary)?.title).toBe(TITLE);
    const back = await wakeOf(s);
    expect(back).toContain(`"${TITLE}" (${a.episode})`);
    expect(back).toContain(CHAPTER_WORDS);
  });

  test("remove it now: the journal's sentence is cut from the stored text; undo brings the titles back, not the cut", async () => {
    const s = server("claude.ai");
    const a = await chatA(s);
    const b = String(sc(await s.call("wake", {}))["session"]);
    await s.call("recall", { session: b, ids: [a.victim] });
    const del = await s.call("delete_memory", { session: b, id: a.victim, now: true });
    expect(String(sc(del)["note"])).toContain("It was also mentioned in one journal chapter");
    const body = s.counterpart.store.readProse(a.episode).body;
    expect(body).not.toContain(WORD);
    expect(body).toContain(CHAPTER_KEEP);
    // The chapter heading stays: the address (`epi_…#1`) still names its chapter.
    expect(body).toMatch(/^## /m);
    const u = await s.call("delete_memory", { session: b, id: a.victim, undo: true });
    const note = String(sc(u)["note"]);
    expect(note).toContain("Its title is back on what was named after it.");
    expect(note).toContain("isn't put back");
    expect(s.counterpart.store.row(a.episode)?.title).toBe(TITLE);
    expect(s.counterpart.store.readProse(a.episode).body).not.toContain(WORD);
  });

  test("a chat that wrote no chapter: its line names the memory before the delete and not after, and the answer cuts no title", async () => {
    const s = server("claude.ai");
    const sid = String(sc(await s.call("wake", {}))["session"]);
    await s.call("remember", { session: sid, kind: "fact", text: KEEP, title: KEEP_TITLE, about: "owner" });
    const victim = String(sc(await s.call("remember", { session: sid, kind: "fact", text: VICTIM, title: TITLE, about: "owner" }))["id"]);
    const before = await wakeOf(s);
    expect(before).toContain(`no chapter — "${TITLE} …" (${victim})`);
    const b = String(sc(await s.call("wake", {}))["session"]);
    await s.call("recall", { session: b, ids: [victim] });
    const del = await s.call("delete_memory", { session: b, id: victim });
    expect(sc(del)["titlesCut"]).toBeUndefined();
    // The line this chat read named it; the answer says that line is from before, and the next wake's is clean.
    expect(String(sc(del)["note"])).toContain(SHOWN_BEFORE_NOTE);
    expect(await wakeOf(s)).not.toContain(WORD);
  });

  test("a chapter written days ago keeps when it was written, through the cut, the undo and a remove-now", async () => {
    let at = Date.now() - 3 * DAY_MS;
    const s = server("claude.ai", () => at);
    const a = await chatA(s);
    const written = s.counterpart.store.row(a.episode)?.updated_at;
    expect(typeof written).toBe("number");
    at = Date.now();
    const b = String(sc(await s.call("wake", {}))["session"]);
    await s.call("recall", { session: b, ids: [a.victim] });
    await s.call("delete_memory", { session: b, id: a.victim });
    expect(s.counterpart.store.row(a.episode)?.title ?? null).toBeNull();
    expect(s.counterpart.store.row(a.episode)?.updated_at).toBe(written);
    await s.call("delete_memory", { session: b, id: a.victim, now: true });
    expect(s.counterpart.store.readProse(a.episode).body).not.toContain(WORD);
    expect(s.counterpart.store.row(a.episode)?.updated_at).toBe(written);
    await s.call("delete_memory", { session: b, id: a.victim, undo: true });
    expect(s.counterpart.store.row(a.episode)?.title).toBe(TITLE);
    expect(s.counterpart.store.row(a.episode)?.updated_at).toBe(written);
  });

  test("a chapter whose first sentence says it in other words is listed by its id alone after the cut, through a plain wake (no publish after the delete)", async () => {
    const s = server("claude.ai");
    const sid = String(sc(await s.call("wake", {}))["session"]);
    const victim = String(sc(await s.call("remember", { session: sid, kind: "fact", text: VICTIM, title: TITLE, about: "owner" }))["id"]);
    const PARAPHRASE = "Sam likes to fly out early in the day, before the crowds.";
    const ch = sc(await s.call("chapter", { session: sid, title: TITLE, text: `${PARAPHRASE} ${"We talked about hotels and trains for the week. ".repeat(6)}` }));
    const episode = String(ch["episodeId"]);
    // Published once, as a boundary does; never again by the test.
    const before = await wakeOf(s);
    expect(before).toContain(`"${TITLE}" (${episode}). ${PARAPHRASE}`);
    const b = String(sc(await s.call("wake", {}))["session"]);
    await s.call("recall", { session: b, ids: [victim] });
    const del = await s.call("delete_memory", { session: b, id: victim });
    // The paraphrase is no quote: nothing tells it, and it is not cut.
    expect((sc(del)["alsoMentioned"] as { chapters?: unknown[] } | undefined)?.chapters ?? []).toEqual([]);
    const plain = text(await s.call("wake", {}));
    expect(plain).toContain(`"untitled chapter" (${episode})`);
    expect(plain).not.toContain(WORD);
    expect(plain).not.toContain("fly out early");
    expect(plain).not.toContain(TITLE);
  });

  test("deleting a chapter's summary cuts no titles: its title is the episode's", async () => {
    const s = server("claude.ai");
    const a = await chatA(s);
    const b = String(sc(await s.call("wake", {}))["session"]);
    await s.call("recall", { session: b, ids: [a.summary] });
    const del = await s.call("delete_memory", { session: b, id: a.summary });
    expect(sc(del)["ok"]).toBe(true);
    expect(sc(del)["titlesCut"]).toBeUndefined();
    expect(s.counterpart.store.row(a.episode)?.title).toBe(TITLE);
  });

  test("a memory with no title of its own cuts no titles", async () => {
    const s = server("claude.ai");
    const sid = String(sc(await s.call("wake", {}))["session"]);
    const untitledText = "Sam keeps a spare charger in the blue bag";
    const victim = String(sc(await s.call("remember", { session: sid, kind: "fact", text: untitledText }))["id"]);
    expect((s.counterpart.store.row(victim)?.title ?? "").length).toBe(0);
    const ch = sc(await s.call("chapter", { session: sid, title: untitledText, text: `We packed. ${"The bags went by the door for the morning. ".repeat(6)}` }));
    await s.call("recall", { session: sid, ids: [victim] });
    const del = await s.call("delete_memory", { session: sid, id: victim });
    expect(sc(del)["titlesCut"]).toBeUndefined();
    expect(s.counterpart.store.row(String(ch["episodeId"]))?.title).toBe(untitledText);
  });

  test("a chapter not named after it keeps its title", async () => {
    const s = server("claude.ai");
    const sid = String(sc(await s.call("wake", {}))["session"]);
    const victim = String(sc(await s.call("remember", { session: sid, kind: "fact", text: VICTIM, title: TITLE }))["id"]);
    const ch = sc(await s.call("chapter", { session: sid, title: "Planning the Lisbon week", text: `${CHAPTER_KEEP} ${"We sorted out trains and hotels for the week. ".repeat(6)}` }));
    await s.call("recall", { session: sid, ids: [victim] });
    const del = await s.call("delete_memory", { session: sid, id: victim });
    expect(sc(del)["titlesCut"]).toBeUndefined();
    expect(s.counterpart.store.row(String(ch["episodeId"]))?.title).toBe("Planning the Lisbon week");
  });
});

describe("Claude Code: remember's remove reaches the listing too", () => {
  test("the title goes at once and comes back on undo", async () => {
    const s = server("local");
    const session = String(sc(await s.call("wake", {}))["session"] ?? "s-del2");
    const victim = String(sc(await s.call("remember", { session, kind: "fact", text: VICTIM, title: TITLE }))["id"]);
    const ep = s.counterpart.appendEpisode(session, CHAPTER, { title: `${TITLE}, and the hotels`, scope: SCOPE, summary: SUMMARY });
    const episode = ep.episodeId as string;
    await s.call("recall", { session, ids: [victim] });
    const r = sc(await s.call("remember", { session, remove: { id: victim } }))["remove"] as Record<string, unknown>;
    expect(r["ok"]).toBe(true);
    expect(String(r["note"])).toContain("Its title is also off one chapter and one chapter summary named after it");
    expect(s.counterpart.store.row(episode)?.title ?? null).toBeNull();
    const u = sc(await s.call("remember", { session, remove: { id: victim, undo: true } }))["remove"] as Record<string, unknown>;
    expect(u["ok"]).toBe(true);
    expect(s.counterpart.store.row(episode)?.title).toBe(`${TITLE}, and the hotels`);
  });
});

describe("what counts as quoting a title", () => {
  test("exact or near-exact only", () => {
    expect(titleQuotes("Prefers morning flights", "Prefers morning flights")).toBe(true);
    expect(titleQuotes("prefers  morning-flights!", "Prefers morning flights")).toBe(true);
    expect(titleQuotes("Prefer morning flight, again", "Prefers morning flights")).toBe(true);
    expect(titleQuotes("Lisbon trip and more", "Lisbon trip")).toBe(false);
    expect(titleQuotes("Prefers morning flights — chapter 2", "Prefers morning flights")).toBe(true);
    expect(titleQuotes("Sam's Lisbon trip", "Lisbon trip in May")).toBe(false);
    expect(titleQuotes("Morning flights", "Prefers morning flights over late ones")).toBe(false);
    expect(titleQuotes("Prefers morning flights over late", "Prefers morning flights over late ones")).toBe(true);
    expect(titleQuotes("Prefers morning flights", "Prefers morning flights over late ones")).toBe(false);
    expect(titleQuotes("Studio afternoon", "Mira's zqkiln glaze")).toBe(false);
    expect(titleQuotes(null, "Prefers morning flights")).toBe(false);
  });
});
