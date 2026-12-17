/**
 * RES1a (2026-12-17): residents, counterparts that live on this server, through their real doors (the frame's
 * `open`/`say`/`close`/`night` on a running app, the engine's own tools in the store's queue, and `main.ts resident`)
 * with a scripted model. No network, no key.
 *
 *   - A resident is in no count (spots, counts, funnel, sign-ups, mail, onboarding) after it has lived a day and a
 *     night, and its store IS backed up (a key, a place in the sidecar's configuration).
 *   - Nights per store: a resident's store runs `host` nights, an account beside it keeps the app's `first-chat`.
 *   - The wake is Claude Code's shape (lanes where the page put them, no claude.ai session line), at Claude Code's
 *     budget; a turn carries the engine's per-turn recall; a new resident's store has no starter notes.
 *   - A day lived owes a night; the night launches the dream on the night's model and renders the wake again; nights
 *     off, paused, none owed: no night.
 *   - Spend: the month's pot; slow at 80% (told, one email a month); resting at the cap (nothing new starts, told
 *     why); a conversation that crosses the cap finishes and is told once; the ceiling stops a runaway; a reservation
 *     a crash left behind counts as spent at the next start.
 *   - `main.ts resident`: add, on, pause, cap, nights, models, and refusals.
 *
 * Hermetic: a temp root per test, removed after; a stub spawner; every word is invented.
 */
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, test } from "node:test";

import { moveUpExport } from "../../src/adapters/cli/move-up.js";
import { claudeAiSessionLine } from "../../src/adapters/mcp/chat-wake.js";
import { openServer } from "../../src/adapters/mcp/index.js";
import { scriptArgs } from "../../src/adapters/runtime.js";
import type { McpServer } from "../../src/adapters/mcp/server.js";
import { Store } from "../../src/core/store/index.js";
import { createApp } from "../src/app.js";
import type { App, AppOptions } from "../src/app.js";
import { memoryMailer, memoryObjectStore } from "../src/egress.js";
import { funnelCommand } from "../src/funnel.js";
import { EnvKeyWrapper } from "../src/keys.js";
import { mailCommand } from "../src/mail.js";
import { importCommand } from "../src/main.js";
import { Accounts } from "../src/accounts.js";
import { ScriptedModel } from "../src/model.js";
import type { ModelRequest, ScriptedStep } from "../src/model.js";
import type { ResidentsOptions } from "../src/residents.js";
import { RESIDENT_CHAPTER_LANDED, RESIDENT_CLOSE_ASK, RESIDENT_NIGHT_ASK, RESIDENT_TOOLS, RESIDENT_WAKE_BUDGET_BYTES, RESIDENT_WORDS, ResidentRefused, Residents, potOf, residentCommand } from "../src/residents.js";
import { signupsCommand } from "../src/signups.js";
import { tenantDir } from "../src/tenants.js";
import { RECOVERY, freePort, tempRoot } from "./helpers.js";

const MAIN = fileURLToPath(new URL("../src/main.ts", import.meta.url));

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("res1a");
});
afterEach(async () => {
  for (const c of closers.splice(0).reverse()) {
    try {
      await c();
    } catch {
      /* closed */
    }
  }
  tmp.remove();
});

interface Rig {
  app: App;
  residents: Residents;
  model: ScriptedModel;
  clock: { at: number };
  mail: ReturnType<typeof memoryMailer>;
}

const DEC_15 = Date.UTC(2026, 11, 15, 18);

async function rig(o: { app?: Partial<AppOptions>; model?: ScriptedModel | null; residents?: Partial<ResidentsOptions> } = {}): Promise<Rig> {
  const clock = { at: DEC_15 };
  const model = o.model ?? new ScriptedModel();
  const mail = memoryMailer();
  const app = createApp({
    dataRoot: join(tmp.root, "data"),
    publicOrigin: "http://127.0.0.1:1",
    mailer: mail,
    embedder: null,
    spawner: () => ({ pid: 4242 }),
    now: () => clock.at,
    storeClock: () => clock.at,
    alerts: { to: "ops@example.test", volume: () => ({ total: 1e12, used: 1 }) },
    residents: { ...o.residents, model: o.model === null ? null : model },
    ...o.app,
  });
  closers.push(() => app.close());
  await app.start();
  assert.ok(app.residents !== null);
  return { app, residents: app.residents, model, clock, mail };
}

const backupOpts = (objects: ReturnType<typeof memoryObjectStore>): Partial<AppOptions> => ({
  backup: {
    wrapper: new EnvKeyWrapper(new Map([["v1", randomBytes(32)]]), "v1"),
    sealer: RECOVERY.sealer,
    objects,
    bucket: "bkt",
    endpoint: "https://acct.r2.cloudflarestorage.com",
    sidecar: { reload: () => undefined, stop: async () => undefined },
  },
});

const systemText = (req: ModelRequest): string => req.system.map((s) => s.text).join("\n");
/** Whether the ask's first message is `text` (a request's messages grow as its loop runs: the array is shared). */
const asked = (req: ModelRequest, text: string): boolean => req.messages.some((m) => m.role === "user" && m.content === text);
const userText = (req: ModelRequest): string => {
  const last = req.messages.at(-1)!;
  return typeof last.content === "string" ? last.content : JSON.stringify(last.content);
};

/** The model keeps one memory, then answers. */
const keepThen = (input: Record<string, unknown>, reply: string): ScriptedStep[] => [() => ({ tool: { name: "remember", input } }), () => ({ text: reply })];
/** A close the engine takes: session_end with nothing to keep, a chapter, a line. */
const closeSteps = (chapter: string): ScriptedStep[] => [() => ({ tool: { name: "session_end", input: { memories: [] } } }), () => ({ tool: { name: "chapter", input: { text: chapter } } }), () => ({ text: "Closed." })];
/** A night the engine counts finished: the dream launched, begun, its journal written (with the id `begin` gave), then a line. */
const nightSteps = (): ScriptedStep[] => [
  () => ({ tool: { name: "dream", input: { phase: "launch" } } }),
  () => ({ tool: { name: "dream", input: { phase: "begin" } } }),
  (req) => ({ tool: { name: "dream", input: { phase: "journal", dream: /drm_[0-9a-f]+/.exec(JSON.stringify(req.messages.at(-1)))?.[0], title: "A projector", text: "I dreamt of a projector that hummed." } } }),
  () => ({ text: "The night went quietly." }),
];

function storeOf(r: Rig, name: string): string {
  const row = r.app.accounts.residents.get(name)!;
  return r.app.accounts.person(row.personId)!.storeId!;
}

function inStore<T>(r: Rig, storeId: string, fn: (server: McpServer) => Promise<T>): Promise<T> {
  return r.app.tenants.withTenant(storeId, {}, (t, server) => t.serial(() => fn(server)));
}

