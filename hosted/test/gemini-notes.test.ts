/**
 * WHAT THE GEMINI ADDRESS OFFERS AND ANSWERS (2026-12-27, `src/gemini-notes.ts`), over the real route: the sample
 * memory and invented notes, with claude.ai on the same account. Every answer this file hears there is scanned.
 * Hermetic: a temp root per test, invented people and notes, a clock the scenario moves.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";

import { CLAUDE_AI_TOOLS, TOOL_NAMES } from "../../src/adapters/mcp/index.js";
import { unportable } from "../../src/adapters/mcp/portable-schema.js";
import { NO_NIGHT_CHAIN_SEEN_KEY } from "../../src/adapters/hosts.js";
import { CHAT_BINDS_KEY } from "../../src/adapters/sessions.js";
import { holdForRemoval } from "../../src/core/removal-hold.js";
import type { AppOptions } from "../src/app.js";
import { CONNECTIONS_MAX, SEARCH_TEXT_CHARS, SHOWN_MAX, SHOWN_MS, ShownThere } from "../src/gemini-notes.js";
import { days, world } from "./chatgpt-listing-scenario.js";
import type { Caller, Json, World } from "./chatgpt-listing-scenario.js";
import { rpc, tempRoot } from "./helpers.js";
import { bearer, connect } from "./oauth-rig.js";
import type { Connected } from "./oauth-rig.js";

const PATH = "/mcp/gemini/v1";
const FIVE = ["search_memories", "get_memory", "save_memory", "update_memory", "delete_memory"];

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
/** Every answer heard at the Gemini address in the test (`ours`: without the notes' own words, which may say anything), and the ids of sessions that must not be in one. */
let heard: string[];
let ours: string[];
let sessions: string[];
beforeEach(() => {
  tmp = tempRoot("gemini-notes");
  heard = [];
  ours = [];
  sessions = [];
});
afterEach(async () => {
  for (const c of closers.splice(0).reverse()) await c();
  tmp.remove();
});

interface Said {
  body: Json;
  isError: boolean;
}
interface Gemini {
  connected: Connected;
  rpc(method: string, params?: Json): Promise<Json>;
  call(name: string, args?: Json): Promise<Said>;
}

async function open(extra: Partial<AppOptions> = {}): Promise<{ w: World; claude: Caller; gemini: Gemini }> {
  const w = await world(tmp.root, { gemini: true, ...extra });
  closers.push(() => w.r.close());
  const claude = await w.as("claude-ai", "claude-ai");
  return { w, claude, gemini: await geminiOn(w, claude) };
}

async function geminiOn(w: World, claude: Caller): Promise<Gemini> {
  const c = await connect(w.r, { redirectUri: "https://oauth-redirect.googleusercontent.com/r/notes-counterparts_ai", email: "dana@example.com", browser: claude.connected.browser, path: PATH });
  const send = async (method: string, params: Json = {}): Promise<Json> => {
    const a = await rpc(`${w.r.origin}${PATH}`, method, params, bearer(c.access));
    assert.equal(a.status, 200);
    heard.push(JSON.stringify(a.body));
    ours.push(JSON.stringify(a.body, (k, v: unknown) => (k !== "text" || typeof v !== "string" ? v : JSON.stringify(JSON.parse(v), (field, said: unknown) => (["title", "text", "who_may_be_told"].includes(field) ? undefined : said)))));
    return a.body;
  };
  return {
    connected: c,
    rpc: send,
    call: async (name, args = {}) => {
      const result = (await send("tools/call", { name, arguments: args }))["result"] as Json;
      assert.deepEqual(Object.keys(result).sort(), ["content", "isError"], "the text part only");
      const content = result["content"] as { type: string; text: string }[];
      assert.equal(content.length, 1);
      return { body: JSON.parse(content[0]!.text) as Json, isError: result["isError"] === true };
    },
  };
}

const notes = (s: Said): Json[] => s.body["notes"] as Json[];
const kept = async (c: Caller, args: Json): Promise<string> => {
  const r = (await c.call("remember", args)).structuredContent;
  assert.equal(r["stored"], true, JSON.stringify(r));
  return String(r["id"]);
};

