/**
 * A MOVE-IN LEAVES PERSON CARDS BEHIND (2026-12-31), through the real door.
 *
 * A local store made with person cards on (people named over the memory server, the night's cards step writing
 * facts as a night child does, a fact the counterpart put on a card itself, a memory deleted in chat with the fact
 * written from it), then `export --move-up`'s own function, then the account page's upload through `createApp`.
 *
 * What it holds: hosted has neither switch, no card's record, no fact a night wrote for a card and no row that goes
 * with one; every other memory, each person's record and each memory's link to them arrived; a chat's start shows no
 * cards and a `kind: person` save says they are off; the answer says, with a count, that the cards stayed behind.
 * And a store with no cards moves in with the words it always had.
 *
 * Hermetic: a temp data root per test, removed after. Invented people.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";

import { moveUpExport } from "../../src/adapters/cli/move-up.js";
import { CLAUDE_AI_HOST } from "../../src/adapters/hosts.js";
import { McpServer, openServer } from "../../src/adapters/mcp/index.js";
import type { SpawnPlan } from "../../src/adapters/spawn.js";
import { CARDS_ASK_KEY, CARDS_NIGHT_PREFIX } from "../../src/core/dream/index.js";
import { CARDS_SHOW_KEY, CARDS_WRITING_KEY, PERSON_CARD_PREFIX, isCardFact, readPersonCard, setCardsWriting } from "../../src/core/person-card.js";
import { openDb } from "../../src/core/store/db.js";
import { Store } from "../../src/core/store/index.js";
import { localDate } from "../../src/core/time.js";
import { MOVE_IN_CARDS_LEFT, MOVE_IN_WORDS } from "../src/move-in.js";
import { META_KEPT_HERE, ROWS_OF_A_MEMORY } from "../src/move-in-stage.js";
import { tenantDir } from "../src/tenants.js";
import { tempRoot, tool } from "./helpers.js";
import { bearer, connect, csrfOf, rig } from "./oauth-rig.js";
import type { Browser, Rig } from "./oauth-rig.js";

type Json = Record<string, unknown>;

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("move-in-cards");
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

const BAKERY = "Orsolya kneads the rye at the Quillfeather bakery before dawn.";
const BICYCLE = "Orsolya rides a mustard-yellow bicycle with a wicker basket.";
const BEES = "Orsolya keeps bees on the allotment roof.";
const ORGAN = "Benedek tunes the organ at the harbour chapel every autumn.";
const KITE = "Benedek flies a box kite off the harbour wall.";
/** The night's own sentences: words no memory has, so a search of the files for them finds only a card's fact. */
const FACT_ORSOLYA = "A baker by trade, at the Quillfeather.";
const FACT_BENEDEK = "An organ tuner, by the harbour.";
const LOOKALIKE = "Orsolya lent me her copy of the tide tables.";

interface Local {
  readonly file: string;
  /** Every row a night wrote for a card. */
  readonly facts: string[];
  /** Every other memory row, by id, with its words. */
  readonly kept: Map<string, string>;
  readonly people: string[];
  readonly bakery: string;
  readonly organ: string;
  /** One person's card as the computer shows it, and a chat's start there. */
  readonly card: string;
  readonly start: string;
  readonly lookalike: string;
}