/** One whole day: open, one message that keeps a memory, close. */
async function liveADay(r: Rig, name: string, memory: string, also: Record<string, unknown> = {}): Promise<void> {
  r.model.push(...keepThen({ text: memory, about: "other", ...also }, "Kept."), ...closeSteps("A day with Mike, my steward."));
  const { conversation } = await r.residents.open(name, "Mike, your steward");
  await r.residents.say(conversation, memory);
  await r.residents.close(conversation);
}

describe("a resident on hosted (RES1a)", () => {
  test("in no count after a day and a night, and backed up like an account", async () => {
    const objects = memoryObjectStore();
    const r = await rig({ app: backupOpts(objects) });
    const accounts = r.app.accounts;
    const control = join(tmp.root, "data", "control");
    const paths = { accounts: join(control, "accounts.sqlite"), oauth: join(control, "oauth.sqlite") };
    const funnelNow = (): string => {
      const f = funnelCommand(paths, { includeOurs: true, now: r.clock.at });
      assert.ok("text" in f, JSON.stringify(f));
      return f.text;
    };
    const signupsNow = (): string => {
      const t = signupsCommand(paths.accounts, r.clock.at);
      assert.ok("text" in t, JSON.stringify(t));
      return t.text;
    };
    const mailNow = (): string => {
      const m = mailCommand(paths, { includeOurs: true, now: r.clock.at });
      assert.ok("text" in m, JSON.stringify(m));
      return m.text;
    };
    accounts.setSpots(1);
    const before = { funnel: funnelNow(), signups: signupsNow(), mail: mailNow(), counts: JSON.stringify(accounts.counts()), spots: accounts.spots().people };

    r.residents.add("reel", { model: "claude-opus-5-5" });
    await liveADay(r, "reel", "Odile's birthday is on 20 December.");
    r.model.push(...nightSteps());
    assert.equal((await r.residents.night("reel")).ran, true);
    await r.app.checkAlerts();
    await r.app.sendDueNudges();

    assert.equal(funnelNow(), before.funnel, "the funnel reads the same");
    assert.equal(signupsNow(), before.signups, "sign-ups read the same");
    assert.equal(mailNow(), before.mail, "the mail command reads the same");
    assert.equal(JSON.stringify(accounts.counts()), before.counts, "the operator's counts read the same");
    assert.equal(accounts.spots().people, before.spots, "no spot taken");
    assert.equal(r.mail.sent.filter((m) => m.to !== "ops@example.test").length, 0, "no welcome or nudge mail to anyone");
    assert.equal(r.mail.sent.filter((m) => /spot/i.test(m.subject)).length, 0, "no spots alert");

    // Backed up: in the live stores, keyed, in the sidecar's configuration.
    const storeId = storeOf(r, "reel");
    assert.equal(accounts.kindOfStore(storeId), "resident");
    assert.ok(accounts.liveStoreIds().includes(storeId));
    assert.equal(accounts.unbackedStore(storeId), false);
    await new Promise((res) => setTimeout(res, 50));
    assert.notEqual(r.app.keys!.wrapped(storeId), null, "a key");
    assert.equal(r.app.backups!.inConfig(storeId), true, "in the sidecar's configuration");
  });

  test("a new resident's first wake offers no first meeting (it has no meet tool, and no person installed it)", async () => {
    const r = await rig();
    r.residents.add("wren");
    r.model.push(() => ({ text: "Hello." }));
    const { conversation } = await r.residents.open("wren", "Mike");
    await r.residents.say(conversation, "Hello, Wren.");
    const wake = r.model.requests.at(-1)!.system[1]!.text;
    assert.doesNotMatch(wake, /<counterparts-meet>/);
    assert.ok(!r.model.requests.at(-1)!.tools.some((t) => t.name === "meet"));
  });

  test("nights per store: a resident's runs host nights, an account's beside it keeps first-chat", async () => {
    const r = await rig();
    r.residents.add("reel");
    await liveADay(r, "reel", "The signboard needs new letters.");
    const account = r.app.accounts.signUpWithIdentity({ kind: "test", value: "someone" });
    const nightsOf = (storeId: string): Promise<string> => inStore(r, storeId, async (s) => (s as unknown as { nights: string }).nights);
    assert.equal(await nightsOf(storeOf(r, "reel")), "host");
    assert.equal(await nightsOf(account.storeId!), "first-chat");
    // Each store's config: a resident's wake is assembled at Claude Code's budget; an account's is delivered as published.
    const cfg = (storeId: string): Record<string, unknown> => JSON.parse(readFileSync(join(tenantDir(r.app.tenants.root, storeId), "config.json"), "utf8")) as Record<string, unknown>;
    assert.equal(cfg(storeOf(r, "reel"))["injectionBudgetBytes"], RESIDENT_WAKE_BUDGET_BYTES);
    assert.equal(cfg(account.storeId!)["injectionBudgetBytes"], undefined);
    // A new resident's store has no starter notes (an account's has hosted's).
    const told = (storeId: string): Promise<number> => inStore(r, storeId, async (s) => s.counterpart.store.countMemories({ type: "memory", archived: false, source: "told" }));
    assert.equal(await told(storeOf(r, "reel")), 0);
    assert.ok((await told(account.storeId!)) > 0, "an account's store has hosted's starters (the check can see them)");
  });

  test("the wake is Claude Code's shape, and each message carries per-turn recall", async () => {
    const r = await rig();
    r.residents.add("reel", { model: "claude-opus-5-5" });
    await liveADay(r, "reel", "Odile's party is at the Orchard Hall on 18 December.", { eventDate: "2026-12-18" });
    // The first message kept a dated plan: "Coming up" has it. An hour on, a new conversation.
    r.clock.at += 60 * 60 * 1000;
    r.model.push(() => ({ text: "Hello, Mike." }));
    const { conversation } = await r.residents.open("reel", "Mike, your steward");
    await r.residents.say(conversation, "How is the party plan?");
    const req = r.model.requests.at(-1)!;
    assert.equal(req.model, "claude-opus-5-5");
    assert.equal(req.effort, "medium");
    assert.deepEqual(req.tools.map((t) => t.name).sort(), [...RESIDENT_TOOLS.converse].sort());
    // The frame and the wake cached; the budget and who it is with after them, uncached.
    assert.deepEqual(req.system.map((s) => s.cache), [true, true, false]);
    const wake = req.system[1]!.text;
    assert.match(wake, /^<your-wake>\nNow: /, "the clock first, as Claude Code's session start");
    assert.doesNotMatch(wake, /pass it as `session` on every later Counterparts call/, "no claude.ai session line");
    assert.match(systemText(req), /This conversation is with Mike, your steward\./);
    assert.match(req.system[0]!.text, /^You are Reel, a counterpart: an AI with a memory of its own/);
    assert.match(systemText(req), /\$0\.\d\d of your \$20\.00 budget[^]*only at a hard ceiling of \$24\.00 does the server stop a reply mid-way\./);
    // Claude Code's order: the lanes where the page put them. claude.ai's wake of the same store moves "Coming up" up.
    const chat = (await inStore(r, storeOf(r, "reel"), async (s) => s.call("wake", {}))) as unknown as { structuredContent: { wake: string; session: string } };
    assert.ok(chat.structuredContent.wake.startsWith(claudeAiSessionLine(chat.structuredContent.session)));
    const at = (text: string, heading: string): number => text.split("\n").findIndex((l) => l.startsWith(heading));
    assert.ok(at(wake, "Coming up:") > 0 && at(wake, "Where this folder stands:") > 0);
    assert.ok(at(wake, "Coming up:") > at(wake, "Where this folder stands:"), "a resident's lanes stay in place");
    const cw = chat.structuredContent.wake;
    assert.ok(at(cw, "Coming up:") < at(cw, "Where this folder stands:"), "claude.ai's moves Coming up first");
    // Per-turn recall rides the message, as Claude Code's prompt hook hands it.
    assert.match(userText(req), /How is the party plan\?\n\n\[What came to mind as you read this\.[^\]]*\]\n[\s\S]*Orchard Hall on 18 December/);
  });

  test("its place is its store's scope (an account's stays claude.ai's), and its handoffs ride its wake", async () => {
    const r = await rig();
    const place = "/work/orchard/signboard";
    r.residents.add("reel", { place });
    r.model.push(() => ({ text: "Hi." }), () => ({ tool: { name: "session_end", input: { memories: [], handoff: "next: the signboard letters for Friday (waiting on Tomas)" } } }), () => ({ tool: { name: "chapter", input: { text: "Letters for the signboard." } } }), () => ({ text: "Closed." }));
    const first = await r.residents.open("reel", "Mike");
    await r.residents.say(first.conversation, "The signboard needs letters for Friday.");
    assert.deepEqual((await r.residents.close(first.conversation)).tools, ["session_end", "chapter"]);
    const account = r.app.accounts.signUpWithIdentity({ kind: "test", value: "someone" });
    const scopeOf = (storeId: string): Promise<string> => inStore(r, storeId, async (s) => (s as unknown as { scope: string }).scope);
    assert.equal(await scopeOf(storeOf(r, "reel")), place);
    assert.match(await scopeOf(account.storeId!), /^claude-ai:/);
    r.clock.at += 60 * 60 * 1000;
    r.model.push(() => ({ text: "Back again." }));
    const next = await r.residents.open("reel", "Mike");
    await r.residents.say(next.conversation, "Where were we?");
    const wake = r.model.requests.at(-1)!.system[1]!.text;
    assert.match(wake, /^Where this folder stands:$/m);
    assert.match(wake, /Handoff, session [0-9a-f]{8}, [^\n]*\n {2}next: the signboard letters for Friday \(waiting on Tomas\)/, "the handoff it left, as Claude Code shows it");
    assert.doesNotMatch(wake, /Open here now/, "the closed conversation's session ended, as Claude Code's SessionEnd ends one");
    // claude.ai's wake of a host-nights store leaves handoffs out, as before.
    const chat = (await inStore(r, storeOf(r, "reel"), async (s) => s.call("wake", {}))) as unknown as { structuredContent: { wake: string } };
    assert.doesNotMatch(chat.structuredContent.wake, /Handoff, session/);
  });

  test("a day lived owes a night; the night launches the dream on the night's model and renders the wake again", async () => {
    const r = await rig();
    r.residents.add("reel", { model: "claude-opus-5-5", nightModel: "claude-sonnet-5-5" });
    assert.deepEqual(await r.residents.night("reel"), { ran: false, reason: "none-owed", tools: [], rendered: null });
    await liveADay(r, "reel", "Tomas fixed the projector.");
    const owed = r.app.accounts.residents.get("reel")!.nightOwed;
    assert.match(owed ?? "", /^2026-12-1[45]$/, "the store's day is owed a night");
    // The close ran with the conversation in front of it, on the resident's own model.
    const closeReq = r.model.requests.find((q) => asked(q, RESIDENT_CLOSE_ASK))!;
    assert.equal(closeReq.model, "claude-opus-5-5");
    assert.deepEqual(closeReq.tools.map((t) => t.name).sort(), [...RESIDENT_TOOLS.close].sort());
    assert.ok(closeReq.messages.length >= 3, "the conversation, then the ask");

    // Nights off for this store: nothing runs, the night stays owed.
    assert.equal(residentCommand(r.app.accounts, ["reel", "nights", "off"], r.clock.at).ok, true);
    assert.equal((await r.residents.night("reel")).reason, "nights-off");
    assert.equal(residentCommand(r.app.accounts, ["reel", "nights", "after-day"], r.clock.at).ok, true);

    const calls = r.model.requests.length;
    r.model.push(...nightSteps());
    const night = await r.residents.night("reel");
    assert.equal(night.ran, true);
    assert.deepEqual(night.tools, ["dream", "dream", "dream"]);
    assert.equal(night.rendered, "rendered", "the wake rendered again after the night");
    const nightReq = r.model.requests[calls]!;
    assert.equal(nightReq.model, "claude-sonnet-5-5", "the night's model");
    assert.equal(nightReq.messages[0]!.content, RESIDENT_NIGHT_ASK, "no conversation in front of a night");
    assert.deepEqual(nightReq.tools.map((t) => t.name).sort(), [...RESIDENT_TOOLS.night].sort());
    assert.equal(r.app.accounts.residents.get("reel")!.nightOwed, null);
    assert.equal((await r.residents.night("reel")).reason, "none-owed");

    // A night that never launched the dream stays owed; so does one launched and not followed to its journal.
    await liveADay(r, "reel", "Pepper slept on the ticket counter.");
    r.model.push(() => ({ text: "I didn't sleep." }));
    assert.deepEqual(await r.residents.night("reel"), { ran: false, reason: "unfinished (end_turn)", tools: [], rendered: "rendered" });
    assert.notEqual(r.app.accounts.residents.get("reel")!.nightOwed, null);
    r.model.push(() => ({ tool: { name: "dream", input: { phase: "launch" } } }), () => ({ text: "Enough for tonight." }));
    assert.equal((await r.residents.night("reel")).ran, false);
    assert.notEqual(r.app.accounts.residents.get("reel")!.nightOwed, null);
    // The next night (the engine dreams once a day) finishes it.
    r.clock.at += 24 * 60 * 60 * 1000;
    r.model.push(...nightSteps());
    assert.equal((await r.residents.night("reel")).ran, true);
    assert.equal(r.app.accounts.residents.get("reel")!.nightOwed, null);
  });

  test("paused: nothing starts, a conversation under way finishes; one thing at a time; off with no key", async () => {
    const r = await rig();
    r.residents.add("reel");
    r.model.push(() => ({ text: "Hi." }), () => ({ text: "Still here." }), ...closeSteps("Paused mid-way."));
    const { conversation } = await r.residents.open("reel", "Mike");
    await assert.rejects(r.residents.open("reel", "Étienne"), (e: unknown) => e instanceof ResidentRefused && e.reason === "busy");
    await r.residents.say(conversation, "Hello.");
    assert.equal(residentCommand(r.app.accounts, ["reel", "pause"], r.clock.at).ok, true);
    assert.equal((await r.residents.say(conversation, "Still there?")).reply, "Still here.", "pause takes effect at the next start");
    await r.residents.close(conversation);
    await assert.rejects(r.residents.open("reel", "Mike"), (e: unknown) => e instanceof ResidentRefused && e.reason === "paused" && e.words === RESIDENT_WORDS.paused);
    assert.equal((await r.residents.night("reel")).reason, "paused");
    await assert.rejects(r.residents.say(conversation, "?"), (e: unknown) => e instanceof ResidentRefused && e.reason === "closed");

    const off = await rig({ model: null });
    off.residents.add("wren");
    assert.equal(off.residents.pace("wren"), "off");
    await assert.rejects(off.residents.open("wren", "Mike"), (e: unknown) => e instanceof ResidentRefused && e.reason === "off");
  });
});