/** What the doors behind say to an assistant, or of themselves: none of it may reach this address. */
const NEVER: readonly RegExp[] = [
  /settle it now|close it|give each one its level|write.?up|session[_ -]?end|handoff|self[_ -]?page|call `?wake|\bwake\b|pass the session|\bsession\b/i,
  /neighbours|semantic|salience|considered|storeSize|matched|strength|boundTo|bindNote|structuredContent|by meaning|CURRENT|claude-ai:|\bscope\b/,
  /counterparts:wake|\bdrm_|\brfl_|\bepi_|\bsch_|dream|reflection|chapter|recall|remember\b/i,
  /try once more|tell the person|internal error/i,
];
function clean(): void {
  assert.ok(heard.length > 0);
  for (const h of ours) for (const p of NEVER) assert.doesNotMatch(h, p);
  for (const h of heard) {
    for (const s of sessions) for (const part of [s, s.slice(0, 8)]) assert.ok(!h.includes(part), `a session id: ${h}`);
  }
}
const wake = async (c: Caller): Promise<string> => {
  const s = String((await c.call("wake")).structuredContent["session"]);
  sessions.push(s);
  return s;
};

describe("what is offered", () => {
  test("five tools, plain inputs, and the three that change something marked so; no other tool can be called", async () => {
    const { gemini } = await open();
    const init = (await gemini.rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "Gemini", version: "1" } }))["result"] as Json;
    assert.ok(String(init["instructions"]).length < 400);
    assert.deepEqual(init["capabilities"], { tools: { listChanged: false } });
    const tools = ((await gemini.rpc("tools/list"))["result"] as Json)["tools"] as Json[];
    assert.deepEqual(tools.map((t) => t["name"]), FIVE);
    for (const t of tools) {
      const schema = t["inputSchema"] as { properties: Record<string, Json> };
      assert.deepEqual(unportable(schema), []);
      for (const p of Object.values(schema.properties)) assert.ok(["string", "integer", "boolean"].includes(String(p["type"])));
      const writes = !["search_memories", "get_memory"].includes(String(t["name"]));
      assert.equal((t["annotations"] as Json)["destructiveHint"], writes);
      assert.equal((t["annotations"] as Json)["readOnlyHint"], !writes);
    }
    clean();
    const theirs = [...new Set([...CLAUDE_AI_TOOLS.map((t) => t.name as string), ...TOOL_NAMES, "note"])].filter((n) => !FIVE.includes(n));
    assert.equal(theirs.length, 12);
    for (const name of theirs) assert.equal(((await gemini.rpc("tools/call", { name, arguments: { text: "Sam grows beans by the shed.", question: "beans", mode: "facts" } }))["error"] as Json)["code"], -32601, name);
    for (const method of ["prompts/list", "prompts/get", "resources/list"]) assert.equal(((await gemini.rpc(method))["error"] as Json)["code"], -32601);
    assert.equal(((await gemini.rpc("tools/call", { name: "search_memories", arguments: ["beans"] }))["error"] as Json)["code"], -32602);
  });
});

describe("the five tools", () => {
  test("save, search, open, update, delete and undo, each by the note's own words and plain facts", async () => {
    const { gemini } = await open();
    const saved = await gemini.call("save_memory", { text: "Sam's bike is in the blue shed behind the mill.", title: "Where the bike is" });
    const id = String(saved.body["id"]);
    assert.deepEqual(saved, { body: { saved: true, id }, isError: false });
    const found = await gemini.call("search_memories", { query: "where is the bike" });
    const note = { id, title: "Where the bike is", text: "Sam's bike is in the blue shed behind the mill.", saved_on: "2026-03-03" };
    assert.deepEqual(found.body, { about: "Saved notes, in the words they were saved in. What a note says about who may be told still holds.", notes: [note], page: 1 });
    assert.deepEqual((await gemini.call("get_memory", { id })).body["note"], note);

    const updated = await gemini.call("update_memory", { id, text: "Sam's bike is in the red shed behind the mill now." });
    const next = String(updated.body["id"]);
    assert.deepEqual(updated.body, { updated: true, id: next, replaces: id, earlier_version: "kept" });
    assert.deepEqual((await gemini.call("get_memory", { id: next })).body["note"], { ...note, id: next, text: "Sam's bike is in the red shed behind the mill now." });
    assert.deepEqual((await gemini.call("get_memory", { id })).body["note"], { ...note, replaced_by: next }, "the earlier version is kept");
    assert.match(String((await gemini.call("update_memory", { id, text: "Sam's bike is in the green shed." })).body["message"]), /^Not updated: a newer version/);

    const apart = (await gemini.call("update_memory", { id: next, text: "Lee's violin lesson moved to Thursday evenings at the library." })).body;
    assert.deepEqual(apart, { updated: false, saved: true, id: apart["id"], message: "The new words were saved as a note of their own. The earlier note was left as it was, because the two look unrelated." });
    const gone = await gemini.call("delete_memory", { id: next });
    assert.deepEqual(Object.keys(gone.body), ["deleted", "id", "can_be_undone_until"]);
    assert.match(String(gone.body["can_be_undone_until"]), /^2026-03-04T/);
    assert.deepEqual(notes(await gemini.call("search_memories", { query: "red shed" })).filter((n) => n["id"] === next), []);
    assert.deepEqual((await gemini.call("get_memory", { id: next })).body, { found: false, message: "The note was not opened: there is no saved note with that id." });
    assert.deepEqual((await gemini.call("get_memory", { id })).body["note"], note, "a deleted version isn't named");
    assert.deepEqual((await gemini.call("delete_memory", { id: next, undo: true })).body, { restored: true, id: next });
    assert.deepEqual(((await gemini.call("get_memory", { id: next })).body["note"] as Json)["id"], next);
    clean();
  });

  test("a refusal says the thing was not done, and why", async () => {
    const { gemini } = await open();
    const id = String((await gemini.call("save_memory", { text: "Sam keeps the spare key under the third pot." })).body["id"]);
    const says = async (name: string, args: Json, field: string, why: RegExp): Promise<void> => {
      const r = await gemini.call(name, args);
      assert.equal(r.isError, true, name);
      assert.equal(r.body[field], false, JSON.stringify(r.body));
      assert.match(String(r.body["message"]), why);
    };
    await says("save_memory", {}, "saved", /^Not saved: there was no text/);
    await says("save_memory", { text: "ok" }, "saved", /^Not saved: the text was too short/);
    await says("save_memory", { text: "Sam keeps the spare key under the third pot." }, "saved", /^Not saved: a note with exactly these words is already saved/);
    const key = ["sk", "ant", "api03", "Zq7Rk2Vw9Lp4Xc8Nb3Mt6Hy1Jd5Gf0"].join("-");
    for (const secret of [key, "4111 1111 1111 1111"]) await says("save_memory", { text: secret }, "saved", /^Not saved: without the password, key or card number in it, nothing was left/);
    await says("save_memory", { text: "The ferry leaves from the north pier at noon.", title: key }, "saved", /^Not saved: the title held a password, key or card number/);
    await says("search_memories", {}, "searched", /^Nothing was searched/);
    await says("search_memories", { query: "key", page: 0 }, "searched", /^Nothing was searched/);
    await says("update_memory", { id }, "updated", /^Not updated: there was no text/);
    await says("delete_memory", { id, undo: "yes" }, "deleted", /^Not deleted: undo is/);
    await says("delete_memory", { id, undo: true }, "restored", /^Not brought back: that note is not deleted/);
    await says("delete_memory", { id: "mem_000000000000", undo: true }, "restored", /^Not brought back: there is no deleted note/);
    const part = await gemini.call("save_memory", { text: "Sam pays for the ferry with card 4111 1111 1111 1111 every summer." });
    assert.equal(part.body["left_out"], "A password, key or card number was taken out before saving; the rest was kept.");
    assert.ok(!heard.join("").includes("4111") && !heard.join("").includes(key));
    clean();
  });

  test("a call that throws is told in this address's words, a read apart from a write, and nothing of the error", async () => {
    const { w, gemini } = await open();
    await w.inside((s) => {
      const real = s.call.bind(s);
      s.call = async (name, args) => (name === "status" ? real(name, args) : Promise.reject(new Error("/private/path broke")));
    });
    assert.deepEqual((await gemini.call("search_memories", { query: "key" })).body, { searched: false, message: "Nothing was searched: something went wrong on the server." });
    assert.deepEqual((await gemini.call("save_memory", { text: "Sam grows beans by the shed." })).body, { message: "It isn't certain whether this was done: something went wrong on the server partway. A search shows what is saved." });
    clean();
    assert.ok(!heard.join("").includes("/private"));
  });

  test("the limiter's refusals: a search is not said to be a save, a save is, and a full memory can still be searched", async () => {
    const { gemini } = await open({ mcpLimits: { quotaBytes: 1, perMinute: 6 } });
    const full = await gemini.call("save_memory", { text: "Sam grows beans by the shed." });
    assert.equal(full.body["saved"], false);
    assert.match(String(full.body["message"]), /^Not saved: this memory is full/);
    assert.equal((await gemini.call("search_memories", { query: "beans" })).isError, false);
    for (let i = 0; i < 10; i++) {
      const r = await gemini.call("search_memories", { query: "beans" });
      if (!r.isError) continue;
      assert.deepEqual(Object.keys(r.body), ["searched", "message"]);
      assert.match(String(r.body["message"]), /^Nothing was searched: there were too many calls/);
      assert.match(String((await gemini.call("save_memory", { text: "Sam grows peas too, by the wall." })).body["message"]), /^Not saved: there were too many calls/);
      clean();
      return;
    }
    assert.fail("never limited");
  });

  test("memory off or paused: every tool says so, and how it comes back on; then it does", async () => {
    const { claude, gemini } = await open();
    const id = String((await gemini.call("save_memory", { text: "Sam grows beans by the shed." })).body["id"]);
    for (const mode of ["off", "pause"]) {
      const set = (await claude.call("scope", { mode })).structuredContent;
      assert.notEqual(set["ok"], false, JSON.stringify(set));
      for (const [name, args] of [["search_memories", { query: "beans" }], ["get_memory", { id }], ["save_memory", { text: "Sam grows peas too, by the wall." }], ["update_memory", { id, text: "Sam grows beans by the gate." }], ["delete_memory", { id }]] as const) {
        const r = await gemini.call(name, args);
        assert.equal(r.isError, true, name);
        assert.match(String(r.body["message"]), /: memory is off for this account\. It can be turned back on from Claude or ChatGPT, .* or by writing to support@counterparts\.ai\.$/);
      }
      await claude.call("scope", { mode: mode === "off" ? "on" : "resume" });
      assert.equal(notes(await gemini.call("search_memories", { query: "beans" })).length, 1);
    }
    clean();
  });
});

describe("what a result may hold", () => {
  test("three lived days: the person's notes come, and nothing of the counterpart's own, its nights or its conversations", async () => {
    const { w, claude, gemini } = await open();
    for (const d of await days(w, claude)) if (typeof d.result.structuredContent["session"] === "string") sessions.push(d.result.structuredContent["session"]);
    const s = await wake(claude);
    const own = [
      await kept(claude, { session: s, title: "How I sound", text: "I like the heron stories best, and I say so plainly.", about: "me" }),
      await kept(claude, { session: s, title: "The two of us", text: "Sam and I end every heron story with the same joke.", about: "us" }),
    ];
    const theirs = await kept(claude, { session: s, title: "Heron stories", text: "Sam tells heron stories to Lee on Sundays.", about: "owner", saidBy: "owner" });
    const all = await w.inside((srv) => srv.counterpart.store.list({}).map((id) => ({ id, type: srv.counterpart.store.row(id)!.type as string, about: srv.counterpart.store.row(id)!.about ?? null, source: srv.counterpart.store.row(id)!.source })));
    assert.ok(all.some((r) => r.type !== "memory") && all.some((r) => r.source === "episode"), "the scenario holds what must stay out");
    const queries = ["heron stories", "what colour is the fence", "paint shop", "what's still open", "where did we leave off last session", "what did we do yesterday", "who are you and how do you sound", "last night's dream", "what do you know about how this memory works", "paint day", "Saturday runs", "tea in the afternoon"];
    const seen = new Set<string>();
    for (const query of queries) {
      const r = await gemini.call("search_memories", { query });
      assert.equal(r.isError, false);
      for (const n of notes(r)) seen.add(String(n["id"]));
    }
    assert.ok(seen.has(theirs) && seen.size >= 6);
    for (const id of seen) {
      const row = all.find((r) => r.id === id)!;
      assert.equal(row.type, "memory");
      assert.ok(row.about !== "me" && row.about !== "us" && row.source !== "episode" && row.source !== "dreamed");
    }
    for (const id of own) assert.ok(!seen.has(id));
    // By id too, whatever kind of thing it names; and a title, a night or a list opens nothing.
    for (const r of all.filter((x) => x.type !== "memory" || x.about === "me" || x.about === "us" || x.source === "episode")) assert.equal((await gemini.call("get_memory", { id: r.id })).body["found"], false, r.id);
    for (const id of ["handoffs", "last dream", "manual", "deleted", "Heron stories", "still open"]) assert.equal((await gemini.call("get_memory", { id })).body["found"], false);
    clean();
  });

  test("a note that says who may not be told comes with it: whole, cut, asked by a newer version, or not shown at all", async () => {
    const { claude, gemini } = await open();
    const filler = "The boathouse needs new boards along the west wall, and the pump wants a gasket before spring. ".repeat(20);
    const short = await kept(claude, { title: "Boathouse party", text: "Sam plans a boathouse party in June. Please don't tell Lee.", about: "owner" });
    const long = await kept(claude, { title: "Boathouse repairs", text: `${filler}Please don't mention this to Mark.`, about: "owner" });
    const found = notes(await gemini.call("search_memories", { query: "boathouse" }));
    const of = (id: string): Json => found.find((n) => n["id"] === id)!;
    assert.match(String(of(short)["text"]), /Please don't tell Lee\.$/);
    assert.ok(String(of(long)["text"]).length <= SEARCH_TEXT_CHARS);
    assert.match(String(of(long)["cut"]), /start of a longer note/);
    assert.equal(of(long)["who_may_be_told"], "Please don't mention this to Mark.");
    const whole = (await gemini.call("get_memory", { id: long })).body["note"] as Json;
    assert.match(String(whole["text"]), /mention this to Mark\.$/);
    assert.equal(whole["cut"], undefined);
    // Asked only by the version that replaced it.
    const plain = await kept(claude, { title: "The lake house", text: "Sam is buying the lake house near the mill in May.", about: "owner" });
    const asks = await kept(claude, { title: "The lake house", text: "Sam is buying the lake house near the mill in July. Please don't tell Ana.", about: "owner", updates: plain, how: "changed" });
    const old = (await gemini.call("get_memory", { id: plain })).body["note"] as Json;
    assert.equal(old["replaced_by"], asks);
    assert.equal(old["who_may_be_told"], "Please don't tell Ana.");
    // Too much of it to say beside the start: neither title nor text, and it doesn't count as shown.
    const names = ["Lee", "Ana", "Mark", "Rosa", "Jo", "Max", "Ida", "Ben", "Cal", "Dot", "Eli", "Fay", "Gus", "Hal"];
    const much = await kept(claude, { title: "The surprise trip", text: `${"A surprise trip to the lighthouse is planned for the autumn. ".repeat(25)}${names.map((n) => `Please don't tell ${n} about the surprise trip.`).join(" ")}`, about: "owner" });
    const it = notes(await gemini.call("search_memories", { query: "surprise trip to the lighthouse" })).find((n) => n["id"] === much)!;
    assert.deepEqual(Object.keys(it).filter((k) => k === "title" || k === "text"), []);
    assert.match(String((await gemini.call("delete_memory", { id: much })).body["message"]), /Search for it first/);
    clean();
  });

  test("a night's merge of the person's notes comes; what a night dreamed or reflected doesn't, nor a starter note", async () => {
    const { w, gemini } = await open();
    const put = (body: string, source: string, ref: string, meta: Json = {}): Promise<string> =>
      w.inside((s) => s.counterpart.store.put({ type: "memory", kind: "fact", body, title: body.slice(0, 20), source: source as never, meta, origin: { ref }, about: "owner" }));
    const merged = await put("Sam mends the weathervane every spring and autumn.", "jot", "dream:drm_1", { mergedFrom: ["mem_1", "mem_2"] });
    const out = [await put("A weathervane turned into a heron.", "dreamed", "dream:drm_1", { dreamed: true }), await put("The weathervane is what Sam mends when sad.", "reflection", "reflection:rfl_1"), await put("The weathervane is a starter note.", "told", "told:1")];
    assert.deepEqual(notes(await gemini.call("search_memories", { query: "weathervane" })).map((n) => n["id"]), [merged]);
    for (const id of out) assert.equal((await gemini.call("get_memory", { id })).body["found"], false);
    clean();
  });

  test("a note deleted between the search and its result is not in it", async () => {
    const { w, claude, gemini } = await open();
    const id = await kept(claude, { title: "Otter spotting", text: "Sam saw two otters by the weir.", about: "owner" });
    await w.inside((s) => {
      const real = s.call.bind(s);
      s.call = async (name, args) => {
        const out = await real(name, args);
        if (name === "recall") holdForRemoval(s.counterpart.store, id);
        return out;
      };
    });
    assert.deepEqual(notes(await gemini.call("search_memories", { query: "otters by the weir" })), []);
  });
});