/** A local store with person cards on, lived in a little, and `export --move-up`'s file of it. */
async function localWithCards(): Promise<Local> {
  const dir = join(tmp.root, "local", "store");
  const server = openServer({ dir, host: "claude-code", env: {}, scopesFile: join(tmp.root, "local", "scopes.json"), lifecycle: { spawner: (_p: SpawnPlan) => ({ pid: 4242 }) }, manifestVersion: () => null });
  let bakery = "";
  let organ = "";
  let card = "";
  let start = "";
  let lookalike = "";
  try {
    const store = server.counterpart.store;
    setCardsWriting(store, "on");
    store.setMeta(CARDS_SHOW_KEY, "named-and-start");
    const keep = async (args: Json): Promise<Json> => {
      const r = await server.call("remember", { session: "s1", saidBy: "owner", ...args });
      assert.equal(r.isError ?? false, false, JSON.stringify(r.structuredContent));
      return r.structuredContent;
    };
    bakery = String((await keep({ text: BAKERY, people: ["Orsolya"] }))["id"]);
    const bicycle = String((await keep({ text: BICYCLE, people: ["Orsolya"] }))["id"]);
    organ = String((await keep({ text: ORGAN, people: ["Benedek"] }))["id"]);
    await keep({ text: KITE, people: ["Benedek"] });
    const personOf = (memory: string): string => store.subjectLinksOf(memory).find((l) => l.via === "named")?.subjectId ?? "";
    const [orsolya, benedek] = [personOf(bakery), personOf(organ)];
    assert.match(orsolya, /^sch_/);
    assert.match(benedek, /^sch_/);

    // The night's cards step, as a night child is served it.
    const host = server as unknown as { scope: string; registryDir: string };
    const child = new McpServer({ counterpart: server.counterpart, session: "s-night", scope: host.scope, registryDir: host.registryDir, env: { COUNTERPARTS_NIGHT_CHILD: "cards", COUNTERPARTS_NIGHT_RUN: "nrn_move_in_cards" } });
    await child.call("dream", { session: "s-night", phase: "cards" });
    const wrote = (
      await child.call("dream", {
        session: "s-night",
        phase: "cards",
        people: [
          { id: orsolya, kind: "person", facts: [{ text: FACT_ORSOLYA, from: [bakery] }], best: [bicycle] },
          { id: benedek, kind: "person", facts: [{ text: FACT_BENEDEK, from: [organ] }] },
        ],
      })
    ).structuredContent;
    assert.equal(wrote["facts"], 2, JSON.stringify(wrote));
    // One the counterpart puts on her card itself: an ordinary memory, on the card by the card's record alone.
    const own = await keep({ kind: "person", text: BEES, people: ["Orsolya"] });
    assert.deepEqual(own["card"], { onCard: true, person: "Orsolya" }, JSON.stringify(own));
    // Her card, on the computer: the night's fact and the counterpart's own.
    card = JSON.stringify(readPersonCard(store, orsolya));
    // And shown at a chat's start, which leaves a line in the log naming the facts by id.
    server.counterpart.rebrief({ budgetBytes: 9000, at: localDate(Date.now(), store.zone()) });
    const chat = new McpServer({ counterpart: server.counterpart, session: "s-chat", scope: host.scope, registryDir: host.registryDir, env: {}, host: CLAUDE_AI_HOST });
    start = String((await chat.call("wake", {})).structuredContent["wake"]);
    // A memory of the owner's own that only looks marked: a card's fact by one of the engine's two tests, not both.
    lookalike = store.put({ type: "memory", kind: "person", body: LOOKALIKE, source: "authored", meta: { card: { person: orsolya, run: "none", at: {} } } });
    // And a memory deleted in chat, waiting out its day: the fact written from it waits with it.
    await server.call("recall", { session: "s1", ids: [organ] });
    assert.ok(JSON.stringify((await server.call("remember", { session: "s1", remove: { id: organ } })).structuredContent).includes('"held"'));
  } finally {
    server.counterpart.close();
  }
  const db = openDb(join(dir, "counterparts.sqlite"));
  const facts: string[] = [];
  const kept = new Map<string, string>();
  const people: string[] = [];
  try {
    for (const r of db.all<{ id: string; type: string; kind: string; body: string; meta: string; source: string | null }>("SELECT id, type, kind, body, meta, source FROM memories")) {
      if (isCardFact(r) && r.source === "dreamed") facts.push(r.id);
      else kept.set(r.id, r.body);
      if (r.type === "schema" && r.kind === "person") people.push(r.id);
    }
    // The fixture is what it says: switches, records, a night's record, and the held fact's own hold.
    const meta = new Set(db.all<{ key: string }>("SELECT key FROM meta").map((r) => r.key));
    assert.ok(meta.has(CARDS_WRITING_KEY) && meta.has(CARDS_SHOW_KEY) && meta.has(CARDS_ASK_KEY));
    assert.equal([...meta].filter((k) => k.startsWith(PERSON_CARD_PREFIX)).length, 2);
    assert.ok([...meta].some((k) => k.startsWith(CARDS_NIGHT_PREFIX)));
    assert.equal(facts.length, 2);
    assert.equal(people.length, 2);
    assert.ok((db.get<{ n: number }>("SELECT COUNT(*) AS n FROM events WHERE name = 'person.cards.shown' AND instr(payload, ?) > 0", facts[0])?.n ?? 0) > 0, "the log names a fact shown");
    assert.ok((db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM removal_record WHERE memory_id IN (${facts.map(() => "?").join(", ")})`, ...facts)?.n ?? 0) > 0, "the held fact has its own hold row");
  } finally {
    db.close();
  }
  const store = Store.open({ dir, observer: true });
  try {
    const r = await moveUpExport(store, { file: join(tmp.root, "local", "up", "mine"), version: "0.0.1" });
    assert.equal(r.reason, "");
    return { file: r.file, facts, kept, people, bakery, organ, card, start, lookalike };
  } finally {
    store.close();
  }
}

interface Person {
  browser: Browser;
  access: string;
  storeId: string;
  personId: string;
}

async function app(): Promise<Rig> {
  const r = await rig(tmp.root, { moveIn: true });
  closers.push(() => r.close());
  return r;
}

async function person(r: Rig, email: string): Promise<Person> {
  const c = await connect(r, { email, invite: r.app.accounts.createInvite().code });
  const personId = r.app.accounts.sessionPerson([...c.browser.jar].find(([k]) => k.startsWith("cp_session|"))?.[1].v ?? null)!;
  return { browser: c.browser, access: c.access, personId, storeId: r.app.accounts.person(personId)!.storeId! };
}

/** The page's request, as its script sends it. */
async function upload(r: Rig, me: Person, file: string): Promise<{ status: number; body: Json }> {
  const token = csrfOf(await (await me.browser.go("/account")).text());
  const res = await me.browser.go("/account/import", { method: "POST", headers: { origin: r.origin, "content-type": "application/octet-stream", "x-csrf-token": token }, body: new Uint8Array(readFileSync(file)) });
  return { status: res.status, body: JSON.parse(await res.text()) as Json };
}

const storeDirOf = (r: Rig, storeId: string): string => join(tenantDir(r.app.tenants.root, storeId), "store");
const inside = <T>(r: Rig, storeId: string, fn: (s: McpServer) => T | Promise<T>): Promise<T> =>
  (r.app as unknown as { tenants: { withTenant: (id: string, o: object, f: (t: unknown, s: McpServer) => Promise<T>) => Promise<T> } }).tenants.withTenant(storeId, {}, async (_t, s) => fn(s));

test("a memory with person cards moves in without them: no switch, no record, no fact a night wrote, and every memory there", async () => {
  const local = await localWithCards();
  assert.ok(local.card.includes(FACT_ORSOLYA) && local.card.includes(BEES), local.card);
  assert.ok(local.start.includes("People close by, from memory") && local.start.includes("A baker by trade, at the Quillfeather"), local.start);

  const r = await app();
  const me = await person(r, "owner@example.com");
  const res = await upload(r, me, local.file);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  // The answer says so once, with a count, and that no memory went with them.
  const words = String(res.body["words"]);
  assert.equal(words, MOVE_IN_WORDS.done(Number(res.body["memories"]), 2));
  assert.ok(words.includes(" Person cards aren't part of the online memory yet, so the 2 on your computer weren't brought over; the memories they were written from were. "), words);
  assert.equal(MOVE_IN_CARDS_LEFT(1), "Person cards aren't part of the online memory yet, so the one on your computer wasn't brought over; the memories they were written from were.");

  const db = openDb(join(storeDirOf(r, me.storeId), "counterparts.sqlite"));
  try {
    // Neither switch, no card's record, nothing of a night's card run.
    const meta = db.all<{ key: string }>("SELECT key FROM meta").map((x) => x.key);
    assert.deepEqual(meta.filter((k) => k === CARDS_WRITING_KEY || k === CARDS_SHOW_KEY || k === CARDS_ASK_KEY || k.startsWith(PERSON_CARD_PREFIX) || k.startsWith(CARDS_NIGHT_PREFIX)), []);
    // No row a night wrote for a card, by the engine's own test of a row.
    const rows = db.all<{ id: string; body: string; meta: string }>("SELECT id, body, meta FROM memories");
    assert.deepEqual(rows.filter((x) => isCardFact(x)).map((x) => x.id), [local.lookalike], "only the owner's own memory that looks marked");
    // Every other memory, word for word: the ones the facts were written from, the one put on a card in a chat, the people's records.
    const here = new Map(rows.map((x) => [x.id, x.body]));
    for (const [id, body] of local.kept) assert.equal(here.get(id), body, id);
    assert.equal(here.size, local.kept.size);
    for (const p of local.people) assert.ok(here.has(p), "a person's record");
    assert.equal(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM memory_subjects WHERE via = 'named'")?.n, 5, "each memory's link to who it names");
    // Nothing that went with a fact: its id is in no column of any table, the settings among them.
    for (const t of db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").map((x) => x.name)) {
      for (const c of db.all<{ name: string }>(`PRAGMA table_info("${t}")`).map((x) => x.name)) {
        for (const fact of local.facts) {
          const n = db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM "${t}" WHERE instr(CAST("${c}" AS TEXT), ?) > 0`, fact)?.n ?? 0;
          assert.equal(n, 0, `a card fact's id in ${t}.${c}`);
        }
      }
    }
    // The memory deleted on the computer is still waiting out its day here, by its own hold.
    assert.ok((db.get<{ n: number }>("SELECT COUNT(*) AS n FROM removal_record WHERE memory_id = ?", local.organ)?.n ?? 0) > 0);
    assert.deepEqual(db.all("PRAGMA foreign_key_check"), []);
    assert.deepEqual(db.all<{ integrity_check: string }>("PRAGMA integrity_check").map((x) => x.integrity_check), ["ok"]);
  } finally {
    db.close();
  }
  // The night's own sentences are in none of the store's files.
  const files: string[] = [];
  const walk = (dir: string): void => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) walk(join(dir, e.name));
      else files.push(readFileSync(join(dir, e.name)).toString("latin1"));
    }
  };
  walk(tenantDir(r.app.tenants.root, me.storeId));
  const disk = files.join("\n");
  for (const gone of ["baker by trade", "organ tuner"]) assert.ok(!disk.includes(gone), `"${gone}" is in the store's files`);
  assert.ok(disk.includes("mustard-yellow"));

  // Over /mcp (`cards-delete-hold.test.ts` shows this same start with a card on it): a chat's start has no cards, a fact's id opens nothing, the memory it was written from is found, and
  // a memory saved for someone's card is an ordinary memory, told so.
  const mcp = `${r.origin}/mcp`;
  await inside(r, me.storeId, (s) => {
    s.counterpart.rebrief({ budgetBytes: 9000, at: localDate(Date.now(), s.counterpart.store.zone()) });
    (s.counterpart as unknown as { reportedBudget: number | null }).reportedBudget = null;
  });
  const woke = await tool(mcp, "wake", {}, bearer(me.access));
  const session = String(woke["session"]);
  assert.doesNotMatch(String(woke["wake"]), /People close by/);
  assert.ok(String(woke["wake"]).includes("Orsolya"), "what was remembered about her is still said");
  const byId = await tool(mcp, "recall", { session, ids: [local.facts[0]] }, bearer(me.access));
  assert.equal(byId["reason"], "handle-unknown", JSON.stringify(byId));
  const found = JSON.stringify(await tool(mcp, "recall", { session, question: "where does Orsolya work, which bakery?", mode: "facts" }, bearer(me.access)));
  assert.ok(found.includes(local.bakery) && found.includes("Quillfeather"), found);
  assert.ok(!found.includes("baker by trade"), found);
  const saved = await tool(mcp, "remember", { session, kind: "person", text: "Orsolya sings alto in the Thursday choir.", saidBy: "owner", people: ["Orsolya"] }, bearer(me.access));
  assert.deepEqual(saved["card"], { onCard: false, person: "Orsolya", note: "Saved as an ordinary memory, not on a card: person cards are switched off." }, JSON.stringify(saved));
  // Her record came with the memory: the new one is linked to it, and no second record was made.
  const linked = await inside(r, me.storeId, (s) => s.counterpart.store.subjectLinksOf(String(saved["id"])).filter((l) => l.via === "named").map((l) => l.subjectId));
  assert.equal(linked.length, 1);
  assert.ok(local.people.includes(linked[0] as string), JSON.stringify(saved));

  const audit = openDb(join(tmp.root, "data", "control", "accounts.sqlite"));
  try {
    assert.match(String(audit.get<{ detail: string }>("SELECT detail FROM audit WHERE person_id = ? AND action = 'store.imported'", me.personId)?.detail), /^\d+ memories, \d+ bytes, 2 person cards left behind$/);
  } finally {
    audit.close();
  }
});

