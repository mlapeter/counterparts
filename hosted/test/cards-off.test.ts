/**
 * NO PERSON CARDS ON HOSTED, WHATEVER A STORE'S SETTINGS SAY (2026-12-31), through the real doors.
 *
 * A local store made with person cards on (`cards-local.ts`: both switches, two people's card records, a night's
 * record and its ask, facts a night wrote, one the counterpart put on a card itself) is put under an existing
 * account as its own file, with no staging: a store that arrived before the move-in left cards behind. The same
 * file opened as a chat host without hosted's setting shows a card at a chat's start, so the store is one that would.
 *
 * What it holds, over `/mcp`, the account's pages, the dashboard's views and both downloads: no start shows a card,
 * no answer says a night's fact, a save for someone's card is an ordinary memory and says nothing of cards, no tool
 * writes a card or turns them on, and the store's switches, card records and facts are byte for byte what arrived.
 * It also pins what a leftover fact's own row reads as: a memory that opens by its id and is listed on the
 * dashboard and in the readable download, as on the hosted line before this, and nowhere else.
 *
 * Hermetic: a temp data root per test, removed after. Invented people.
 */
import assert from "node:assert/strict";
import { cpSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { inflateRawSync } from "node:zlib";

import { loadConfig, personCardsOption } from "../../src/adapters/config.js";
import { CLAUDE_AI_HOST } from "../../src/adapters/hosts.js";
import { openServer } from "../../src/adapters/mcp/index.js";
import type { McpServer } from "../../src/adapters/mcp/index.js";
import type { SpawnPlan } from "../../src/adapters/spawn.js";
import { CARDS_SHOW_KEY, CARDS_WRITING_KEY, cardsWriting, isCardFact } from "../../src/core/person-card.js";
import { CARDS_NAMED_HEADER, cardsShow } from "../../src/core/person-cards-show.js";
import { HOOKS_VERSION, HOOKS_WAKE_PATH } from "../src/hooks-door.js";
import { openDb } from "../../src/core/store/db.js";
import { localDate } from "../../src/core/time.js";
import { tenantDir } from "../src/tenants.js";
import { FACT_BENEDEK, FACT_ORSOLYA, FACT_RIDES, localWithCards, placeUnder } from "./cards-local.js";
import type { Local } from "./cards-local.js";
import { rpc, tempRoot, tool } from "./helpers.js";
import { bearer, connect, csrfOf, rig } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

type Json = Record<string, unknown>;

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("cards-off");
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

/** The words only a card has: each night's fact, less its full stop (a card's line at a start drops it). */
const NIGHT_WORDS = [FACT_ORSOLYA, FACT_BENEDEK, FACT_RIDES].map((f) => f.slice(0, -1));
/** Anything that reads as a card being shown or offered. */
const CARD_WORDS = new RegExp(`People close by|${CARDS_NAMED_HEADER}|person cards? (?:is|are) on|'s card\\b|their card\\b`, "i");

/** Everything of person cards a store's file holds: the switches, the records, a night's bookkeeping, the facts' rows, the shown-card log. */
function cardsIn(file: string): string {
  const db = openDb(file);
  try {
    const meta = db.all<{ key: string; value: string }>("SELECT key, value FROM meta WHERE key IN (?, ?) OR key LIKE 'person.card.%' OR key LIKE 'cards.%' ORDER BY key", CARDS_WRITING_KEY, CARDS_SHOW_KEY);
    const facts = db
      .all<{ id: string; body: string; meta: string; source: string | null; archived: number; superseded_by: string | null }>("SELECT id, body, meta, source, archived, superseded_by FROM memories ORDER BY id")
      .filter((x) => isCardFact(x) && x.source === "dreamed");
    const shown = db.get<{ n: number }>("SELECT COUNT(*) AS n FROM events WHERE name = 'person.cards.shown'")?.n ?? 0;
    return JSON.stringify({ meta, facts, shown });
  } finally {
    db.close();
  }
}

function unzip(buf: Buffer): Map<string, string> {
  let end = buf.length - 22;
  while (end >= 0 && buf.readUInt32LE(end) !== 0x06054b50) end--;
  assert.ok(end >= 0, "an end-of-central-directory record");
  const count = buf.readUInt16LE(end + 10);
  let at = buf.readUInt32LE(end + 16);
  const out = new Map<string, string>();
  for (let i = 0; i < count; i++) {
    const method = buf.readUInt16LE(at + 10);
    const size = buf.readUInt32LE(at + 20);
    const nameLen = buf.readUInt16LE(at + 28);
    const local = buf.readUInt32LE(at + 42);
    const name = buf.subarray(at + 46, at + 46 + nameLen).toString("utf8");
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + size);
    out.set(name, (method === 0 ? raw : inflateRawSync(raw)).toString("utf8"));
    at += 46 + nameLen + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32);
  }
  return out;
}

