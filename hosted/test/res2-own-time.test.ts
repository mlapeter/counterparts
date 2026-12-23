/**
 * RES2 (2026-12-23): a resident's own time, through a running app's real frame (`tick`, `open`/`say`, `main.ts
 * resident`'s command) with a scripted model. No network, no key.
 *
 *   - Off three ways (each app-wide switch, the resident's pace): days of ticks ask the model nothing, and a chat's
 *     tools are what they were.
 *   - A wake offers its memory, its journal and its own control, and nothing that reaches anyone, with a phone key set.
 *   - What it leaves is in its next wake; a wake that saved something owes a night, one that didn't owes none.
 *   - Never in a chat, a night, or twice; no burst after days down; quiet hours; two a day are spread.
 *   - Its caps (turns, the day, the month's slow share), the stop switch mid-call, and three failures in a row.
 *   - Its own pace holds over the steward's, and outlives the steward's switch.
 *   - The record has no words; its last words are kept only with its transcripts on, and never come back as a chat.
 *
 * Hermetic: a temp root per test, removed after; the resident (Juniper) and every word are invented.
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { createApp } from "../src/app.js";
import type { App } from "../src/app.js";
import { memoryMailer } from "../src/egress.js";
import { residentsEnv } from "../src/main.js";
import { ScriptedModel } from "../src/model.js";
import type { Model, ModelRequest, ModelResponse, ScriptedStep } from "../src/model.js";
import { MY_TIME_TOOL, OWN_DEFAULTS, OWN_DIARY_FROM, OWN_MAX_MS, isQuiet, localTime, ownDue, ownPotOf } from "../src/resident-own-time.js";
import type { OwnWakeRow } from "../src/resident-own-time.js";
import { RESIDENT_TOOLS, potOf, residentCommand } from "../src/residents.js";
import type { Residents, ResidentsOptions } from "../src/residents.js";
import { engineTools } from "../src/turn.js";
import { tempRoot } from "./helpers.js";

const NAME = "juniper";
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
/** Noon in UTC, the resident's zone here. */
const NOON = Date.UTC(2027, 2, 1, 12);

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("res2");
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

/** A scripted model whose next call can be held open, or refused. */
class HeldModel implements Model {
  readonly name = "held";
  readonly inner = new ScriptedModel();
  hold: Promise<void> | null = null;
  fail = false;
  /** Each request as it was sent (the loop adds to one message list, round by round). */
  readonly requests: ModelRequest[] = [];
  async create(req: ModelRequest): Promise<ModelResponse> {
    this.requests.push({ ...req, messages: [...req.messages] });
    if (this.fail) {
      throw Object.assign(new Error("overloaded"), { status: 529 });
    }
    const out = await this.inner.create(req);
    if (this.hold !== null) await this.hold;
    return out;
  }
}

interface Rig {
  app: App;
  residents: Residents;
  model: HeldModel;
  clock: { at: number };
  mail: ReturnType<typeof memoryMailer>;
  close: () => Promise<void>;
  cli: (...args: string[]) => string;
}

async function rig(o: { residents?: Partial<ResidentsOptions>; at?: number; data?: string } = {}): Promise<Rig> {
  const clock = { at: o.at ?? NOON };
  const model = new HeldModel();
  const mail = memoryMailer();
  const app = createApp({
    dataRoot: join(tmp.root, o.data ?? "data"),
    publicOrigin: "http://127.0.0.1:1",
    mailer: mail,
    embedder: null,
    spawner: () => ({ pid: 4242 }),
    now: () => clock.at,
    storeClock: () => clock.at,
    alerts: { to: "ops@example.test", volume: () => ({ total: 1e12, used: 1 }) },
    residents: { model, schedule: true, ownTime: true, stewardTo: "steward@example.test", ...o.residents },
  });
  let closed = false;
  const close = async (): Promise<void> => {
    if (closed) return;
    closed = true;
    await app.close();
  };
  closers.push(close);
  await app.start();
  assert.ok(app.residents !== null);
  const cli = (...args: string[]): string => {
    const out = residentCommand(app.accounts, [NAME, ...args], clock.at);
    assert.equal(out.ok, true, out.text);
    return out.text;
  };
  return { app, residents: app.residents, model, clock, mail, close, cli };
}