test("a memory with no person cards moves in with the words it always had", async () => {
  const dir = join(tmp.root, "plain", "store");
  const server = openServer({ dir, host: "claude-code", env: {}, scopesFile: join(tmp.root, "plain", "scopes.json"), lifecycle: { spawner: (_p: SpawnPlan) => ({ pid: 4242 }) }, manifestVersion: () => null });
  try {
    // Someone named, and a memory about a person: neither is a card.
    await server.call("remember", { session: "s1", saidBy: "owner", text: BAKERY, people: ["Orsolya"] });
    await server.call("remember", { session: "s1", saidBy: "owner", kind: "person", text: BEES, people: ["Orsolya"] });
  } finally {
    server.counterpart.close();
  }
  const store = Store.open({ dir, observer: true });
  let file: string;
  try {
    file = (await moveUpExport(store, { file: join(tmp.root, "plain", "up", "mine"), version: "0.0.1" })).file;
  } finally {
    store.close();
  }
  const r = await app();
  const me = await person(r, "owner@example.com");
  const res = await upload(r, me, file);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body["words"], MOVE_IN_WORDS.done(Number(res.body["memories"])));
  assert.doesNotMatch(String(res.body["words"]), /[Pp]erson cards/);
  assert.deepEqual(Object.keys(res.body).sort(), ["memories", "ok", "words"]);
});

