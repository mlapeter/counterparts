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
import { copyFileSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";

import { moveUpExport } from "../../src/adapters/cli/move-up.js";
import { openServer } from "../../src/adapters/mcp/index.js";
import type { McpServer } from "../../src/adapters/mcp/index.js";
import type { SpawnPlan } from "../../src/adapters/spawn.js";
import { CARDS_ASK_KEY, CARDS_NIGHT_PREFIX, CARDS_TRIED_KEY } from "../../src/core/dream/index.js";
import { CARDS_SHOW_KEY, CARDS_WRITING_KEY, PERSON_CARD_PREFIX, isCardFact } from "../../src/core/person-card.js";
import { openDb } from "../../src/core/store/db.js";
import { DATABASE_FILE, Store } from "../../src/core/store/index.js";
import { SYNC_TABLES } from "../../src/core/sync/tables.js";
import { localDate } from "../../src/core/time.js";
import { MOVE_IN_CARDS_LEFT, MOVE_IN_WORDS } from "../src/move-in.js";
import { META_KEPT_HERE, NOT_COPIED, ROWS_OF_A_MEMORY, stageFile } from "../src/move-in-stage.js";
import { tenantDir } from "../src/tenants.js";
import { BAKERY, BEES, FACT_ORSOLYA, localWithCards } from "./cards-local.js";
import type { Local } from "./cards-local.js";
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

/** That store, and `export --move-up`'s file of it. */
async function exported(): Promise<Local & { file: string; said: number }> {
  const local = await localWithCards(tmp.root);
  const store = Store.open({ dir: local.dir, observer: true });
  try {
    const r = await moveUpExport(store, { file: join(tmp.root, "local", "up", "mine"), version: "0.0.1" });
    assert.equal(r.reason, "");
    return { ...local, file: r.file, said: r.memories };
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
  const local = await exported();
  assert.ok(local.card.includes(FACT_ORSOLYA) && local.card.includes(BEES), local.card);
  assert.ok(local.start.includes("People close by, from memory") && local.start.includes("A baker by trade, at the Quillfeather"), local.start);

  const r = await app();
  const me = await person(r, "owner@example.com");
  const res = await upload(r, me, local.file);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  // The answer says so once, with a count, and that no memory went with them.
  const words = String(res.body["words"]);
  assert.equal(words, MOVE_IN_WORDS.done(Number(res.body["memories"]), 2, 1));
  // And why the number is lower than the one the computer's export gave: said in the same line.
  assert.ok(words.includes(" Person cards aren't part of the online memory yet, so the 2 on your computer weren't brought over, which is why the number here is 1 lower than your computer gave (it counted the facts written on them); the memories they were written from were. "), words);
  // Three facts stayed behind; the computer had counted one (one was retired by its correction, one deleted in chat).
  assert.equal(local.said - Number(res.body["memories"]), 1, `${String(res.body["memories"])} here, ${String(local.said)} said on the computer`);
  // With cards that held no fact of a night's, the number is the computer's and nothing is said of it.
  assert.equal(MOVE_IN_CARDS_LEFT(1), "Person cards aren't part of the online memory yet, so the one on your computer wasn't brought over; the memories they were written from were.");

  const db = openDb(join(storeDirOf(r, me.storeId), "counterparts.sqlite"));
  try {
    // Neither switch, no card's record, nothing of a night's card run.
    const meta = db.all<{ key: string }>("SELECT key FROM meta").map((x) => x.key);
    assert.deepEqual(meta.filter((k) => k === CARDS_WRITING_KEY || k === CARDS_SHOW_KEY || k === CARDS_ASK_KEY || k === CARDS_TRIED_KEY || k.startsWith(PERSON_CARD_PREFIX) || k.startsWith(CARDS_NIGHT_PREFIX)), []);
    // No row a night wrote for a card, by the engine's own test of a row.
    const rows = db.all<{ id: string; body: string; meta: string }>("SELECT id, body, meta FROM memories");
    assert.deepEqual(rows.filter((x) => isCardFact(x)).map((x) => x.id), [local.lookalike], "only the owner's own memory that looks marked");
    // Every other memory, word for word: the ones the facts were written from, the one put on a card in a chat, the people's records.
    const here = new Map(rows.map((x) => [x.id, x.body]));
    for (const [id, body] of local.kept) assert.equal(here.get(id), body, id);
    assert.equal(here.size, local.kept.size);
    for (const p of local.people) assert.ok(here.has(p), "a person's record");
    assert.equal(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM memory_subjects WHERE via = 'named'")?.n, 7, "each memory's link to who it names");
    // The memory that corrected a night's fact came as a memory of its own: it no longer says which memory it
    // corrects (that one stayed behind), and the rest of what it carries is as it was.
    const fixed = JSON.parse(rows.find((x) => x.id === local.correction)?.meta ?? "null") as Record<string, unknown>;
    assert.ok(!("updates" in fixed) && !("updatesMethod" in fixed), JSON.stringify(fixed));
    assert.equal(fixed["source"], "authored");
    assert.ok(typeof fixed["origin"] === "object" && fixed["origin"] !== null);
    // And a memory that corrects one that did come keeps its pointer: only a pointer at a memory left behind goes.
    assert.equal((JSON.parse(rows.find((x) => x.id === local.amended)?.meta ?? "null") as Record<string, unknown>)["updates"], local.kite);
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
  // Stored, and nothing said of a card: this service has none (2026-12-31; until then it said they were switched off).
  assert.equal(saved["stored"], true, JSON.stringify(saved));
  assert.doesNotMatch(JSON.stringify(saved), /card/i);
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
    for (const key of [CARDS_WRITING_KEY, CARDS_SHOW_KEY, CARDS_ASK_KEY, CARDS_TRIED_KEY]) assert.ok(META_KEPT_HERE.includes(key), key);
  } finally {
    db.close();
  }
});

test("sync's own tables stay behind: an account never takes over which computer a store is, or what it has still to send", async () => {
  const from = join(tmp.root, "synced");
  const local = Store.open({ dir: from, snapshotsDir: join(tmp.root, "snaps") });
  const id = local.put({ type: "memory", kind: "fact", body: "The bread is proved overnight." });
  local.syncStep((t) => {
    t.turnOn();
    t.follow("log_x", 7);
    t.addUse({ memoryId: id, date: "2026-12-01", tier: "engaged", at: 1 });
    t.keepHere(id, "fenced", 1);
  });
  local.close();
  for (const t of SYNC_TABLES) assert.ok(NOT_COPIED.has(t), t);
  const scratch = join(tmp.root, "scratch");
  mkdirSync(scratch);
  copyFileSync(join(from, DATABASE_FILE), join(scratch, "up"));
  const staged = await stageFile(scratch, join(scratch, "up"), 1 << 30, { embed: false });
  assert.equal(staged.ok, true);
  const db = openDb(join(scratch, "stage", DATABASE_FILE));
  try {
    assert.equal(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM memories WHERE id = ?", id)?.n, 1);
    for (const t of SYNC_TABLES) assert.equal(db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${t}`)?.n, 0, t);
  } finally {
    db.close();
  }
});