describe("whose call it is", () => {
  test("it joins no chat: not the live one's session, its shown notes, its notices, nor the account's marks", async () => {
    const { w, claude, gemini } = await open();
    const s = await wake(claude);
    const theirs = await kept(claude, { session: s, title: "Kiln day", text: "Sam fires the kiln on Fridays.", about: "owner" });
    await claude.call("recall", { session: s, ids: [theirs] });
    const binds = await w.inside((x) => x.counterpart.store.getMeta(CHAT_BINDS_KEY));
    await gemini.rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "Gemini", version: "1" } });
    // Shown to the claude.ai chat, not here.
    assert.match(String((await gemini.call("delete_memory", { id: theirs })).body["message"]), /^Not deleted: no note with that id was shown/);
    assert.match(String((await gemini.call("update_memory", { id: theirs, text: "Sam fires the kiln on Mondays now." })).body["message"]), /^Not updated: no note with that id was shown/);
    assert.deepEqual((await gemini.call("delete_memory", { id: "mem_000000000000" })).body, (await gemini.call("delete_memory", { id: theirs })).body, "one answer, whether or not it exists");
    const id = String((await gemini.call("save_memory", { text: "Sam's glaze recipe is in the green book." })).body["id"]);
    const row = await w.inside((x) => x.counterpart.store.row(id)!);
    assert.notEqual(row.origin_session, s);
    // Shown here, not to a claude.ai chat that names no session, whether one is live or none is.
    const loose = (await claude.call("delete_memory", { id })).structuredContent;
    assert.equal(loose["reason"], "not-shown");
    assert.equal((await gemini.call("delete_memory", { id })).body["deleted"], true);
    const after = await claude.call("recall", { session: s, question: "glaze recipe", mode: "facts" });
    assert.equal(after.structuredContent["heldForRemoval"], undefined);
    await w.inside((x) => {
      assert.equal(x.counterpart.store.getMeta(NO_NIGHT_CHAIN_SEEN_KEY), undefined);
      const seen = JSON.stringify(x.counterpart.store.getMeta(CHAT_BINDS_KEY) ?? null);
      assert.ok(!seen.includes("remember") || seen === JSON.stringify(binds ?? null));
    });
    clean();
  });

  test("another sign-in of the same account was shown nothing yet, and a refreshed one still was", async () => {
    const { w, claude, gemini } = await open();
    const id = String((await gemini.call("save_memory", { text: "Sam's glaze recipe is in the green book." })).body["id"]);
    const other = await geminiOn(w, claude);
    assert.equal((await other.call("delete_memory", { id })).isError, true);
    await other.call("search_memories", { query: "glaze recipe" });
    const c = other.connected;
    const res = await fetch(`${w.r.origin}/oauth/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: c.refresh, client_id: c.clientId }).toString() });
    const fresh = bearer(String(((await res.json()) as Json)["access_token"]));
    const gone = await rpc(`${w.r.origin}${PATH}`, "tools/call", { name: "delete_memory", arguments: { id } }, fresh);
    assert.match(JSON.stringify(gone.body), /can_be_undone_until/);
  });

  test("the record of what was shown has a time limit and size limits", () => {
    let now = 0;
    const all = new ShownThere(() => now);
    const one = all.of("g1");
    one.add("a");
    now = SHOWN_MS - 1;
    assert.equal(one.has("a"), true);
    now = SHOWN_MS;
    assert.equal(one.has("a"), false);
    one.add("a");
    for (let i = 0; i < SHOWN_MAX; i++) one.add(`n${String(i)}`);
    assert.equal(one.has("a"), false);
    assert.equal(one.has("n0"), true);
    for (let i = 0; i < CONNECTIONS_MAX; i++) all.of(`x${String(i)}`).add("a");
    assert.equal(one.has("n0"), false);
    all.of(undefined).add("a");
    assert.equal(all.of(undefined).has("a"), false);
  });
});
