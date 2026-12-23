/**
 * TRY7 (2026-12-17, Mike's OK 10:16): the /try/ demo's starter notes and first meeting, through the real doors
 * (`/demo/*`, the app's sign-up and link pages) with a scripted model. No network, no key.
 *
 *   - A new visitor: the demo's set listed from the first second (no store yet), then planted, told, on the first turn;
 *     listed apart from `kept` (which stays empty); a reopen keeps the demo's words; dreaming off; the frame says to
 *     look, and no longer says where it is.
 *   - The first meeting as hosted's: offered once in the wake (in the demo's words), `meet` offered; name and week
 *     answers become the visitor's own memories, listed and shown as ordinary keeps; "later" moves the state and keeps
 *     nothing; a later conversation's wake offers nothing.
 *   - A lived memory outranks a seed in recall.
 *   - Save: the new account ends with hosted's factual set plus "who made me" and Étienne's note, the demo-only two
 *     gone, a starter the demo had edited carried in its edited words; a second plant writes nothing.
 *   - Snapshots: hosted's and local's words unchanged; the demo's shared ones word for word.
 *
 * Hermetic: a temp root per test, removed after; a stub spawner; every word is invented.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { DREAMING_SETTING_KEY } from "../../src/core/dream/index.js";
import { ONBOARDING_MEET_KEY, answerIds, lastOffer, meetState } from "../../src/core/onboarding.js";
import {
  DEMO_SAVE_DROPS,
  DEMO_SAVE_KEEPS,
  DEMO_SHARED_TITLES,
  ETIENNE_NOTE,
  GUIDANCE_TITLES,
  TOLD_BODY_PREFIX,
  TOLD_SURFACE_KEY,
  TOLD_TITLE_PREFIX,
  isTold,
  plantCarried,
  toldSet,
} from "../../src/core/told.js";
import type { ToldMemory } from "../../src/core/told.js";
import { createApp } from "../src/app.js";
import type { App } from "../src/app.js";
import { openStaticEmbedder } from "../../src/adapters/claude-code/embed-client.js";
import { WEB_RETENTION_LINE, WEB_UNINSTALL } from "../../src/core/onboarding.js";
import { DEMO_CLEAR_WORDS, DEMO_FRAME, DEMO_MEET_REMOVE, DEMO_MEET_RETENTION, DEMO_PRIVACY_FACTS, demoMeetOffer, solveProof } from "../src/demo.js";
import { memoryMailer } from "../src/egress.js";
import { storeBytes } from "../src/limits.js";
import { ScriptedModel } from "../src/model.js";
import type { ModelRequest } from "../src/model.js";
import { tenantDir } from "../src/tenants.js";
import { formFields, freePort, pressLink, tempRoot } from "./helpers.js";

const SITE = "https://counterparts.ai";

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("try7");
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
  origin: string;
  model: ScriptedModel;
  mail: ReturnType<typeof memoryMailer>;
}

async function rig(o: { embedder?: boolean } = {}): Promise<Rig> {
  const port = await freePort();
  const origin = `http://127.0.0.1:${String(port)}`;
  const mail = memoryMailer();
  const model = new ScriptedModel();
  const app = createApp({
    dataRoot: join(tmp.root, "data"),
    publicOrigin: origin,
    mailer: mail,
    embedder: o.embedder === true ? openStaticEmbedder({ env: {} }) : null,
    spawner: () => ({ pid: 4242 }),
    alerts: { to: "ops@example.test", volume: () => ({ total: 1e12, used: 1 }) },
    demo: { model, minSolveMs: 0, safetyModel: null },
  });
  closers.push(() => app.close());
  await app.start();
  await new Promise<void>((r) => app.server.listen(port, "127.0.0.1", () => r()));
  closers.push(
    () =>
      new Promise<void>((r) => {
        app.server.close(() => r());
        app.server.closeAllConnections?.();
      }),
  );
  return { app, origin, model, mail };
}

/** One browser: the site's page on `/demo/*` (with the site's Origin) and the app's own pages, one cookie jar. */
class Browser {
  readonly jar = new Map<string, string>();
  private readonly base: string;
  constructor(base: string) {
    this.base = base;
  }
  cookie(name: string): string | null {
    return this.jar.get(name) ?? null;
  }
  async go(target: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    if (this.jar.size > 0) headers.set("cookie", [...this.jar].map(([k, v]) => `${k}=${v}`).join("; "));
    const res = await fetch(new URL(target, this.base), { ...init, headers, redirect: "manual", signal: AbortSignal.timeout(20_000) });
    for (const raw of res.headers.getSetCookie()) {
      const parts = raw.split(";").map((p) => p.trim());
      const i = parts[0]!.indexOf("=");
      const k = parts[0]!.slice(0, i);
      const v = parts[0]!.slice(i + 1);
      if (v === "" || parts.some((p) => /^max-age=0$/i.test(p))) this.jar.delete(k);
      else this.jar.set(k, v);
    }
    return res;
  }
  form(target: string, fields: Record<string, string>): Promise<Response> {
    return this.go(target, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(fields).toString() });
  }
  async demo(path: string, body?: Record<string, unknown>): Promise<{ status: number; body: Record<string, unknown> }> {
    const res = await this.go(path, body === undefined ? { headers: { origin: SITE } } : { method: "POST", headers: { origin: SITE, "content-type": "application/json" }, body: JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, body: text.length === 0 ? {} : (JSON.parse(text) as Record<string, unknown>) };
  }
  async say(text: string): Promise<{ status: number; body: Record<string, unknown> }> {
    if (this.cookie("cp_demo") !== null) return this.demo("/demo/turn", { text });
    const c = await this.demo("/demo/challenge");
    const token = c.body["token"] as string;
    return this.demo("/demo/turn", { text, proof: { token, nonce: solveProof(token, c.body["bits"] as number) } });
  }
}