/** The file as a chat host with no such setting reads it: a card at the start, and a save that goes on one. On a copy. */
async function withoutTheSetting(local: Local): Promise<{ start: string; card: unknown }> {
  const dir = join(tmp.root, "control", "store");
  cpSync(local.dir, dir, { recursive: true });
  const server = openServer({ dir, host: CLAUDE_AI_HOST, env: {}, scopesFile: join(tmp.root, "control", "scopes.json"), lifecycle: { spawner: (_p: SpawnPlan) => ({ pid: 4242 }) }, manifestVersion: () => null });
  try {
    server.counterpart.rebrief({ budgetBytes: 9000, at: localDate(Date.now(), server.counterpart.store.zone()) });
    const woke = (await server.call("wake", {})).structuredContent;
    const saved = (await server.call("remember", { session: String(woke["session"]), kind: "person", text: "Orsolya sings alto in the Thursday choir.", saidBy: "owner", people: ["Orsolya"] })).structuredContent;
    return { start: String(woke["wake"]), card: saved["card"] };
  } finally {
    server.counterpart.close();
  }
}

test("a store that arrived with person cards on shows none on hosted, writes none, and keeps what it came with", async () => {
  const local = await localWithCards(tmp.root);
  const arrived = cardsIn(join(local.dir, "counterparts.sqlite"));
  const came = JSON.parse(arrived) as { meta: { key: string; value: string }[]; facts: { id: string }[]; shown: number };
  // The file is one that would show cards: both switches on, both records, a night's record, its ask, three facts.
  assert.equal(came.meta.find((m) => m.key === CARDS_WRITING_KEY)?.value, "on");
  assert.equal(came.meta.find((m) => m.key === CARDS_SHOW_KEY)?.value, "named-and-start");
  assert.equal(came.meta.filter((m) => m.key.startsWith("person.card.")).length, 2);
  assert.ok(came.meta.some((m) => m.key.startsWith("cards.night.")) && came.meta.some((m) => m.key === "cards.ask"));
  assert.equal(came.facts.length, 3);
  const open = await withoutTheSetting(local);
  assert.ok(open.start.includes("People close by, from memory") && open.start.includes(NIGHT_WORDS[0] as string), open.start);
  assert.deepEqual(open.card, { onCard: true, person: "Orsolya" });

  const r: Rig = await rig(tmp.root, { moveIn: true, hooksDoor: true });
  closers.push(() => r.close());
  const me = await connect(r, { email: "owner@example.com", invite: r.app.accounts.createInvite().code });
  const personId = r.app.accounts.sessionPerson([...me.browser.jar].find(([k]) => k.startsWith("cp_session|"))?.[1].v ?? null)!;
  const storeId = r.app.accounts.person(personId)!.storeId!;
  const mcp = `${r.origin}/mcp`;
  const auth = bearer(me.access);
  // An account that exists and has been used, then the file.
  await tool(mcp, "wake", {}, auth);
  await placeUnder(r, storeId, local, tmp.root);
  const file = join(tenantDir(r.app.tenants.root, storeId), "store", "counterparts.sqlite");
  assert.equal(cardsIn(file), arrived);
  const inside = <T>(fn: (s: McpServer) => T | Promise<T>): Promise<T> =>
    (r.app as unknown as { tenants: { withTenant: (id: string, o: object, f: (t: unknown, s: McpServer) => Promise<T>) => Promise<T> } }).tenants.withTenant(storeId, {}, async (_t, s) => fn(s));

  // Everything an AI or the person is told, kept to be read once more at the end.
  const said: string[] = [];
  const call = async (name: string, args: Json = {}): Promise<Json> => {
    const out = await tool(mcp, name, args, auth);
    said.push(`${name} ${JSON.stringify(args)}: ${JSON.stringify(out)}`);
    return out;
  };

  // A CHAT'S START, on a briefing composed now, and the next one after it.
  await inside((s) => {
    s.counterpart.rebrief({ budgetBytes: 9000, at: localDate(Date.now(), s.counterpart.store.zone()) });
    (s.counterpart as unknown as { reportedBudget: number | null }).reportedBudget = null;
  });
  const woke = await call("wake");
  const session = String(woke["session"]);
  assert.doesNotMatch(String(woke["wake"]), /People close by/);
  assert.ok(String(woke["wake"]).includes("Orsolya"), "what was remembered about her is still said");
  await call("wake");

  // THE HOOKS DOOR'S START (the cloud plugin's; it takes no prompt, so nobody is ever "just named" on hosted).
  const hooksKey = r.app.accounts.hooksKeys.issue(personId, "test");
  assert.ok(hooksKey.ok);
  for (const event of ["SessionStart", "UserPromptSubmit"]) {
    const res: Response = await fetch(`${r.origin}${HOOKS_WAKE_PATH}`, { method: "POST", headers: { "content-type": "application/json", ...bearer(hooksKey.key) }, body: JSON.stringify({ v: HOOKS_VERSION, event, budgetMs: 5000 }) });
    const text: string = await res.text();
    assert.equal(res.status, 200, text);
    said.push(`hooks ${event}: ${text}`);
  }
  assert.ok(said.some((a) => a.startsWith("hooks ") && a.includes("Counterparts memory")), "the hooks door gave a start");

  // RECALL, by question in each mode: the memories are found, a night's fact is not.
  const questions = ["what is Orsolya's trade, is she a baker at the Quillfeather?", "who is the organ tuner by the harbour?", "how does Orsolya get about, by bicycle?", "Orsolya", "Benedek"];
  for (const question of questions) {
    await call("recall", { session, question, mode: "facts" });
    await call("recall", { session, question });
    await call("recall", { session, question, mode: "meaning" });
  }
  assert.ok(said.some((a) => a.includes(local.bakery) && a.includes("Quillfeather bakery")), "the memory a fact was written from is found");
  for (const handle of ["still open", "coming up", "last night", "deleted", "manual"]) await call("recall", { session, handle });

  // A SAVE FOR SOMEONE'S CARD is an ordinary memory, and says nothing of cards (until 2026-12-31 it said they were
  // switched off: words about a thing this service doesn't have).
  const saved = await call("remember", { session, kind: "person", text: "Orsolya sings alto in the Thursday choir.", saidBy: "owner", people: ["Orsolya"] });
  assert.equal(saved["stored"], true, JSON.stringify(saved));
  assert.doesNotMatch(JSON.stringify(saved), /card/i);
  const atEnd = await call("session_end", { session, memories: [{ text: "Benedek mends accordions on the side.", kind: "person", people: ["Benedek"], saidBy: "owner" }] });
  assert.doesNotMatch(JSON.stringify(atEnd), /card/i);
  for (const name of ["status", "scope", "self_page"]) await call(name, { session });

  // NO TOOL WRITES A CARD OR TURNS THEM ON. The night's cards step is not served to a chat, with or without an answer.
  for (const args of [{ session, phase: "cards" }, { session, phase: "cards", people: [{ id: local.people[0], kind: "person", facts: [{ text: "Bakes before dawn.", from: [local.bakery] }] }] }]) {
    const out = await rpc(mcp, "tools/call", { name: "dream", arguments: args }, auth);
    const text = JSON.stringify(out.body);
    said.push(`dream ${JSON.stringify(args)}: ${text}`);
    assert.ok(text.includes('"reason":"night-run-only"') && text.includes('"stored":false'), text);
  }
  const listed = JSON.stringify((await rpc(mcp, "tools/list", {}, auth)).body);
  // Nor does `people` promise one: the field is described without its card sentence here.
  assert.match(listed, /each gets a person record\./);
  assert.doesNotMatch(listed, /their card/i);
  assert.doesNotMatch(listed, /"(?:cards?|personCards?|showCards?|cardsShow|cardsWriting)"\s*:/i, "no tool takes a cards setting");
  for (const key of [CARDS_WRITING_KEY, CARDS_SHOW_KEY]) assert.ok(!listed.includes(key), key);

  // THE PERSON'S OWN PAGES, and the dashboard's views.
  const account = await (await me.browser.go("/account")).text();
  said.push(`/account: ${account}`);
  const viewed = new Map<string, string>();
  for (const view of ["meta", "overview", "activity", "mind", "memories", "memories/list?limit=200", "search?q=baker", "search?q=Orsolya", `memory?id=${local.standing}`, "people", "subjects", `subject?id=${local.people[0] as string}`]) {
    const res = await me.browser.go(`/dashboard/api/${view}`);
    viewed.set(view, `${String(res.status)} ${await res.text()}`);
  }
  // No view of people's cards answers here, and no view says a card is on or shown.
  for (const view of ["people", "subjects", `subject?id=${local.people[0] as string}`]) assert.match(viewed.get(view) as string, /^404 /, view);
  for (const [view, body] of viewed) assert.doesNotMatch(body, CARD_WORDS, view);
  for (const view of ["meta", "overview", "activity", "mind"]) for (const words of NIGHT_WORDS) assert.ok(!(viewed.get(view) as string).includes(words), `${view}: ${words}`);

  // BOTH DOWNLOADS. The readable one says nothing of cards; the other is the store's own file, with what arrived in it.
  const whole = await me.browser.form("/account/export", { csrf: csrfOf(account) });
  assert.equal(whole.status, 200);
  assert.ok(Buffer.from(await whole.arrayBuffer()).length > 4096, "the store's file");
  const readable = await me.browser.form("/account/export-readable", { csrf: csrfOf(account) });
  assert.equal(readable.status, 200);
  const files = unzip(Buffer.from(await readable.arrayBuffer()));
  assert.ok([...files.values()].some((f) => f.includes("mustard-yellow")), "the readable copy has the memories");
  for (const [name, text] of files) {
    assert.doesNotMatch(text, CARD_WORDS, name);
    assert.doesNotMatch(text, /person\.card\.|dream\.cards|people\.cards\.show/, name);
  }

  // WHAT A LEFTOVER FACT'S OWN ROW READS AS. Not a card anywhere; as a memory, only where its id or the list of
  // all memories is asked for, as on the hosted line before this (which also said it at a chat's start; that is gone).
  const everything = said.join("\n");
  for (const words of NIGHT_WORDS) assert.ok(!everything.includes(words), `a night's fact was said: ${words}`);
  assert.doesNotMatch(everything, CARD_WORDS);
  const byId = await tool(mcp, "recall", { session, ids: [local.standing, local.corrected] }, auth);
  assert.deepEqual((byId["perId"] as Json[]).map((x) => x["reason"]), ["expanded", "handle-unknown"], JSON.stringify(byId));
  assert.ok(JSON.stringify(byId).includes(NIGHT_WORDS[0] as string));
  assert.ok((viewed.get("memories/list?limit=200") as string).includes(NIGHT_WORDS[0] as string));
  assert.ok((viewed.get(`memory?id=${local.standing}`) as string).includes(NIGHT_WORDS[0] as string));
  assert.ok([...files.values()].some((f) => f.includes(NIGHT_WORDS[0] as string)), "the readable copy lists its row among the memories, as before");

  // THE SETTING IS HOSTED'S, NOT THE STORE'S: the store still says on, hosted reads off, and its worker is told the same.
  assert.deepEqual(await inside((s) => [cardsWriting(s.counterpart.store), cardsShow(s.counterpart.store), s.counterpart.store.onCardIds().size]), ["off", "off", 0]);
  const config = loadConfig(JSON.parse(readFileSync(join(tenantDir(r.app.tenants.root, storeId), "config.json"), "utf8")));
  assert.equal(config.ok, true);
  assert.deepEqual(personCardsOption(config.config), { personCards: "off" });

  // AND NOTHING OF THE CARDS WAS WRITTEN, REMOVED OR TURNED: the switches, the records, a night's bookkeeping, each
  // fact's row and the log of cards shown are what arrived.
  await r.app.tenants.close(storeId);
  assert.equal(cardsIn(file), arrived);
  const db = openDb(file);
  try {
    assert.equal(db.get<{ value: string }>("SELECT value FROM meta WHERE key = ?", CARDS_WRITING_KEY)?.value, "on");
    assert.equal(db.get<{ value: string }>("SELECT value FROM meta WHERE key = ?", CARDS_SHOW_KEY)?.value, "named-and-start");
    // The memory saved for her card is an ordinary one, on no card's record.
    const records = JSON.stringify(db.all("SELECT value FROM meta WHERE key LIKE 'person.card.%'"));
    assert.ok(!records.includes(String(saved["id"])));
    assert.ok(records.includes(local.standing) && db.get<{ body: string }>("SELECT body FROM memories WHERE id = ?", String(saved["id"]))?.body.includes("Thursday choir"));
  } finally {
    db.close();
  }
});