test("every table that keeps rows by a memory's id is one the move-in knows goes with its memory", () => {
  const dir = join(tmp.root, "schema");
  Store.open({ dir }).close();
  const db = openDb(join(dir, "counterparts.sqlite"));
  try {
    const tables = db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").map((x) => x.name);
    const withId = tables.filter((t) => db.all<{ name: string }>(`PRAGMA table_info("${t}")`).some((c) => c.name === "memory_id"));
    assert.ok(withId.length > 8);
    assert.deepEqual(withId.filter((t) => !(ROWS_OF_A_MEMORY[t] ?? []).includes("memory_id")), []);
    // And every table a memory is declared the parent of.
    for (const t of tables) {
      for (const fk of db.all<{ table: string; from: string }>(`PRAGMA foreign_key_list("${t}")`)) {
        if (fk.table !== "memories" || (t === "memories" && fk.from === "superseded_by") || (t === "versions" && fk.from === "successor_id")) continue;
        assert.ok((ROWS_OF_A_MEMORY[t] ?? []).includes(fk.from), `${t}.${fk.from}`);
      }
    }
    for (const key of [CARDS_WRITING_KEY, CARDS_SHOW_KEY]) assert.ok(META_KEPT_HERE.includes(key), key);
  } finally {
    db.close();
  }
});