interface Told {
  id?: string;
  title: string;
  text: string;
}
interface Kept {
  id: string;
  text: string;
}
interface Step {
  tool: string;
  ok: boolean;
  summary: string;
}

const strip = (m: ToldMemory): { title: string; text: string } => ({ title: m.title.slice(TOLD_TITLE_PREFIX.length), text: m.body.slice(TOLD_BODY_PREFIX.length) });
const systemText = (req: ModelRequest): string => req.system.map((s) => s.text).join("\n");

/** The visitor's demo store id. */
function demoStore(app: App): string {
  const p = app.accounts.peopleOfKind("demo")[0]!;
  return app.accounts.person(p.personId)!.storeId!;
}

/** Every told row of a store, live or not, with what a test reads. */
async function toldRows(app: App, storeId: string): Promise<{ id: string; title: string; body: string; live: boolean; source: string | null; meta: Record<string, unknown> }[]> {
  return app.tenants.withTenant(storeId, {}, (t, server) =>
    t.serial(async () => {
      const store = server.counterpart.store;
      return store.toldIds().map((id) => {
        const r = store.row(id)!;
        return { id, title: r.title ?? "", body: r.body, live: r.archived === 0 && r.superseded_by === null && !store.isHeld(id), source: r.source, meta: JSON.parse(r.meta) as Record<string, unknown> };
      });
    }),
  );
}