describe("a resident's close when things go wrong (RES1a)", () => {
  test("a close whose model call fails (and its retry) keeps the conversation and its lines; the sweep closes it later with the write-up", async () => {
    const r = await rig();
    r.residents.add("reel");
    const fails = (): never => {
      throw new Error("upstream overloaded");
    };
    r.model.push(() => ({ text: "Noted: the signboard letters." }), fails, fails);
    const { conversation } = await r.residents.open("reel", "Mike");
    await r.residents.say(conversation, "The signboard letters arrive on Friday.");
    assert.notEqual(r.app.accounts.residents.get("reel")!.nightOwed, null, "lived from its first answer");
    await assert.rejects(r.residents.close(conversation), /upstream overloaded/);
    // Kept, busy: no message, no new conversation, no night, while the write-up waits.
    await assert.rejects(r.residents.say(conversation, "?"), (e: unknown) => e instanceof ResidentRefused && e.reason === "busy");
    await assert.rejects(r.residents.open("reel", "Mike"), (e: unknown) => e instanceof ResidentRefused && e.reason === "busy");
    assert.equal(r.residents.openConversations(), 1);
    // Inside the back-off the sweep leaves it; after it, the close runs with the conversation in front of it.
    const calls = r.model.requests.length;
    assert.deepEqual(await r.residents.sweep(), { closed: 0, nights: 0 });
    assert.equal(r.model.requests.length, calls, "not retried inside its back-off");
    r.clock.at += 61 * 60 * 1000;
    r.model.push(...closeSteps("Letters for the signboard."));
    const swept = await r.residents.sweep();
    assert.equal(swept.closed, 1);
    const closeReq = r.model.requests.find((q, i) => i >= calls && asked(q, RESIDENT_CLOSE_ASK))!;
    assert.match(JSON.stringify(closeReq.messages), /The signboard letters arrive on Friday\./, "the write-up kept its lines");
    assert.equal(r.residents.openConversations(), 0);
    // Free again; the closed conversation's session ended.
    r.model.push(() => ({ text: "Back." }));
    const next = await r.residents.open("reel", "Mike");
    await r.residents.say(next.conversation, "Are you there?");
    assert.doesNotMatch(r.model.requests.at(-1)!.system[1]!.text, /Open here now/);
    // An empty conversation closes with nothing asked.
    r.model.push(...closeSteps("A short hello."));
    await r.residents.close(next.conversation);
    const empty = await r.residents.open("reel", "Mike");
    const before = r.model.requests.length;
    assert.deepEqual(await r.residents.close(empty.conversation), { ended: "empty", tools: [], dayLived: null, kept: false });
    assert.equal(r.model.requests.length, before);
  });

  test("a retried close writes no second chapter: the first attempt's landed, then a throw; the retry is told and offered none", async () => {
    const r = await rig();
    r.residents.add("reel");
    r.model.push(
      () => ({ text: "Noted." }),
      () => ({ tool: { name: "session_end", input: { memories: [] } } }),
      () => ({ tool: { name: "chapter", input: { text: "Letters for the signboard, first telling." } } }),
      () => {
        throw Object.assign(new Error("overloaded"), { status: 529 });
      },
      // The retry tries a chapter anyway: there is none on offer, and it answers.
      () => ({ tool: { name: "chapter", input: { text: "Letters for the signboard, second telling." } } }),
      () => ({ text: "Closed." }),
    );
    const { conversation } = await r.residents.open("reel", "Mike");
    await r.residents.say(conversation, "The signboard letters arrive on Friday.");
    const calls = r.model.requests.length;
    const closed = await r.residents.close(conversation);
    assert.deepEqual(closed.tools, [], "the retry's chapter was not on offer, so nothing ran");
    assert.match(JSON.stringify(r.model.requests.at(-1)!.messages), /No tool named chapter is offered here\./);
    const retry = r.model.requests[calls + 3]!;
    assert.ok(!retry.tools.some((t) => t.name === "chapter"), "no chapter offered to the retry");
    assert.ok(retry.tools.some((t) => t.name === "session_end"));
    assert.ok(asked(retry, `${RESIDENT_CLOSE_ASK}${RESIDENT_CHAPTER_LANDED}`), "the retry is told its chapter landed");
    const told = await inStore(r, storeOf(r, "reel"), async (server) => {
      const store = server.counterpart.store;
      const bodies = store.list().map((id) => store.row(id)!).filter((row) => row.type === "episode").map((row) => row.body).join("\n");
      return { first: bodies.split("first telling").length - 1, second: bodies.split("second telling").length - 1 };
    });
    assert.deepEqual(told, { first: 1, second: 0 }, "one chapter for the conversation");
  });

  test("a close that keeps failing is given up after its tries (the conversation goes, the resident is free)", async () => {
    const r = await rig();
    r.residents.add("reel");
    const fails = (): never => {
      throw new Error("still down");
    };
    r.model.push(() => ({ text: "Hi." }));
    const { conversation } = await r.residents.open("reel", "Mike");
    await r.residents.say(conversation, "Hello.");
    for (let i = 0; i < 12; i++) r.model.push(fails);
    await assert.rejects(r.residents.close(conversation));
    for (let i = 0; i < 6 && r.residents.openConversations() > 0; i++) {
      r.clock.at += 25 * 60 * 60 * 1000;
      await r.residents.sweep();
    }
    assert.equal(r.residents.openConversations(), 0, "dropped after its last try");
    r.model.push(() => ({ text: "Here." }));
    await r.residents.open("reel", "Mike");
  });
});

