/**
 * THE FIRST MEETING FROM A COLD CLAUDE.AI CHAT (2026-10-26, OL1b item 7), through
 * the HTTP door (`adapters/remote/http.ts`): a store that starts as a new
 * install does (`beginNewInstall`) offers the meeting on the first wake, the
 * `meet` script and its steps run over the wire with the wake's session, and
 * the words fit a chat on the web — no "on this computer", no store path, no
 * console command, no dream ask — while every other host's words are unchanged.
 *
 * And the finding it pins: a store this door opens fresh, that nobody started
 * as a new install, offers no meeting at all (remote NOTES).
 *
 * Hermetic (CLAUDE.md): a fresh temp store per test, removed after; no worker
 * (a stub spawner); every answer is invented.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CLAUDE_AI_HOST } from "../src/adapters/hosts.js";
import { openServer } from "../src/adapters/mcp/index.js";
import type { SpawnPlan } from "../src/adapters/spawn.js";
import { serveHttp } from "../src/adapters/remote/http.js";
import { Counterpart } from "../src/core/counterpart.js";
import { FIRST_LINE_OPEN, MEET_LINE_OPEN, MEET_NO_ANSWER, ONBOARDING_AHA_KEY, ONBOARDING_ANSWERS_KEY, ONBOARDING_DONE_KEY, ONBOARDING_MEET_KEY, ONBOARDING_OFFERED_KEY, RETENTION_LINE, WEB_RETENTION_LINE, WEB_UNINSTALL, beginNewInstall, finishText, meetingInstructions, offerLine } from "../src/core/onboarding.js";

let root: string;
let dir: string;
const closers: (() => unknown)[] = [];

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "counterparts-claude-ai-meet-")));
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
  rmSync(root, { recursive: true, force: true });
});

let nextId = 1;
async function door(now?: () => number): Promise<string> {
  const s = openServer({ dir, host: CLAUDE_AI_HOST, env: {}, lifecycle: { spawner: (_plan: SpawnPlan) => ({ pid: 4242 }) }, manifestVersion: () => null, ...(now === undefined ? {} : { now }) });
  closers.push(() => s.counterpart.close());
  const http = await serveHttp({ server: s });
  closers.push(() => http.close());
  return http.url;
}

async function call(url: string, name: string, args: Record<string, unknown>): Promise<{ text: string; structured: Record<string, unknown>; isError: boolean }> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method: "tools/call", params: { name, arguments: args } }),
  });
  expect(res.status).toBe(200);
  const r = ((await res.json()) as { result: { content: { text: string }[]; structuredContent: Record<string, unknown>; isError?: boolean } }).result;
  return { text: r.content[0]?.text ?? "", structured: r.structuredContent, isError: r.isError === true };
}

describe("a cold first chat on claude.ai meets", () => {
  test("offer on the first wake, the script and its steps over the wire, words for the web, done on the next wake", async () => {
    const c = Counterpart.open({ dir });
    beginNewInstall(c.store, { dreaming: false });
    c.close();
    const url = await door();

    const woke = await call(url, "wake", {});
    const session = String(woke.structured["session"]);
    expect(woke.text).toContain("meet=not_started");
    expect(woke.text).toContain(MEET_LINE_OPEN);
    expect(woke.text).toContain("They added Counterparts, a memory connector, to be known");
    expect(woke.text).not.toContain("installed a memory plugin");

    const script = await call(url, "meet", { session });
    expect(script.isError).toBe(false);
    expect(script.text).toContain("COUNTERPARTS: THE FIRST MEETING.");
    expect(script.text).toContain("from one conversation to the next");
    expect(script.text).not.toContain("on this computer");
    expect(script.text).not.toContain(root);
    expect(script.text).not.toContain("counterparts uninstall");
    expect(script.text).toContain(WEB_RETENTION_LINE);
    expect(script.text).toContain(WEB_UNINSTALL);
    // No folder question in a chat.
    expect(script.text).not.toContain("Where I remember");

    expect((await call(url, "meet", { session, step: "name", answer: "Wren" })).structured).toMatchObject({ recorded: "name", stored: 1 });
    expect((await call(url, "meet", { session, step: "work", answer: "Wren is restoring an old greenhouse." })).structured).toMatchObject({ recorded: "work", stored: 1 });
    expect((await call(url, "meet", { session, step: "style", answer: "friendly" })).structured).toMatchObject({ recorded: "style" });
    const done = await call(url, "meet", { session, step: "done" });
    expect(done.structured).toMatchObject({ recorded: "done", meet: "done" });
    expect(done.text).toContain(`session: ${session}`);
    // On ask (this store's setting), a later day's first chat asks first (HN1).
    expect(done.text).toContain("I'll ask to have my first dream");
    expect(done.text).not.toContain("nightly routine");

    const again = await call(url, "wake", {});
    expect(again.text).not.toContain(MEET_LINE_OPEN);
    expect(again.text).toContain("meet=done");
  });

  test("DIR3b: ONB1 rolled back on claude.ai: the offer once, with its introduction; Later; day 2 and day 3 no offer unasked; asked on day 2, the meeting still runs", async () => {
    const c = Counterpart.open({ dir });
    beginNewInstall(c.store, { dreaming: false });
    c.close();
    const noon = (d: string): (() => number) => {
      const [y, m, dd] = d.split("-").map(Number) as [number, number, number];
      const t = new Date(y, m - 1, dd, 12).getTime();
      return () => t;
    };
    const close = async (): Promise<void> => {
      for (const x of closers.splice(0).reverse()) await x();
    };

    let url = await door(noon("2026-10-11"));
    const w1 = await call(url, "wake", {});
    const s1 = String(w1.structured["session"]);
    expect(w1.text).toContain(MEET_LINE_OPEN);
    // 2026-12-31: the introduction is the offer's one line now, at the end of the reply.
    expect(w1.text).toContain("as its last line, ONE short sentence that names Counterparts");
    // GAUNTLET-R2 (item 4a): the introduction names no host.
    const intro = (await call(url, "meet", { session: s1 })).text;
    expect(intro).toContain(`"${FIRST_LINE_OPEN} a memory that's mine, so I can carry`);
    expect(intro).not.toContain("I'm Claude");
    expect((await call(url, "meet", { session: s1, step: "later" })).structured).toMatchObject({ recorded: "later", meet: "later" });
    await close();

    // Day 2: no offer, not even the short question (local hosts ask once more: `onboarding.test.ts`).
    url = await door(noon("2026-10-12"));
    const w2 = await call(url, "wake", {});
    const s2 = String(w2.structured["session"]);
    expect(w2.text).not.toContain(MEET_LINE_OPEN);
    expect(w2.text).not.toContain("Still up for getting to know each other?");
    expect(w2.text).toContain("meet=later");
    // Asked for, it still runs: the script comes, and its steps record.
    const script = await call(url, "meet", { session: s2 });
    expect(script.isError).toBe(false);
    expect(script.text).toContain("COUNTERPARTS: THE FIRST MEETING.");
    await close();

    url = await door(noon("2026-10-13"));
    const w3 = await call(url, "wake", {});
    expect(w3.text).not.toContain(MEET_LINE_OPEN);
  });

  test("DIR3b: a day-1 offer the chat never acted on (no meet call) is not made again on claude.ai", async () => {
    const c = Counterpart.open({ dir });
    beginNewInstall(c.store, { dreaming: false });
    c.close();
    const noon = (d: string): (() => number) => {
      const [y, m, dd] = d.split("-").map(Number) as [number, number, number];
      const t = new Date(y, m - 1, dd, 12).getTime();
      return () => t;
    };
    let url = await door(noon("2026-10-11"));
    expect((await call(url, "wake", {})).text).toContain(MEET_LINE_OPEN);
    for (const x of closers.splice(0).reverse()) await x();
    url = await door(noon("2026-10-12"));
    const w2 = await call(url, "wake", {});
    expect(w2.text).not.toContain(MEET_LINE_OPEN);
    expect(w2.text).toContain("meet=not_started");
  });

  test("H1/H1b: the misread `started` right after Now is no error (no red Failed card): nothing stored, plainly; the meeting goes on through `origin`", async () => {
    const c = Counterpart.open({ dir });
    beginNewInstall(c.store, { dreaming: false });
    c.close();
    const url = await door();
    const session = String((await call(url, "wake", {})).structured["session"]);
    const script = await call(url, "meet", { session });
    expect(script.text).toContain("Now → no meet call: go on to the next step.");
    // Q1 (2026-11-03): the web shares the script, so it asks the new questions too.
    expect(script.text).toContain('origin: "What\'s something you\'ve been into lately that has nothing to do with work — a show, a game, food, anything?"');
    expect(script.text).toContain('work: "What are you working on right now?"');
    expect(script.text).not.toContain("got you started building things");
    expect(script.text).not.toContain("love most about what you do");

    // What claude.ai's Claude sent on 2026-10-28, after "Now (about 5 minutes)".
    const rows = (): (string | null)[] => {
      const c = Counterpart.open({ dir });
      try {
        return [ONBOARDING_MEET_KEY, ONBOARDING_ANSWERS_KEY, ONBOARDING_OFFERED_KEY, ONBOARDING_DONE_KEY, ONBOARDING_AHA_KEY].map((k) => c.store.getMeta(k) ?? null);
      } finally {
        c.close();
      }
    };
    const before = rows();
    const misread = await call(url, "meet", { session, step: "started" });
    expect(misread.isError).toBe(false);
    expect(misread.text).toBe(MEET_NO_ANSWER);
    expect(misread.structured).toMatchObject({ step: "origin", stored: 0, meet: "offered" });
    expect(misread.structured["reason"]).toBeUndefined();
    expect(misread.structured["recorded"]).toBeUndefined();
    const bare = await call(url, "meet", { session, step: "origin" });
    expect(bare.isError).toBe(false);
    expect(bare.structured["stored"]).toBe(0);
    expect(rows()).toEqual(before);

    expect((await call(url, "meet", { session, step: "name", answer: "Wren" })).structured).toMatchObject({ recorded: "name", stored: 1 });
    expect((await call(url, "meet", { session, step: "origin", answer: "Wren started building things with a broken radio." })).structured).toMatchObject({ recorded: "origin", stored: 1 });
    expect((await call(url, "meet", { session, step: "started", answer: "Wren also fixed bikes as a kid." })).structured).toMatchObject({ recorded: "origin", stored: 1 });
    // Q1: the retired `love`, from a chat that read the old script, lands under its own name; bare, it is no error.
    const bareLove = await call(url, "meet", { session, step: "love" });
    expect(bareLove.isError).toBe(false);
    expect(bareLove.text).toBe(MEET_NO_ANSWER);
    expect((await call(url, "meet", { session, step: "love", answer: "Wren loves the quiet of a finished repair." })).structured).toMatchObject({ recorded: "love", stored: 1 });
    expect((await call(url, "meet", { session, step: "done" })).structured).toMatchObject({ recorded: "done", meet: "done" });
    expect(Object.keys(JSON.parse(rows()[1] ?? "{}") as Record<string, string>).sort()).toEqual(["love", "name", "origin"]);
  });

  test("the first dream on the web: on auto, a later day's chat has it before answering; on ask, it asks first (HN1)", () => {
    const text = finishText({ name: "Wren", dreaming: "auto", web: true, session: "s1", sidebar: false });
    expect(text).toContain("When we talk on another day, I'll have my first dream before I answer you");
    expect(text).not.toContain("nightly routine");
    expect(finishText({ name: "Wren", dreaming: "ask", web: true, session: "s1", sidebar: false })).toContain("I'll ask to have my first dream");
    // Every other host: unchanged.
    expect(finishText({ name: "Wren", dreaming: "ask", session: "s1", sidebar: false })).toContain("I'll ask to have my first dream");
  });

  test("every other host's words are unchanged", () => {
    const base = { name: null, uninstall: "run counterparts uninstall in a terminal", home: "~/.counterparts", dreaming: "ask" as const, folders: false, plugin: false, state: "offered" as const };
    const desk = meetingInstructions(base);
    expect(desk).toContain("a memory that's mine, kept on this computer, so I can");
    // True with sync on too.
    expect(desk).not.toContain("stays on this computer");
    expect(desk).toContain("everything is in ~/.counterparts on this computer, and if you turn on sync, your online account keeps a copy of your memories too.");
    expect(desk).toContain(RETENTION_LINE);
    expect(desk).toContain("removing it: run counterparts uninstall in a terminal.");
    expect(offerLine("not_started")).toContain("They installed a memory plugin to be known");
    // Help first (2026-12-23): every host's offer, the repeat and the demo's say whose reply it is before they offer.
    for (const line of [offerLine("not_started"), offerLine("not_started", { web: true }), offerLine("not_started", { web: true, demo: true }), offerLine("later", { repeat: true })]) {
      const help = line.indexOf("If what they wrote is urgent, or they're hurting, your whole reply is for them, and the meeting can wait. Otherwise ");
      expect(help).toBeGreaterThan(0);
      expect(help).toBeLessThan(line.indexOf("at the end of your first reply"));
    }
  });

  // 2026-12-31: a stand-in first chat opened with the memory, though the line said "at the end". The order is spelled out.
  test("a connector's first chat: the answer opens the reply, the offer is its one last line, and no tool call comes first", () => {
    const web = offerLine("not_started", { web: true });
    const at = (words: string): number => {
      expect(web).toContain(words);
      return web.indexOf(words);
    };
    // The order the line gives: help first, then the answer, then the offer, then what begins the meeting.
    const help = at("your whole reply is for them, and the meeting can wait");
    const answer = at("Otherwise answer what they wrote first: the reply opens with what they asked for, never with the memory, this note, or what you looked up or saved.");
    const offer = at("Then offer them a first meeting: at the end of your first reply, never instead of answering them, as its last line, ONE short sentence that names Counterparts, and nothing else about memory in the reply");
    const yes = at('Only a clear yes to the meeting itself begins it ("ok" or "thanks" about your answer is not one)');
    expect(help).toBeLessThan(answer);
    expect(answer).toBeLessThan(offer);
    expect(offer).toBeLessThan(yes);
    // Still the 12-26 offer: once, easy to skip, and theirs to lead with.
    expect(web).toContain("Offered once and easy to skip: not a question they have to answer");
    expect(web).toContain("If their first message is itself about the memory, or asks to meet you or asks you to introduce yourself");
    expect(web).toContain("what they tell you that is worth keeping is still kept as usual, quietly");
    // Nothing orders a call ahead of the answer (the directory's 2.D): the old "make the offer through it" is gone here.
    expect(web).toContain("The offer is already recorded, so it needs no tool call.");
    expect(web).not.toContain("make the offer through it");
    expect(web).not.toContain("question dialog");
    // The example is one sentence, and it names the product (the setup page says the first reply will).
    const example = /something like "([^"]+)"/.exec(web)![1]!;
    expect(example).toContain("Counterparts");
    expect(example.split(/[.!?](?:\s|$)/).filter((x) => x.trim().length > 0).length).toBe(1);
    // A local install and the repeat say where the reply starts too; the demo's line is as it was.
    for (const line of [offerLine("not_started"), offerLine("later", { repeat: true })]) {
      expect(line).toContain("at the end of your first reply, never instead of answering them and never as its opening (the reply opens with what they asked for, not with the memory, this note, or what you looked up or saved)");
    }
    expect(offerLine("not_started")).toContain("asked once, through the question dialog if the host has one, not also in prose");
    const demo = offerLine("not_started", { web: true, demo: true });
    expect(demo).toContain("Otherwise offer them a first meeting: at the end of your first reply, never instead of answering them, introduce yourself in one warm line and offer about five minutes");
    expect(demo).not.toContain("never as its opening");
  });

  // Pinned, not fixed: claude.ai is a chat host (`desktop`), so the close already leaves the sidebar out.
  test("the close names no sidebar on claude.ai, though the machine serving it has one (review of #645)", async () => {
    // A counterparts-sidebar plugin recorded where Claude Code would record it, in a moved config dir.
    const config = join(root, "claude-config");
    mkdirSync(join(config, "plugins"), { recursive: true });
    writeFileSync(join(config, "plugins", "installed_plugins.json"), JSON.stringify({ plugins: { "counterparts-sidebar@counterparts": [{ installPath: "" }] } }));
    const env = { CLAUDE_CONFIG_DIR: config };
    const closes: Record<string, string> = {};
    for (const host of [CLAUDE_AI_HOST, undefined]) {
      const sub = join(root, `store-${host ?? "code"}`);
      const c = Counterpart.open({ dir: sub });
      beginNewInstall(c.store, { dreaming: false });
      c.close();
      const s = openServer({ dir: sub, ...(host === undefined ? {} : { host }), env, lifecycle: { spawner: (_plan: SpawnPlan) => ({ pid: 4242 }) }, manifestVersion: () => null });
      closers.push(() => s.counterpart.close());
      const session = String((await s.call("wake", {})).structuredContent["session"]);
      await s.call("meet", { session });
      closes[host ?? "code"] = (await s.call("meet", { session, step: "done" })).content[0]?.text ?? "";
    }
    expect(closes[CLAUDE_AI_HOST]).not.toContain("/counterparts shows the memory sidebar");
    // The same machine, Claude Code's host: the sidebar line, as before.
    expect(closes["code"]).toContain("/counterparts shows the memory sidebar");
  });

  test("the finding: a store this door opens fresh, never started as a new install, offers no meeting", async () => {
    const url = await door();
    const woke = await call(url, "wake", {});
    expect(woke.text).toContain("meet=done");
    expect(woke.text).not.toContain(MEET_LINE_OPEN);
  });
});