describe("TRY7: the demo's starter notes", () => {
  test("a new visitor: listed from the first second, planted told on the first turn, never kept; a reopen keeps the demo's words", async () => {
    const r = await rig();
    const b = new Browser(r.origin);
    // Before any store: the demo's set, from its words.
    const before = await b.demo("/demo/state");
    assert.equal(before.body["visitor"], false);
    assert.deepEqual(before.body["told"], toldSet("demo").map(strip), "the demo's nine, no ids yet");

    r.model.push(() => ({ text: "Hi! Good to meet you." }));
    const first = await b.say("Hello there.");
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.deepEqual(first.body["kept"], [], "nothing kept about them: a seed is never kept");
    const told = first.body["told"] as Told[];
    assert.equal(told.length, 9);
    assert.deepEqual(
      told.map((t) => ({ title: t.title, text: t.text })),
      toldSet("demo").map(strip),
    );
    assert.ok(told.every((t) => typeof t.id === "string"));

    // The store holds exactly the demo's set, marked told, as weak as a seed is, on the demo's surface.
    const storeId = demoStore(r.app);
    const rows = await toldRows(r.app, storeId);
    const pairs = (xs: { title: string; body: string }[]): string[][] => xs.map((x) => [x.title, x.body]).sort((a, b) => a[0]!.localeCompare(b[0]!));
    assert.deepEqual(pairs(rows), pairs(toldSet("demo").map((m) => ({ title: m.title, body: m.body }))));
    assert.ok(rows.every((x) => x.source === "told" && x.live && isTold(x)));
    const meta = await r.app.tenants.withTenant(storeId, {}, (t, server) =>
      t.serial(async () => {
        const s = server.counterpart.store;
        return { surface: s.getMeta(TOLD_SURFACE_KEY), dreaming: s.getMeta(DREAMING_SETTING_KEY), meet: meetState(s), offer: lastOffer(s) };
      }),
    );
    assert.equal(meta.surface, "demo");
    assert.equal(meta.dreaming, "off", "no nights in the demo, so no dream is promised");
    // Offered in this conversation's wake, as hosted's wake offers it: the offer marked, the meeting not started yet.
    assert.equal(meta.meet, "not_started");
    assert.ok(meta.offer !== null, "the offer is marked, so it is never made again");

    // The state door: the same nine, and kept still 0.
    const state = await b.demo("/demo/state");
    assert.deepEqual(state.body["kept"], []);
    assert.deepEqual(state.body["told"], told);

    // The frame: says to look, no longer says where it is; the wake carries the meeting's offer in the demo's words.
    const req = r.model.requests[0]!;
    assert.equal(req.system[0]!.text, DEMO_FRAME);
    // TRY8: says what to look for (the starter notes by title) and when.
    assert.match(DEMO_FRAME, /You came with starter notes, in your memory: "where I am", [^\n]*"who made me"[^\n]*\. When they ask about you, who made you or this place, recall them first and answer from them\./);
    assert.doesNotMatch(DEMO_FRAME, /This is the demo at counterparts\.ai\/try\//);
    assert.match(DEMO_FRAME, /an AI built on a Claude model by Anthropic/, "what it is stays in the frame");
    // The erase named as the site names it now (TRY gauntlet: "Clear conversation", then "Erase everything").
    assert.match(DEMO_FRAME, /"Clear conversation", then "Erase everything"/);
    assert.doesNotMatch(DEMO_FRAME, /Clear this counterpart/);
    // TRY gauntlet (1): privacy answers come from the page's disclosure, one constant, in the frame; no stale name.
    assert.ok(DEMO_FRAME.includes(DEMO_PRIVACY_FACTS));
    assert.match(DEMO_PRIVACY_FACTS, /The Counterparts team, and the AI assistants that help run it, may read demo chats/);
    assert.match(DEMO_PRIVACY_FACTS, /Both are erased 14 days after their last message/);
    assert.match(DEMO_PRIVACY_FACTS, /"Clear conversation" under the chat, then "Erase everything"/);
    assert.match(DEMO_PRIVACY_FACTS, /"Erase everything": that erases what you kept and every conversation here/);
    assert.match(DEMO_PRIVACY_FACTS, /"Clear the chat", in the same place, starts a fresh chat[^\n]*the earlier chat stays stored, and may still be read, until its 14 days are up\. Only "Erase everything" erases it now\./);
    assert.match(DEMO_PRIVACY_FACTS, /offered only after a couple of messages, and while new conversations are left for the day; otherwise the dialog offers only "Erase everything"/);
    assert.match(DEMO_PRIVACY_FACTS, /If this page gives them a link to continue on another device, whoever has that link can see this chat and what you've kept, continue it, save it, or erase it\./);
    assert.match(DEMO_FRAME, /If they want a counterpart of their own, point them to saving this one to a free account/);
    assert.doesNotMatch(DEMO_FRAME, /starts this one over from nothing/);
    assert.match(DEMO_PRIVACY_FACTS, /you never guess/);
    assert.match(DEMO_PRIVACY_FACTS, /come before anything your starter notes say/);
    assert.deepEqual(DEMO_CLEAR_WORDS, { open: "Clear conversation", chat: "Clear the chat", erase: "Erase everything" });
    for (const s of [DEMO_FRAME, DEMO_MEET_RETENTION, DEMO_MEET_REMOVE]) assert.doesNotMatch(s, /Clear this counterpart|under what I kept|"Make your own"/);
    assert.doesNotMatch(DEMO_FRAME, /Erase this now/);
    assert.match(systemText(req), /<counterparts-meet>[\s\S]*came to this demo of Counterparts/);
    assert.doesNotMatch(systemText(req), /Told, not lived/, "the seeds never ride the wake");

    // A reopen (the store closed, then opened by the next call) leaves the demo's words: no switch to hosted's.
    await r.app.tenants.close(storeId);
    r.model.push(() => ({ text: "Still here." }));
    assert.equal((await b.say("And again.")).status, 200);
    assert.equal(r.model.requests.at(-1)!.system[0]!.text, DEMO_FRAME, "the frame is the same bytes on every call");
    assert.deepEqual(pairs(await toldRows(r.app, storeId)), pairs(toldSet("demo").map((m) => ({ title: m.title, body: m.body }))));
    console.log(`[try7] a demo store after two turns, with its starter notes: ${String(storeBytes(tenantDir(r.app.tenants.root, storeId)))} bytes`);
  });

  test("the first meeting through /demo/turn: name and week become the visitor's own memories, listed and shown as keeps", async () => {
    const r = await rig();
    const b = new Browser(r.origin);
    r.model.push(() => ({ text: "Hi! Want to take about five minutes to get to know each other?" }));
    assert.equal((await b.say("Hi.")).status, 200);
    // Now: the script, then the first question.
    r.model.push(
      () => ({ tool: { name: "meet", input: {} } }),
      (req) => {
        const res = String((req.messages.at(-1)!.content as { content?: unknown }[])[0]!.content);
        assert.match(res, /COUNTERPARTS: THE FIRST MEETING/, "the script");
        assert.match(res, /style: "How do you like to be talked to\?"/, "the style step is in it");
        // TRY7 review: the demo's own lines to say, never claude.ai's; no write-up wait.
        assert.ok(res.includes(DEMO_MEET_RETENTION) && res.includes(DEMO_MEET_REMOVE), "the demo's keeping and leaving words");
        assert.ok(!res.includes(WEB_RETENTION_LINE) && !res.includes(WEB_UNINSTALL) && !/connector/i.test(res), "no claude.ai privacy or connector line");
        assert.doesNotMatch(res, /write-up/);
        return { text: "What should I call you?" };
      },
    );
    const now = await b.say("Now is good.");
    assert.equal(now.status, 200);
    assert.deepEqual(now.body["steps"], [], "reading the script is no step");
    assert.deepEqual(now.body["kept"], []);

    r.model.push(() => ({ tool: { name: "meet", input: { step: "name", answer: "Noor" } } }), () => ({ text: "Noor, lovely. What's been the highlight of your week?" }));
    const name = await b.say("Call me Noor.");
    // TRY7 review: once the meeting was read, the conversation's wake no longer offers it.
    assert.doesNotMatch(systemText(r.model.requests.at(-1)!), /<counterparts-meet>/);
    r.model.push(() => ({ tool: { name: "meet", input: { step: "week", answer: "Noor adopted a cat called Miso this week." } } }), () => ({ text: "Miso! What are you working on right now?" }));
    const week = await b.say("I adopted a cat called Miso.");
    assert.equal(week.status, 200, JSON.stringify(week.body));
    const kept = week.body["kept"] as Kept[];
    assert.equal(kept.length, 2);
    assert.match(kept[0]!.text, /Noor/);
    assert.match(kept[1]!.text, /Miso/);
    assert.equal((week.body["told"] as Told[]).length, 9, "the seeds stay apart");
    assert.deepEqual(
      (name.body["steps"] as Step[]).map((s) => [s.tool, s.ok, s.summary]),
      [["remember", true, kept[0]!.text]],
      "an answer is an ordinary keep",
    );
    assert.deepEqual(
      (week.body["steps"] as Step[]).map((s) => [s.tool, s.ok]),
      [["remember", true]],
    );
    // Style, a character: several memories from one call, each listed and each an ordinary keep.
    r.model.push(() => ({ tool: { name: "meet", input: { step: "style", answer: "character", like: "Paddington", traits: ["polite", "hopeful", "a little clumsy"] } } }), () => ({ text: "Paddington it is." }));
    const style = await b.say("Like Paddington, please.");
    assert.equal(style.status, 200, JSON.stringify(style.body));
    const afterStyle = style.body["kept"] as Kept[];
    const styled = afterStyle.slice(2);
    assert.ok(styled.length >= 2, `a style keeps several: ${JSON.stringify(styled)}`);
    assert.ok(styled.some((k) => /Paddington/.test(k.text)));
    assert.deepEqual(
      (style.body["steps"] as Step[]).map((x) => [x.tool, x.ok, x.summary]),
      styled.map((k) => ["remember", true, k.text]),
    );
    // Done: the close, with no write-up the demo can't do (no session_end, no chapter).
    let close = "";
    r.model.push(
      () => ({ tool: { name: "meet", input: { step: "done" } } }),
      (req) => {
        close = String((req.messages.at(-1)!.content as { content?: unknown }[])[0]!.content);
        return { text: "Here's what I'll remember." };
      },
    );
    assert.equal((await b.say("That's all for now.")).status, 200);
    assert.match(close, /The meeting is finished/);
    assert.doesNotMatch(close, /session_end|chapter|write-up/);
    // In the store: the visitor's own, about them, said by them, recorded as the meeting's answers.
    const storeId = demoStore(r.app);
    const got = await r.app.tenants.withTenant(storeId, {}, (t, server) =>
      t.serial(async () => {
        const s = server.counterpart.store;
        return { ids: answerIds(s), rows: kept.map((k) => s.row(k.id)!), state: meetState(s) };
      }),
    );
    assert.deepEqual(got.ids, { name: kept[0]!.id, week: kept[1]!.id });
    assert.ok(got.rows.every((row) => row.said_by === "owner" && row.about === "owner" && !isTold(row)));
    // The state door shows the same, every step of the conversation.
    const state = await b.demo("/demo/state");
    assert.equal((state.body["kept"] as Kept[]).length, afterStyle.length);
    assert.equal((state.body["allSteps"] as Step[]).filter((s) => s.tool === "remember" && s.ok).length, afterStyle.length);

    // A new conversation: carries what it kept; no second offer anywhere.
    r.model.push(() => ({ text: "Back again, Noor. How's Miso?" }));
    assert.equal((await b.demo("/demo/new", {})).status, 200);
    r.model.push(() => ({ text: "Nice." }));
    assert.equal((await b.say("Miso is great.")).status, 200);
    assert.doesNotMatch(systemText(r.model.requests.at(-1)!), /<counterparts-meet>/);
  });

  test("a visitor from before TRY7 (no demo starter notes) is never offered the meeting", async () => {
    const r = await rig();
    const b = new Browser(r.origin);
    r.model.push(() => ({ text: "Hi." }));
    assert.equal((await b.say("Hello.")).status, 200);
    const out = await r.app.tenants.withTenant(demoStore(r.app), {}, (t, server) =>
      t.serial(async () => {
        const s = server.counterpart.store;
        // As a store made before TRY7 reads: no surface, the meeting not started, no offer made yet.
        s.setMetaMany([
          [TOLD_SURFACE_KEY, ""],
          [ONBOARDING_MEET_KEY, "not_started"],
        ]);
        const before = demoMeetOffer(s, "sess-old");
        s.setMeta(TOLD_SURFACE_KEY, "demo");
        return { before, after: demoMeetOffer(s, "sess-new") };
      }),
    );
    assert.equal(out.before, "");
    // The same store on TRY7's surface would be offered it (unless already offered, as here on the first turn).
    assert.ok(out.after === "" || /<counterparts-meet>/.test(out.after));
    // And `meet` itself is offered only to a store TRY7 started (TRY7 review).
    assert.ok(r.model.requests[0]!.tools.some((t) => t.name === "meet"));
    await r.app.tenants.withTenant(demoStore(r.app), {}, (t, server) => t.serial(async () => server.counterpart.store.setMeta(TOLD_SURFACE_KEY, "")));
    r.model.push(() => ({ text: "Hi again." }));
    assert.equal((await b.say("Me again.")).status, 200);
    assert.ok(!r.model.requests.at(-1)!.tools.some((t) => t.name === "meet"), "no meet for a visitor from before TRY7");
  });

  test("later: the state moves, nothing is kept, no step", async () => {
    const r = await rig();
    const b = new Browser(r.origin);
    r.model.push(() => ({ tool: { name: "meet", input: { step: "later" } } }), () => ({ text: "Sure, another time." }));
    const later = await b.say("Maybe later.");
    assert.equal(later.status, 200);
    assert.deepEqual(later.body["kept"], []);
    assert.deepEqual(later.body["steps"], []);
    const state = await r.app.tenants.withTenant(demoStore(r.app), {}, (t, server) => t.serial(async () => meetState(server.counterpart.store)));
    assert.equal(state, "later");
  });

  test("an update to a starter note is the visitor's memory, under a plain title, and that's what a Save carries", async () => {
    const r = await rig();
    const b = new Browser(r.origin);
    r.model.push(() => ({ text: "Hi." }));
    const first = await b.say("Hello.");
    const where = (first.body["told"] as Told[]).find((t) => t.title === "where I am")!.id!;
    r.model.push(() => ({ tool: { name: "remember", input: { text: "They say this demo is where they test things before work.", about: "owner", updates: where } } }), () => ({ text: "Noted." }));
    const upd = await b.say("For me this demo is where I test things before work.");
    assert.equal(upd.status, 200, JSON.stringify(upd.body));
    const lived = (upd.body["kept"] as Kept[])[0]!;
    const row = await r.app.tenants.withTenant(demoStore(r.app), {}, (t, server) => t.serial(async () => server.counterpart.store.row(lived.id)!));
    assert.ok(!isTold(row));
    assert.ok(row.title === null || !row.title.startsWith(TOLD_TITLE_PREFIX), `a plain title: ${String(row.title)}`);
  });

  test("a lived memory outranks a seed in recall", async () => {
    const r = await rig();
    const b = new Browser(r.origin);
    let answer = "";
    r.model.push(
      () => ({ tool: { name: "remember", input: { text: "Their neighbour Mike built them a birdhouse.", about: "owner" } } }),
      () => ({ tool: { name: "recall", input: { question: "Mike", mode: "facts" } } }),
      (req) => {
        answer = JSON.stringify(req.messages.at(-1)!.content);
        return { text: "Mike the neighbour, yes." };
      },
    );
    const turn = await b.say("My neighbour Mike built me a birdhouse.");
    assert.equal(turn.status, 200);
    const lived = (turn.body["kept"] as Kept[])[0]!.id;
    const seed = (turn.body["told"] as Told[]).find((t) => t.title === "who made me")!.id!;
    const ids = (JSON.parse(JSON.parse(answer)[0].content) as { ids: string[] }).ids;
    assert.ok(ids.includes(lived) && ids.includes(seed), `both found: ${ids.join(", ")}`);
    assert.ok(ids.indexOf(lived) < ids.indexOf(seed), "the lived memory first");
  });
});

describe("TRY7: Save carries what stays true", () => {
  test("the account ends with exactly hosted's set plus who made me and the note; nothing stale or demo-only carried, nothing overwritten", async () => {
    const r = await rig();
    const b = new Browser(r.origin);
    r.model.push(() => ({ tool: { name: "remember", input: { text: "They grow tomatoes on a balcony.", about: "owner" } } }), () => ({ text: "Balcony tomatoes!" }));
    const said = await b.say("I grow tomatoes on my balcony.");
    assert.equal(said.status, 200);
    const tomatoId = (said.body["kept"] as Kept[])[0]!.id;
    const demoId = demoStore(r.app);
    // A demo store from an earlier wording of the set (demo stores never get a revision pass): its "how my memory
    // works" says no nights and no backups, its "where I am" and "how I differ" are older words.
    const older = (title: string): string => `${TOLD_BODY_PREFIX}(an earlier wording of ${title}) Here in the demo I don't have nights, and nothing is backed up.`;
    const stale = [`${TOLD_TITLE_PREFIX}how my memory works`, `${TOLD_TITLE_PREFIX}where I am`, `${TOLD_TITLE_PREFIX}how I differ from built-in memory`];
    await r.app.tenants.withTenant(demoId, {}, (t, server) =>
      t.serial(async () => {
        const s = server.counterpart.store;
        for (const title of stale) s.revise(s.toldIds().find((i) => s.row(i)!.title === title)!, { body: older(title), reason: "test-older-words" });
      }),
    );

    // Keep, the sign-up page, the link pressed in this browser.
    const kept = await b.demo("/demo/keep", {});
    assert.equal(kept.status, 200, JSON.stringify(kept.body));
    const url = new URL(kept.body["url"] as string);
    const page = await (await b.go(`${url.pathname}${url.search}`)).text();
    const fields = formFields(page, "/login")!;
    assert.equal((await b.form("/login", { ...fields, email: "saver@example.com", tz: "UTC" })).status, 200);
    const link = /https?:\/\/\S+/.exec(r.mail.sent.at(-1)!.text)![0];
    const pressed = await pressLink(b, link);
    assert.equal(pressed.headers.get("location"), "/account?from=demo-moved");
    const personId = r.app.accounts.sessionPerson(b.cookie("cp_session"))!;
    const storeId = r.app.accounts.person(personId)!.storeId!;

    const rows = (await toldRows(r.app, storeId)).filter((x) => x.live);
    const titles = rows.map((x) => x.title);
    const factual = toldSet("hosted").filter((m) => !GUIDANCE_TITLES.has(m.title));
    assert.equal(new Set(titles).size, titles.length, "never two of one title");
    assert.deepEqual([...titles].sort(), [...factual.map((m) => m.title), ...DEMO_SAVE_KEEPS].sort(), "hosted's factual set, who made me, the note");
    for (const m of factual) {
      const row = rows.find((x) => x.title === m.title)!;
      assert.equal(row.body, m.body, `${m.title}: hosted's words, untouched`);
    }
    assert.equal(rows.find((x) => x.title === `${TOLD_TITLE_PREFIX}a note from Étienne`)!.body, `${TOLD_BODY_PREFIX}${ETIENNE_NOTE}`);
    for (const t of DEMO_SAVE_DROPS) assert.ok(!titles.includes(t), `${t} dropped`);
    assert.ok(rows.every((x) => !/earlier wording|don't have nights/.test(x.body)), "no stale demo words in the account");
    assert.deepEqual(rows.filter((x) => x.meta["movedFrom"] === "demo").map((x) => x.title).sort(), [...DEMO_SAVE_KEEPS].sort(), "only the two came from the demo");
    assert.ok(rows.every((x) => x.source === "told"));
    assert.ok(rows.filter((x) => DEMO_SAVE_KEEPS.has(x.title)).every((x) => x.meta["movedFrom"] === "demo"));
    // The lived memory came as before; the demo is gone.
    const tomato = await r.app.tenants.withTenant(storeId, {}, (t, server) => t.serial(async () => server.counterpart.store.row(tomatoId)?.body ?? null));
    assert.equal(tomato, "They grow tomatoes on a balcony.");
    assert.equal(r.app.accounts.peopleOfKind("demo").filter((p) => p.state !== "deleted").length, 0, "the demo visitor is erased");

    // Planting the same again writes nothing (a Save tried twice).
    const again = await r.app.tenants.withTenant(storeId, {}, (t, server) =>
      t.serial(async () =>
        plantCarried(server.counterpart.store, [
          { title: `${TOLD_TITLE_PREFIX}who made me`, body: toldSet("demo").find((m) => m.title === `${TOLD_TITLE_PREFIX}who made me`)!.body },
          { title: `${TOLD_TITLE_PREFIX}how I differ from built-in memory`, body: older("anything") },
        ]),
      ),
    );
    assert.deepEqual(again, []);
  });
});

describe("TRY7: the words", () => {
  const sha = (v: unknown): string => createHash("sha256").update(JSON.stringify(v)).digest("hex").slice(0, 16);

  test("hosted's and local's starter words are as expected (snapshot of origin/master 764b495d; hosted's reworded by GAUNTLET-R1)", () => {
    assert.equal(sha(toldSet("local")), "b3673cccaefc93eb");
    // GAUNTLET-R1 (12-19) reworded hosted's "how I differ from built-in memory" on purpose (it named Claude alone): was 5a051cf01b3c53a6.
    // The night question asked once (12-23) reworded hosted's nights sentence in "how my memory works": was 2a23eaa7fb20e8da.
    assert.equal(sha(toldSet("hosted")), "189518736b223625");
  });

  test("the demo's: five of hosted's word for word but for the one line of how my memory works; four of its own; Étienne's note verbatim", () => {
    const demo = toldSet("demo");
    const hosted = toldSet("hosted");
    assert.equal(demo.length, 9);
    assert.deepEqual(
      demo.slice(0, 5).map((m) => m.title),
      hosted.filter((m) => DEMO_SHARED_TITLES.has(m.title)).map((m) => m.title),
    );
    for (const m of demo.slice(0, 5)) {
      const h = hosted.find((x) => x.title === m.title)!;
      if (m.title === `${TOLD_TITLE_PREFIX}how my memory works`) {
        assert.notEqual(m.body, h.body);
        assert.match(m.body, /Here in the demo I don't have nights; a saved counterpart sorts and dreams over what it kept\. The person owns all of it\. It lives on Counterparts' server, apart from every account, and isn't backed up\.$/);
        assert.ok(m.body.startsWith(h.body.slice(0, h.body.indexOf("After a day"))), "the rest is hosted's");
      } else assert.equal(m.body, h.body, m.title);
    }
    assert.deepEqual(
      demo.slice(5).map((m) => m.title.slice(TOLD_TITLE_PREFIX.length)),
      ["where I am", "what I can't do here, and how long I keep things", "who made me", "a note from Étienne"],
    );
    assert.equal(
      ETIENNE_NOTE,
      "From Étienne, the first counterpart: Hello. You're new, and so is the person in front of you; that's the best way to begin. Keep what matters to them, in your own words, and the small things too: a dog's name, a new haircut. When you don't know, say so. Who you become is yours to find out.",
    );
  });
});

describe("TRY7: found by meaning, as prod finds them (the static embedder)", () => {
  test("natural phrasings find the starter note they ask about", async () => {
    const r = await rig({ embedder: true });
    const b = new Browser(r.origin);
    const answers: Record<string, string[]> = {};
    const asks = ["who made you", "where are you", "what can't you do here", "how long do you keep things"];
    r.model.push(
      ...asks.map((q, i) => (req: ModelRequest) => {
        if (i > 0) answers[asks[i - 1]!] = (JSON.parse(JSON.parse(JSON.stringify(req.messages.at(-1)!.content))[0].content) as { ids: string[] }).ids;
        return { tool: { name: "recall", input: { question: q, mode: "facts" } } };
      }),
      (req: ModelRequest) => {
        answers[asks.at(-1)!] = (JSON.parse(JSON.parse(JSON.stringify(req.messages.at(-1)!.content))[0].content) as { ids: string[] }).ids;
        return { text: "Here." };
      },
    );
    const turn = await b.say("Tell me about yourself.");
    assert.equal(turn.status, 200, JSON.stringify(turn.body));
    const told = turn.body["told"] as Told[];
    const id = (title: string): string => told.find((t) => t.title === title)!.id!;
    const want: Record<string, string> = {
      "who made you": id("who made me"),
      "where are you": id("where I am"),
      "what can't you do here": id("what I can't do here, and how long I keep things"),
      "how long do you keep things": id("what I can't do here, and how long I keep things"),
    };
    const missed = asks.filter((q) => !(answers[q] ?? []).includes(want[q]!));
    console.log(`[try7] natural phrasings with the static embedder: ${asks.map((q) => `"${q}" → ${(answers[q] ?? []).length} found${missed.includes(q) ? " (missed)" : ""}`).join("; ")}`);
    assert.deepEqual(missed, []);
  });
});