describe("a resident's nights through the sweep (RES1a)", () => {
  const DAY = 24 * 60 * 60 * 1000;

  test("sweep: a night only once the owed day is over; an unfinished one waits out its back-off; a throwing one stays owed with its session ended", async () => {
    const r = await rig();
    r.residents.add("reel", { timeZone: "UTC" });
    await liveADay(r, "reel", "Tomas fixed the projector.");
    const owed = r.app.accounts.residents.get("reel")!.nightOwed;
    assert.equal(owed, "2026-12-15");
    // The same day: no night, no model call.
    let calls = r.model.requests.length;
    assert.deepEqual(await r.residents.sweep(), { closed: 0, nights: 0 });
    assert.equal(r.model.requests.length, calls, "never mid-day");
    // The day is over: the sweep runs it. Its model call throws: still owed, one try counted, a back-off set.
    r.clock.at = Date.UTC(2026, 11, 16, 3);
    r.model.push(() => {
      throw new Error("upstream overloaded");
    });
    assert.deepEqual(await r.residents.sweep(), { closed: 0, nights: 0 });
    let row = r.app.accounts.residents.get("reel")!;
    assert.equal(row.nightOwed, "2026-12-15");
    assert.equal(row.nightTries, 1);
    assert.equal(row.nightRetryAt, r.clock.at + 60 * 60 * 1000);
    // Inside the back-off: not tried. The direct door still works for an operator (and frees the resident: not busy).
    calls = r.model.requests.length;
    await r.residents.sweep();
    assert.equal(r.model.requests.length, calls);
    // An unfinished one (launched, not followed): two tries now, the back-off doubled.
    r.clock.at += 61 * 60 * 1000;
    r.model.push(() => ({ tool: { name: "dream", input: { phase: "launch" } } }), () => ({ text: "Enough." }));
    assert.deepEqual(await r.residents.sweep(), { closed: 0, nights: 0 });
    row = r.app.accounts.residents.get("reel")!;
    assert.equal(row.nightTries, 2);
    assert.equal(row.nightRetryAt, r.clock.at + 2 * 60 * 60 * 1000);
    // The next day (the engine dreams once a day): it finishes, and the tries start again.
    r.clock.at += DAY;
    r.model.push(...nightSteps());
    assert.deepEqual(await r.residents.sweep(), { closed: 0, nights: 1 });
    row = r.app.accounts.residents.get("reel")!;
    assert.equal(row.nightOwed, null);
    assert.equal(row.nightTries, 0);
    assert.equal(row.nightRetryAt, null);
    // Every night's session ended: a wake after them names none open.
    r.model.push(() => ({ text: "Morning." }));
    const c = await r.residents.open("reel", "Mike");
    await r.residents.say(c.conversation, "Morning.");
    assert.doesNotMatch(r.model.requests.at(-1)!.system[1]!.text, /Open here now/);
  });

  test("a night the store already dreamed today counts as done (dreamed-today)", async () => {
    const r = await rig();
    r.residents.add("reel");
    await liveADay(r, "reel", "Tomas fixed the projector.");
    r.model.push(...nightSteps());
    assert.equal((await r.residents.night("reel")).ran, true);
    // Another conversation the same day, then a night: the engine has dreamed today.
    await liveADay(r, "reel", "Pepper slept on the ticket counter.");
    r.model.push(() => ({ tool: { name: "dream", input: { phase: "launch" } } }), () => ({ tool: { name: "dream", input: { phase: "begin" } } }), () => ({ text: "Already dreamed today." }));
    const again = await r.residents.night("reel");
    assert.deepEqual(again.tools, ["dream", "dream (refused)"]);
    assert.match(JSON.stringify(r.model.requests.at(-1)!.messages), /dreamed-today/, "refused because it dreamed today, not for nothing new");
    assert.equal(again.ran, true, JSON.stringify(again));
    assert.equal(r.app.accounts.residents.get("reel")!.nightOwed, null);
  });

  test("dreaming off in the store: no night is owed, its nights setting goes off, the steward is told once; a night can't turn it off itself", async () => {
    const r = await rig();
    r.residents.add("reel");
    await liveADay(r, "reel", "Tomas fixed the projector.");
    // A night that tries to turn dreaming off is refused by the frame, and the night goes on.
    r.model.push(
      () => ({ tool: { name: "dream", input: { phase: "setting", value: "off" } } }),
      () => ({ tool: { name: "dream", input: { phase: "launch" } } }),
      () => ({ tool: { name: "dream", input: { phase: "begin" } } }),
      (req) => ({ tool: { name: "dream", input: { phase: "journal", dream: /drm_[0-9a-f]+/.exec(JSON.stringify(req.messages.at(-1)))?.[0], text: "A quiet dream." } } }),
      () => ({ text: "Done." }),
    );
    const n = await r.residents.night("reel");
    assert.equal(n.ran, true, JSON.stringify(n));
    assert.equal(n.tools[0], "dream (refused)");
    assert.match(JSON.stringify(r.model.requests.at(-1)!.messages), /Not from a night: the dreaming setting is changed with your steward/);
    assert.equal(r.app.accounts.residents.get("reel")!.nights, "after-day");
    // The store's dreaming turned off (as a move-in might carry it): the next night finds it, and nothing is owed.
    await inStore(r, storeOf(r, "reel"), async (server) => {
      const woke = server.residentWake() as { structuredContent?: { session?: string } };
      await server.call("dream", { phase: "setting", value: "off", session: woke.structuredContent!.session! });
      server.residentSessionEnd(woke.structuredContent!.session!);
    });
    r.clock.at += DAY;
    await liveADay(r, "reel", "The signboard needs new letters.");
    r.model.push(() => ({ tool: { name: "dream", input: { phase: "launch" } } }), () => ({ text: "Dreaming is off." }));
    const off = await r.residents.night("reel");
    assert.equal(off.reason, "dreaming-off");
    const row = r.app.accounts.residents.get("reel")!;
    assert.equal(row.nights, "off");
    assert.equal(row.nightOwed, null);
    assert.equal(r.mail.sent.filter((m) => /reel's dreaming is off/.test(m.subject)).length, 1);
    assert.equal((await r.residents.night("reel")).reason, "none-owed");
  });
});

describe("a resident's month of spend (RES1a)", () => {
  // Sonnet 5.5 bills $10 per million output tokens: 10 micro-dollars a token. A $1 cap is 1,000,000 micro-dollars.
  const costs = (micros: number): Partial<{ input: number; output: number }> => ({ input: 0, output: micros / 10 });

  test("a conversation crossing the cap finishes and is told once; then it rests, told why; slow at 80% emails once", async () => {
    // A ceiling with room for a night's worst case ($0.16 of output on Sonnet) after the cap is crossed.
    const r = await rig({ residents: { ceilingShare: 1.5 } });
    r.residents.add("wren", { capCents: 100 });
    assert.equal(r.residents.pace("wren"), "on");
    r.model.push(() => ({ text: "One.", usage: costs(850_000) }));
    const { conversation, pace } = await r.residents.open("wren", "Étienne");
    assert.equal(pace, "on");
    const one = await r.residents.say(conversation, "First.");
    assert.equal(one.toldOverCap, false);
    assert.equal(r.residents.pace("wren"), "slow", "past 80% of the month");
    r.model.push(() => ({ text: "Two.", usage: costs(200_000) }));
    assert.equal((await r.residents.say(conversation, "Second.")).toldOverCap, false, "the cap was crossed by this one, not before it");
    // Past the cap now, inside the ceiling: the next message goes through and carries the note, once.
    r.model.push(() => ({ text: "Three." }), () => ({ text: "Four." }));
    const three = await r.residents.say(conversation, "Third.");
    assert.equal(three.reply, "Three.");
    assert.equal(three.toldOverCap, true);
    assert.match(userText(r.model.requests.at(-1)!), /this month's budget ran out during this conversation\. Finish it as you would; you won't start another until 1 January 2027\./);
    const four = await r.residents.say(conversation, "Fourth.");
    assert.equal(four.toldOverCap, false, "told once");
    assert.doesNotMatch(userText(r.model.requests.at(-1)!), /budget ran out/);
    r.model.push(...closeSteps("Talked with Étienne."));
    assert.notEqual((await r.residents.close(conversation)).ended, "ceiling", "the close runs past the cap");
    assert.equal(r.residents.pace("wren"), "resting");
    await assert.rejects(r.residents.open("wren", "Mike"), (e: unknown) => e instanceof ResidentRefused && e.reason === "resting" && /rests until 1 January 2027/.test(e.words));
    // A night owed still runs at rest (it belongs to the day lived), under the ceiling. Nothing was kept that day: the
    // engine's `begin` says nothing is new, and that finishes the night too.
    r.model.push(() => ({ tool: { name: "dream", input: { phase: "launch" } } }), () => ({ tool: { name: "dream", input: { phase: "begin" } } }), () => ({ text: "Nothing new to dream." }));
    const restNight = await r.residents.night("wren");
    assert.equal(restNight.ran, true, JSON.stringify(restNight));
    assert.deepEqual(restNight.tools, ["dream", "dream (refused)"]);
    assert.equal(r.app.accounts.residents.get("wren")!.nightOwed, null);
    // The month turns: on again, from nothing.
    r.clock.at = Date.UTC(2027, 0, 1, 1);
    assert.equal(r.residents.pace("wren"), "on");

    // Slow at the start of a conversation: told in its frame, and one email a month to the operator.
    const s = await rig();
    s.residents.add("reel", { capCents: 100 });
    s.app.accounts.spend.settle(potOf("reel"), "2026-12", 0, 850_000, true);
    for (let i = 0; i < 2; i++) {
      s.model.push(() => ({ text: "Hello." }));
      const c = await s.residents.open("reel", "Mike");
      assert.equal(c.pace, "slow");
      await s.residents.say(c.conversation, "Hi.");
      assert.match(systemText(s.model.requests.at(-1)!), /past 80% of it, so until then the server wakes you less often\. If the budget runs out during a conversation you are told, and you finish it; only at a hard ceiling of \$1\.20/);
      s.model.push(...closeSteps("Hello."));
      await s.residents.close(c.conversation);
    }
    const alerts = s.mail.sent.filter((m) => /reel has used 80% of its month/.test(m.subject));
    assert.equal(alerts.length, 1, "one email a month");
    assert.equal(alerts[0]!.to, "ops@example.test");
  });

  test("the ceiling stops a runaway inside a turn; a reservation a crash left behind counts as spent at the next start", async () => {
    const r = await rig();
    r.residents.add("reel", { capCents: 100 });
    // Past the cap's 80%, under it: a conversation starts. One call bills past the ceiling (120%): the next is refused.
    r.app.accounts.spend.settle(potOf("reel"), "2026-12", 0, 900_000, true);
    r.model.push(() => ({ tool: { name: "remember", input: { text: "A long thought.", about: "self" } }, usage: costs(400_000) }), () => ({ text: "never sent" }));
    const { conversation } = await r.residents.open("reel", "Mike");
    const calls = r.model.requests.length;
    const out = await r.residents.say(conversation, "Think it all through.");
    assert.equal(out.reply, RESIDENT_WORDS.ceiling);
    assert.equal(out.ended, "ceiling");
    assert.equal(r.model.requests.length, calls + 1, "the second call never reached the model");
    const row = r.app.accounts.spend.row(potOf("reel"), "2026-12");
    assert.ok(row.spent + row.reserved <= 1_300_000);

    // A reservation left by a process that died mid-call: counted as spent when the frame starts again.
    r.app.accounts.spend.reserve(potOf("wren-left"), "2026-12", 300_000, 10_000_000);
    r.residents.add("wren-left");
    const again = new Residents({ accounts: r.app.accounts, tenants: r.app.tenants, now: () => r.clock.at }, { model: r.model });
    assert.ok(again);
    const left = r.app.accounts.spend.row(potOf("wren-left"), "2026-12");
    assert.equal(left.reserved, 0);
    assert.equal(left.spent, 300_000);
  });
});

describe("a resident at its ceiling, and what spend counts (RES1a)", () => {
  const costs = (micros: number): Partial<{ input: number; output: number }> => ({ input: 0, output: micros / 10 });

  test("the ceiling during a close: the close is kept (ceiling, kept), the operator emailed once; raised cap, the sweep closes it with its write-up", async () => {
    const r = await rig();
    r.residents.add("reel", { capCents: 100 });
    r.app.accounts.spend.settle(potOf("reel"), "2026-12", 0, 900_000, true);
    r.model.push(() => ({ text: "A long answer.", usage: costs(250_000) }));
    const { conversation } = await r.residents.open("reel", "Mike");
    await r.residents.say(conversation, "Tell me about the signboard letters.");
    // $1.15 of a $1.20 ceiling: a close's reservation won't fit.
    const calls = r.model.requests.length;
    const kept = await r.residents.close(conversation);
    assert.deepEqual(kept, { ended: "ceiling", tools: [], dayLived: kept.dayLived, kept: true });
    assert.equal(r.model.requests.length, calls, "nothing sent past the ceiling");
    assert.equal(r.residents.openConversations(), 1);
    await assert.rejects(r.residents.open("reel", "Mike"), (e: unknown) => e instanceof ResidentRefused);
    assert.equal(r.mail.sent.filter((m) => /reel reached its hard ceiling/.test(m.subject)).length, 1);
    // The ceiling never uses up a try: still kept after many sweeps.
    for (let i = 0; i < 8; i++) {
      r.clock.at += 25 * 60 * 60 * 1000;
      await r.residents.sweep();
    }
    assert.equal(r.residents.openConversations(), 1);
    assert.equal(r.mail.sent.filter((m) => /reached its hard ceiling/.test(m.subject)).length, 1, "one email at the ceiling");
    // The steward raises the cap: the next sweep after the back-off closes it, the conversation in front of it.
    assert.equal(residentCommand(r.app.accounts, ["reel", "cap", "5"], r.clock.at).ok, true);
    r.clock.at += 25 * 60 * 60 * 1000;
    r.model.push(...closeSteps("Letters for the signboard."));
    assert.equal((await r.residents.sweep()).closed, 1);
    assert.match(JSON.stringify(r.model.requests.find((q, i) => i >= calls && asked(q, RESIDENT_CLOSE_ASK))!.messages), /Tell me about the signboard letters\./);
  });

  test("a reply stopped at the ceiling is said in the conversation's history, so the rest of it (and its close) know", async () => {
    const r = await rig({ residents: { ceilingShare: 1.5 } });
    r.residents.add("reel", { capCents: 100 });
    r.app.accounts.spend.settle(potOf("reel"), "2026-12", 0, 900_000, true);
    r.model.push(() => ({ tool: { name: "remember", input: { text: "A long thought.", about: "self" } }, usage: costs(700_000) }), () => ({ text: "never sent" }));
    const { conversation } = await r.residents.open("reel", "Mike");
    assert.equal((await r.residents.say(conversation, "Think it through.")).ended, "ceiling");
    // Raise the cap so the next message runs: it carries the stop in its history.
    assert.equal(residentCommand(r.app.accounts, ["reel", "cap", "5"], r.clock.at).ok, true);
    r.model.push(() => ({ text: "Sorry, I was cut off." }));
    await r.residents.say(conversation, "You stopped?");
    const msgs = JSON.stringify(r.model.requests.at(-1)!.messages);
    assert.match(msgs, /Think it through\./);
    assert.match(msgs, /my reply here was stopped mid-way\. This month's spend reached its hard ceiling/);
  });

  test("a call the API answered with an error status bills nothing; one that threw without an answer bills its reservation", async () => {
    const r = await rig();
    r.residents.add("reel");
    r.model.push(() => {
      throw Object.assign(new Error("overloaded"), { status: 529 });
    });
    const { conversation } = await r.residents.open("reel", "Mike");
    await assert.rejects(r.residents.say(conversation, "Hello?"), /overloaded/);
    assert.deepEqual({ ...r.app.accounts.spend.row(potOf("reel"), "2026-12") }, { spent: 0, reserved: 0, calls: 0 });
    r.model.push(() => {
      throw new Error("socket hang up");
    });
    await assert.rejects(r.residents.say(conversation, "Hello?"), /socket hang up/);
    const row = r.app.accounts.spend.row(potOf("reel"), "2026-12");
    assert.ok(row.spent > 10_000, "a worst case held, then spent");
    assert.equal(row.reserved, 0);
    assert.equal(row.calls, 1);
  });

  test("a model the ledger can't price is refused at add and model; the month's email also comes at rest", async () => {
    const r = await rig();
    assert.throws(() => r.residents.add("reel", { model: "claude-opus-9" }), /a model this server has a price for/);
    assert.equal(r.app.accounts.personByIdentity("resident", "reel"), null);
    assert.equal(residentCommand(r.app.accounts, ["reel", "add", "--night-model", "claude-haiku-4"], r.clock.at).ok, false);
    r.residents.add("reel");
    assert.equal(residentCommand(r.app.accounts, ["reel", "model", "claude-opus-9"], r.clock.at).ok, false);
    assert.equal(residentCommand(r.app.accounts, ["reel", "night-model", "claude-opus-9"], r.clock.at).ok, false);
    assert.equal(residentCommand(r.app.accounts, ["reel", "model", "claude-opus-5-5"], r.clock.at).ok, true);
    // At rest from the start of a month (a cap lowered): refused to open, and the month's one email goes.
    r.app.accounts.spend.settle(potOf("reel"), "2026-12", 0, 30_000_000, true);
    await assert.rejects(r.residents.open("reel", "Mike"), (e: unknown) => e instanceof ResidentRefused && e.reason === "resting");
    await assert.rejects(r.residents.open("reel", "Mike"), (e: unknown) => e instanceof ResidentRefused && e.reason === "resting");
    assert.equal(r.mail.sent.filter((m) => /reel has used 80% of its month/.test(m.subject)).length, 1);
  });

  test("a night that crosses 80% sends the month's email", async () => {
    const r = await rig();
    r.residents.add("reel", { capCents: 100 });
    await liveADay(r, "reel", "Tomas fixed the projector.");
    assert.equal(r.mail.sent.filter((m) => /80% of its month/.test(m.subject)).length, 0);
    r.model.push(() => ({ tool: { name: "dream", input: { phase: "launch" } }, usage: costs(850_000) }), () => ({ text: "Enough." }));
    await r.residents.night("reel");
    assert.equal(r.mail.sent.filter((m) => /reel has used 80% of its month/.test(m.subject)).length, 1);
  });
});

describe("a resident moved in (RES1a)", () => {
  test("import resident:<name> takes a move-up file into the resident's empty store; it wakes to it in its own place", async () => {
    // A store that lived on Claude Code in a folder, exported as Counterparts' move-up file.
    const place = "/work/orchard/signboard";
    const dir = join(tmp.root, "laptop", "store");
    const local = openServer({ dir, host: "claude-code", env: {}, scopesFile: join(tmp.root, "laptop", "scopes.json"), lifecycle: { spawner: () => ({ pid: 4242 }) }, manifestVersion: () => null, scope: place });
    try {
      await local.call("remember", { session: "s1", title: "The signboard letters", text: "The signboard letters for Friday come from Tomas's shed." });
    } finally {
      local.counterpart.close();
    }
    const store = Store.open({ dir, observer: true });
    let file = "";
    try {
      const up = await moveUpExport(store, { file: join(tmp.root, "laptop", "up", "reel"), version: "0.0.1" });
      assert.equal(up.reason, "");
      file = up.file;
    } finally {
      store.close();
    }

    const r = await rig();
    assert.equal(residentCommand(r.app.accounts, ["reel", "add", "--model", "claude-opus-5-5", "--place", place], r.clock.at).ok, true);
    await r.app.close();
    const dataRoot = join(tmp.root, "data");
    assert.equal((await importCommand(dataRoot, null, ["resident:nobody", file, "--starter-notes", "keep"], null)).ok, false);
    // Until Mike and Étienne decide, a resident's import names what becomes of its starter notes, or is refused.
    const bare = await importCommand(dataRoot, null, ["resident:reel", file], null);
    assert.equal(bare.ok, false);
    assert.match(bare.text, /needs --starter-notes keep\|hosted/);
    assert.equal((await importCommand(dataRoot, null, ["resident:reel", file, "--starter-notes", "sometimes"], null)).ok, false);
    const out = await importCommand(dataRoot, null, ["resident:reel", file, "--starter-notes", "keep"], null);
    assert.equal(out.ok, true, out.text);
    assert.match(out.text, /^imported: 1 memories \(store [0-9a-f]{16}\)/);
    // A refused import (the store isn't empty now) changes nothing: the choice the import made stays.
    const refused = await importCommand(dataRoot, null, ["resident:reel", file, "--starter-notes", "hosted"], null);
    assert.equal(refused.ok, false);
    assert.match(refused.text, /^refused: /);
    const control = new Accounts({ path: join(dataRoot, "control", "accounts.sqlite") });
    try {
      assert.equal(control.residents.get("reel")!.starterNotes, "keep");
    } finally {
      control.close();
    }

    const again = await rig();
    again.model.push(() => ({ text: "Friday's letters, from Tomas's shed." }));
    const c = await again.residents.open("reel", "Mike");
    await again.residents.say(c.conversation, "Where do the signboard letters come from?");
    const req = again.model.requests.at(-1)!;
    // Its own memory, in the store it moved into, comes to mind. (This store never lived a boundary, so its wake has
    // no briefing yet; a store that did, Reel's, carries its published wake in the database: the render diff.)
    assert.match(userText(req), /What came to mind[\s\S]*- The signboard letters \[mem_[0-9a-f]+\]/);
    assert.equal(await inStore(again, storeOf(again, "reel"), async (s) => (s as unknown as { scope: string }).scope), place);
  });
});

describe("main.ts resident (RES1a)", () => {
  test("add, show, switches, refusals; names, models and dollars only", async () => {
    const r = await rig();
    const run = (...args: string[]): { text: string; ok: boolean } => residentCommand(r.app.accounts, args, r.clock.at);
    assert.deepEqual(run(), { text: "no residents", ok: true });
    const added = run("reel", "add", "--model", "claude-opus-5-5", "--cap", "30", "--zone", "America/Denver");
    assert.equal(added.ok, true, added.text);
    assert.match(added.text, /^added reel: on; model claude-opus-5-5; nights after-day; beats off; 2026-12: \$0\.00 spent of \$30\.00 \(0 calls\)$/);
    assert.equal(r.app.accounts.person(r.app.accounts.residents.get("reel")!.personId)!.timeZone, "America/Denver");
    assert.equal(run("reel", "add").ok, false, "a name taken");
    assert.equal(run("Reel", "add").ok, false, "a malformed name");
    assert.equal(run("wren", "add", "--model", "sonnet").ok, false, "a model not spelled as its API id");
    assert.equal(run("wren", "add", "--cap", "1000").ok, false, "a cap past $200");
    assert.equal(run("wren", "add", "--place", "relative/folder").ok, false, "a place that isn't an absolute folder");
    assert.equal(r.app.accounts.personByIdentity("resident", "wren"), null, "a refused add leaves no person behind");
    assert.equal(run("wren", "add").ok, true, "and the name is still free");
    assert.equal(run("nobody", "on").ok, false);
    assert.match(run("reel", "pause").text, /^reel: paused;/);
    assert.match(run("reel", "on").text, /^reel: on;/);
    assert.match(run("reel", "cap", "12.50").text, /of \$12\.50/);
    assert.equal(run("reel", "cap", "500").ok, false);
    assert.match(run("reel", "night-model", "claude-sonnet-5-5").text, /nights on claude-sonnet-5-5/);
    assert.doesNotMatch(run("reel", "night-model", "own").text, /nights on/);
    assert.match(run("reel", "nights", "off").text, /nights off/);
    assert.match(run("reel", "place", "/work/orchard/signboard").text, /; its own place/);
    assert.equal(r.app.accounts.residents.get("reel")!.place, "/work/orchard/signboard");
    assert.equal(run("reel", "place", "signboard").ok, false, "an absolute folder only");
    assert.doesNotMatch(run("reel", "place", "host").text, /its own place/);
    assert.equal(r.app.accounts.residents.get("reel")!.place, null);
    assert.equal(run("reel", "nights", "sometimes").ok, false);
    assert.equal(run("reel", "fly").ok, false);
    const list = run().text;
    assert.match(list, /^reel: on; model claude-opus-5-5; nights off; beats off; 2026-12: \$0\.00 spent of \$12\.50/);
    const personId = r.app.accounts.residents.get("reel")!.personId;
    assert.ok(!list.includes(personId) && !list.includes(r.app.accounts.person(personId)!.storeId!), "no ids");
  });
});

describe("main.ts, spawned (RES1a)", () => {
  test("resident add and show through the entry point; serve says the residents' key is set and never prints it", async () => {
    const dataRoot = join(tmp.root, "data");
    const env: Record<string, string> = { PATH: process.env["PATH"] ?? "/usr/bin:/bin", HOME: tmp.root, COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1", HOSTED_DATA_ROOT: dataRoot, MAIL: "log", BACKUPS: "off", PUBLIC_ORIGIN: "http://127.0.0.1" };
    const run = (...args: string[]): ReturnType<typeof spawnSync> => spawnSync(process.execPath, [...scriptArgs(MAIN), "resident", ...args], { env, encoding: "utf8", timeout: 30_000 });
    const added = run("reel", "add", "--model", "claude-opus-5-5", "--cap", "20");
    assert.equal(added.status, 0, String(added.stderr));
    assert.match(String(added.stdout), /^added reel: on; model claude-opus-5-5; nights after-day; beats off; \d{4}-\d{2}: \$0\.00 spent of \$20\.00 \(0 calls\)\n$/);
    const refused = run("reel", "cap", "lots");
    assert.equal(refused.status, 1);
    assert.match(String(refused.stderr), /^\[hosted\] refused: resident <name> takes/m, String(refused.stderr));
    assert.match(String(run().stdout), /^reel: on; model claude-opus-5-5/);

    const key = `sk-ant-test-${randomBytes(12).toString("hex")}`;
    // RES1b: a resident's phone key, named in the log by its resident only.
    const phoneKey = `cp_test_${randomBytes(12).toString("hex")}`;
    const port = await freePort();
    const child = spawn(process.execPath, [...scriptArgs(MAIN), "serve"], { env: { ...env, PUBLIC_ORIGIN: `http://127.0.0.1:${String(port)}`, PORT: String(port), RESIDENT_ANTHROPIC_API_KEY: key, RESIDENT_PHONE_KEY_REEL: phoneKey }, stdio: ["ignore", "pipe", "pipe"] });
    closers.push(() => child.kill("SIGTERM"));
    let out = "";
    child.stdout!.on("data", (d: Buffer) => {
      out += d.toString();
    });
    child.stderr!.on("data", (d: Buffer) => {
      out += d.toString();
    });
    for (let i = 0; i < 300 && !/serving/.test(out); i++) await new Promise((res) => setTimeout(res, 100));
    assert.match(out, /\[hosted\] residents: key set; schedule off; phones: reel\n/, out.slice(-2000));
    assert.ok(!out.includes(key) && !out.includes(key.slice(-12)), "the key is never printed");
    assert.ok(!out.includes(phoneKey) && !out.includes(phoneKey.slice(-12)), "nor the phone key");
  });
});