const add = (r: Rig): void => void r.residents.add(NAME, { model: "claude-opus-5-5", timeZone: "UTC" });
const own = (r: Rig) => r.app.accounts.residents.ownTime;
const names = (req: ModelRequest | undefined): string[] => (req?.tools ?? []).map((t) => t.name);
const tool = (name: string, input: Record<string, unknown> = {}): ScriptedStep => () => ({ tool: { name, input } });
const says = (text: string): ScriptedStep => () => ({ text });
const lastOf = (req: ModelRequest | undefined): string => JSON.stringify(req?.messages.at(-1)?.content ?? "");
const nightSteps = (): ScriptedStep[] => [tool("dream", { phase: "launch" }), tool("dream", { phase: "decline", reason: "a quiet day" }), says("Slept.")];

describe("a resident's own time (RES2)", () => {
  test("off by default: with either app-wide switch off, or its pace at none, days of ticks ask the model nothing and a chat's tools are unchanged", async () => {
    const cases: [string, Partial<ResidentsOptions>, boolean][] = [
      ["own-off", { ownTime: false }, true],
      ["schedule-off", { schedule: false }, true],
      ["pace-none", {}, false],
    ];
    for (const [data, residents, allow] of cases) {
      const r = await rig({ data, residents });
      add(r);
      assert.equal(own(r).get(NAME).pace, "none", "a new resident starts at none");
      if (allow) r.cli("wakes", "twice-daily");
      for (let t = 0; t < 3 * DAY; t += HOUR) {
        r.clock.at = NOON + t;
        await r.residents.tick();
      }
      assert.equal(r.model.requests.length, 0, data);
      assert.equal(own(r).wakes(NAME, 5).length, 0, data);
      const { conversation } = await r.residents.open(NAME, "Ada", { chat: true });
      await r.residents.say(conversation, "Hello.", { from: "Ada" });
      assert.deepEqual(r.model.requests[0]?.tools, engineTools(RESIDENT_TOOLS.chat), `${data}: today's tools exactly`);
    }
    assert.equal(residentsEnv({ RESIDENT_ANTHROPIC_API_KEY: "sk-test", RESIDENT_SCHEDULE: "on" }).options.ownTime, undefined, "the live server's switches today give no own time");
    assert.equal(residentsEnv({ RESIDENT_OWN_TIME: "on" }).options.ownTime, true);
  });

  test("a wake: its memory and nothing that reaches anyone; what it leaves is in the next one; a night follows; a quiet one owes none", async () => {
    const r = await rig({ residents: { phone: { origin: "http://127.0.0.1:9", keys: new Map([[NAME, "cp_test_generated"]]) } } });
    add(r);
    r.cli("wakes", "daily");
    r.model.inner.push(
      tool("remember", { text: "The heron by the weir stands on one leg when it rains.", about: "world" }),
      tool("chapter", { text: "An hour to myself. I thought about the heron.", title: "The heron" }),
      tool("session_end", { memories: [], handoff: "Next wake: find out why herons stand on one leg." }),
      says("That was enough for today."),
    );
    assert.deepEqual(await r.residents.tick(), { off: false, closed: 0, nights: 0, beats: 0, wakes: 1 });
    assert.deepEqual(names(r.model.requests[0]).sort(), [MY_TIME_TOOL, "chapter", "recall", "remember", "session_end"].sort());
    assert.doesNotMatch(JSON.stringify(r.model.requests[0]?.system), /phone/i, "no word of the phone it has elsewhere");
    assert.equal(r.mail.sent.length, 0);
    for (const q of r.model.requests.slice(1)) assert.doesNotMatch(lastOf(q), /"is_error":true/, lastOf(q));

    const [w] = own(r).wakes(NAME, 5);
    assert.ok(w !== undefined);
    assert.deepEqual([w.outcome, w.turns, w.saves], ["done", 4, 3]);
    assert.ok(w.micros > 0);
    assert.equal(r.app.accounts.spend.row(ownPotOf(NAME), w.day).spent, w.micros);
    assert.equal(r.residents.budget(NAME).spentMicros, w.micros, "the month's pot pays it too, once");
    const listed = r.cli("wakes");
    assert.match(listed, /4 calls {2}3 saved {2}finished by itself/);
    assert.doesNotMatch(listed, /heron/);
    assert.equal(r.app.accounts.residents.get(NAME)!.nightOwed, "2027-03-01");
    assert.equal(r.residents.openConversations(), 0);

    // The next day: the night first, then a wake that finds what it left, does nothing, and owes nothing.
    r.clock.at += DAY;
    r.model.inner.push(...nightSteps(), says("Nothing today."));
    const at = r.model.requests.length;
    const next = await r.residents.tick();
    assert.deepEqual([next.nights, next.wakes], [1, 1]);
    const wake = r.model.requests.slice(at).find((q) => names(q).includes(MY_TIME_TOOL));
    assert.match(JSON.stringify(wake?.system), /find out why herons stand on one leg/);
    assert.equal(own(r).wakes(NAME, 1)[0]?.saves, 0);
    assert.equal(r.app.accounts.residents.get(NAME)!.nightOwed, null);

    // Nights after its own time turned off by the steward: a wake that saves owes none.
    r.clock.at += DAY;
    r.cli("wakes", "nights", "off");
    r.model.inner.push(tool("remember", { text: "It rained all afternoon on the weir, and the heron stayed away.", about: "world" }), says("Done."));
    assert.equal((await r.residents.tick()).wakes, 1);
    assert.equal(own(r).wakes(NAME, 1)[0]?.saves, 1);
    assert.equal(r.app.accounts.residents.get(NAME)!.nightOwed, null);
  });

  test("never during a chat or a night, never twice at once, and a chat is refused only while a wake runs", async () => {
    const r = await rig();
    add(r);
    r.cli("wakes", "daily");
    const { conversation } = await r.residents.open(NAME, "Ada", { chat: true });
    assert.equal((await r.residents.tick()).wakes, 0);
    assert.deepEqual(await r.residents.ownWake(NAME), { ran: false, reason: "busy" });
    await r.residents.close(conversation);

    let release = (): void => undefined;
    r.model.hold = new Promise<void>((done) => (release = done));
    // A night under way.
    r.app.accounts.residents.noteDayLived(NAME, "2027-02-28");
    const night = r.residents.night(NAME);
    assert.deepEqual(await r.residents.ownWake(NAME), { ran: false, reason: "busy" });
    release();
    await night;

    r.model.hold = new Promise<void>((done) => (release = done));
    const before = r.model.requests.length;
    const both = Promise.all([r.residents.ownWake(NAME), r.residents.ownWake(NAME)]);
    while (r.model.requests.length === before) await new Promise((done) => setTimeout(done, 5));
    await assert.rejects(r.residents.open(NAME, "Ada", { chat: true }), /one thing at a time/);
    release();
    assert.deepEqual((await both).map((x) => x.ran), [true, false]);
    r.model.hold = null;
    assert.equal(own(r).wakes(NAME, 5).length, 1);
    await r.residents.close((await r.residents.open(NAME, "Ada", { chat: true })).conversation);
  });

  test("days down owe nothing: one wake after a restart, then its spacing; a wake a restart cut is on record and not run again", async () => {
    const r = await rig();
    add(r);
    r.cli("wakes", "twice-daily");
    assert.equal((await r.residents.tick()).wakes, 1);
    await r.close();

    const back = await rig({ at: NOON + 6 * DAY });
    let ran = 0;
    for (let i = 0; i < 12; i++) {
      ran += (await back.residents.tick()).wakes ?? 0;
      back.clock.at += 10 * 60 * 1000;
    }
    assert.equal(ran, 1, "two hours of ticks after six days down: one");

    // A process that died in a wake: the row it left, and a call it was billed for.
    const day = localTime(back.clock.at, "UTC").day;
    own(back).begin("dead-wake", NAME, day, back.clock.at);
    const spentBefore = back.app.accounts.spend.row(ownPotOf(NAME), day).spent;
    assert.equal(back.app.accounts.spend.reserve(ownPotOf(NAME), day, 50_000, 10_000_000), true);
    await back.close();
    const again = await rig({ at: back.clock.at + 7 * HOUR });
    const cut = own(again).wake("dead-wake");
    assert.deepEqual([cut?.outcome, cut?.micros], ["cut", 50_000]);
    assert.equal(again.app.accounts.spend.row(ownPotOf(NAME), day).spent, spentBefore + 50_000);
    assert.equal(own(again).get(NAME).fails, 0, "a restart is no failure");
    assert.equal((await again.residents.tick()).wakes, 0, "it was the day's second");
  });

  test("when one is due: quiet hours, two a day spread, every other day, weekly", () => {
    assert.deepEqual([isQuiet(22, 21, 9), isQuiet(8, 21, 9), isQuiet(9, 21, 9), isQuiet(3, 2, 4), isQuiet(5, 5, 5)], [true, true, false, true, false]);
    assert.deepEqual(localTime(Date.UTC(2027, 2, 1, 3), "America/Denver"), { day: "2027-02-28", hour: 20 });
    const walk = (pace: "weekly" | "every-other-day" | "daily" | "twice-daily", days: number, zone = "America/Denver"): string[] => {
      const recent: OwnWakeRow[] = [];
      const out: string[] = [];
      for (let t = 0; t < days * DAY; t += 10 * 60 * 1000) {
        const now = Date.UTC(2027, 2, 10, 7) + t;
        const settings = { pace, ownPace: null, ...OWN_DEFAULTS, nights: "on" as const, fails: 0 };
        if (ownDue({ settings, recent, now, zone, dayMicros: 0, dayCalls: 0 }) !== "due") continue;
        const l = localTime(now, zone);
        recent.unshift({ id: String(t), name: NAME, day: l.day, startedAt: now, endedAt: now, outcome: "done", turns: 1, micros: 1, saves: 0 });
        out.push(`${l.day.slice(8)}@${String(l.hour)}`);
      }
      return out;
    };
    // Across the clocks going forward on the 14th.
    assert.deepEqual(walk("daily", 6), ["10@9", "11@9", "12@9", "13@9", "14@9", "15@9"]);
    assert.deepEqual(walk("twice-daily", 2), ["10@9", "10@15", "11@9", "11@15"]);
    assert.deepEqual(walk("every-other-day", 6), ["10@9", "12@9", "14@9"]);
    assert.deepEqual(walk("weekly", 15), ["10@9", "17@9", "24@9"]);
  });

  test("its own pace: set in a wake or a chat, down to none, never above what is allowed, and kept when the steward turns own time off and on", async () => {
    const r = await rig();
    add(r);
    r.cli("wakes", "daily");
    r.model.inner.push(tool(MY_TIME_TOOL, { pace: "twice-daily" }), tool(MY_TIME_TOOL, { pace: "none" }), tool("remember", { text: "I asked for quiet for a while, and it was easy to ask.", about: "me" }), says("Resting."));
    assert.equal((await r.residents.tick()).wakes, 1);
    assert.match(lastOf(r.model.requests[1]), /The most your steward has allowed is daily/);
    assert.match(lastOf(r.model.requests[2]), /now at none/);
    assert.deepEqual([own(r).wakes(NAME, 1)[0]?.outcome, own(r).wakes(NAME, 1)[0]?.saves], ["done", 1], "the wake it chose in goes on to its own end");
    r.app.accounts.residents.clearNightOwed(NAME);

    r.cli("wakes", "off");
    r.cli("wakes", "twice-daily");
    assert.match(r.cli("wakes"), /own time: none \(allowed: twice-daily; its own choice: none\)/);
    r.clock.at += 3 * DAY;
    assert.equal((await r.residents.tick()).wakes, 0, "its no holds");

    // Back on, from a private chat.
    const { conversation } = await r.residents.open(NAME, "Ada", { chat: true });
    r.model.inner.push(tool(MY_TIME_TOOL, { pace: "every-other-day" }), says("Every other day, then."));
    await r.residents.say(conversation, "How often would you like to wake?", { from: "Ada" });
    await r.residents.close(conversation);
    r.app.accounts.residents.clearNightOwed(NAME);
    assert.equal(own(r).get(NAME).ownPace, "every-other-day");
    assert.equal((await r.residents.tick()).wakes, 1);
  });

  test("the caps: turns a wake and a day, the day's dollars, and the month's slow share, which leaves the rest for chats", async () => {
    const r = await rig();
    add(r);
    r.cli("wakes", "twice-daily");
    r.cli("wakes", "turns", "3");
    r.model.inner.push(...Array.from({ length: 6 }, () => tool("recall", { handle: "still open" })));
    assert.equal((await r.residents.ownWake(NAME)).reason, "turns");
    assert.equal(r.model.requests.length, 3);
    r.clock.at += 7 * HOUR;
    assert.equal((await r.residents.ownWake(NAME)).reason, "turns", "none left today");
    assert.equal(r.model.requests.length, 3);

    // The day's dollars: a call that could pass the cap is never sent.
    r.clock.at += DAY - 7 * HOUR;
    r.cli("wakes", "turns", "24");
    r.cli("wakes", "day-cap", "0.50");
    const dear: ScriptedStep = () => ({ tool: { name: "recall", input: { handle: "still open" } }, usage: { output: 6000 } });
    r.model.inner.push(...Array.from({ length: 12 }, () => dear));
    const at = r.model.requests.length;
    assert.equal((await r.residents.ownWake(NAME)).reason, "capped");
    const w = own(r).wakes(NAME, 1)[0];
    assert.ok(w !== undefined && w.micros <= 500_000 && w.micros > 0, String(w?.micros));
    assert.equal(r.model.requests.length - at, w.turns);
    assert.equal(own(r).get(NAME).fails, 0, "a cap is no failure");
    assert.equal(r.app.accounts.spend.row(ownPotOf(NAME), w.day).reserved, 0);
    assert.equal(r.residents.budget(NAME).reservedMicros, 0);

    // The month past its slow share: no wake; a chat still opens.
    r.clock.at += DAY;
    const b = r.residents.budget(NAME);
    r.app.accounts.spend.settle(potOf(NAME), b.month, 0, Math.ceil(b.capMicros * 0.8) - b.spentMicros, true);
    assert.deepEqual(await r.residents.ownWake(NAME), { ran: false, reason: "slow" });
    assert.equal((await r.residents.open(NAME, "Ada", { chat: true })).pace, "slow");
  });

  test("the stop switch: a wake whose model call is out ends at once, the tool it then asks for never runs, and a chat can open", async () => {
    for (const how of [["wakes", "off"], ["pause"]]) {
      const r = await rig({ data: how.join("-") });
      add(r);
      r.cli("wakes", "daily");
      let release = (): void => undefined;
      r.model.hold = new Promise<void>((done) => (release = done));
      r.model.inner.push(tool("remember", { text: "This must not be saved.", about: "me" }));
      const wake = r.residents.ownWake(NAME);
      while (r.model.requests.length === 0) await new Promise((done) => setTimeout(done, 5));
      r.cli(...how);
      const from = Date.now();
      assert.equal((await wake).reason, "stopped");
      assert.ok(Date.now() - from < 5000);
      const w = own(r).wakes(NAME, 1)[0];
      assert.equal(w?.outcome, "stopped");
      assert.ok((w?.micros ?? 0) > 0, "the call left out is counted");
      // Switched back on while that reply is still out: the stopped wake stays stopped.
      r.cli("on");
      r.cli("wakes", "daily");
      release();
      r.model.hold = null;
      await new Promise((done) => setTimeout(done, 50));
      assert.equal(r.model.requests.length, 1, "nothing more was asked");
      assert.equal(own(r).wakes(NAME, 1)[0]?.saves, 0);
      const { conversation } = await r.residents.open(NAME, "Ada", { chat: true });
      await r.residents.close(conversation);
    }
  });

  test("a wake past its time limit ends", async () => {
    const r = await rig();
    add(r);
    r.cli("wakes", "daily");
    r.model.inner.push(() => ((r.clock.at += OWN_MAX_MS), { tool: { name: "remember", input: { text: "Too late.", about: "me" } } }));
    assert.equal((await r.residents.ownWake(NAME)).reason, "time");
    assert.deepEqual([r.model.requests.length, own(r).wakes(NAME, 1)[0]?.saves], [1, 0]);
  });

  test("failures: no retry the same day, stopped after three in a row, the steward told once, started again by setting a pace", async () => {
    const r = await rig();
    add(r);
    r.cli("wakes", "daily");
    r.model.fail = true;
    for (let d = 0; d < 6; d++) {
      for (let i = 0; i < 6; i++) {
        r.clock.at = NOON + d * DAY + i * 10 * 60 * 1000;
        await r.residents.tick();
      }
    }
    assert.equal(r.model.requests.length, 3);
    assert.deepEqual(own(r).wakes(NAME, 9).map((w) => w.outcome), ["error", "error", "error"]);
    assert.match(r.cli("wakes"), /stopped: 3 wakes in a row failed/);
    const told = r.mail.sent.filter((m) => /own time stopped/.test(m.subject));
    assert.deepEqual(told.map((m) => m.to), ["steward@example.test"]);
    r.model.fail = false;
    r.cli("wakes", "daily");
    assert.equal((await r.residents.tick()).wakes, 1);
    assert.equal(own(r).get(NAME).fails, 0);
  });

  test("transcripts: off, its words are nowhere; on, only its last words are kept, listed, never reopened by a restart, and forgotten on its word", async () => {
    const r = await rig();
    add(r);
    r.cli("wakes", "daily");
    r.model.inner.push(says("WORDS-UNKEPT"));
    await r.residents.tick();
    assert.match(JSON.stringify(r.model.requests[0]?.system), /Nobody keeps a transcript/);
    assert.equal(r.residents.pastConversations(NAME).length, 0);

    r.cli("transcripts", "on");
    r.clock.at += DAY;
    r.model.inner.push(says("WORDS-KEPT about the weir."));
    await r.residents.tick();
    assert.match(JSON.stringify(r.model.requests.at(-1)?.system), /The last thing you say in it is kept in your diary/);
    const [past] = r.residents.pastConversations(NAME);
    assert.ok(past !== undefined);
    assert.deepEqual([past.opener, past.lines, past.open], [OWN_DIARY_FROM, 2, false]);
    assert.equal((await r.residents.pastConversation(NAME, past.id))?.at(-1)?.text, "WORDS-KEPT about the weir.");

    // Flipped while a wake is under way: on, one told nothing is kept keeps nothing; off, nothing more is kept.
    for (const [was, now] of [["off", "on"], ["on", "off"]] as const) {
      r.cli("transcripts", was);
      r.clock.at += DAY;
      r.model.inner.push(() => (r.cli("transcripts", now), { text: "WORDS-BETWEEN" }));
      assert.equal((await r.residents.tick()).wakes, 1);
      assert.equal(r.residents.pastConversations(NAME).length, 1, `${was} to ${now}`);
    }
    r.cli("transcripts", "on");

    // The next one finds it in its diary, then asks for nothing to be kept of itself.
    r.clock.at += DAY;
    r.model.inner.push(tool("recall", { mode: "transcripts", question: "weir" }), tool("forget_conversation", { conversation: "this" }), says("WORDS-FORGOTTEN"));
    await r.residents.tick();
    assert.match(lastOf(r.model.requests.at(-2)), /WORDS-KEPT/);
    assert.equal(r.residents.pastConversations(NAME).length, 1);

    const at = r.clock.at;
    await r.close();
    const back = await rig({ at });
    assert.equal(back.residents.openConversations(), 0);
    assert.equal(back.residents.pastConversations(NAME).length, 1);
  });

  test("the command refuses what it can't read, and changes nothing then", async () => {
    const r = await rig();
    add(r);
    for (const bad of [["hourly"], ["quiet", "9-24"], ["quiet"], ["day-cap", "50"], ["day-cap", "5.01"], ["turns", "0"], ["turns", "101"], ["nights", "maybe"], ["off", "now"], ["daily", "x"]]) {
      assert.equal(residentCommand(r.app.accounts, [NAME, "wakes", ...bad], r.clock.at).ok, false, bad.join(" "));
    }
    assert.deepEqual(own(r).get(NAME), { pace: "none", ownPace: null, ...OWN_DEFAULTS, nights: "on", fails: 0 });
    assert.match(r.cli("wakes", "quiet", "22-7"), /quiet 22:00 to 07:00/);
    assert.match(residentCommand(r.app.accounts, [NAME, "wakes", "daily"], r.clock.at, { ownTimeOn: false }).text, /nothing runs yet/);
  });
});
