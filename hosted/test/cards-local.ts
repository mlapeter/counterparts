/**
 * A LOCAL STORE WITH PERSON CARDS ON, lived in a little (2026-12-31): what two hosted tests start from.
 *
 * People named over the memory server, the night's cards step writing facts as a night child does, a fact the
 * counterpart put on a card itself, a card shown at a chat's start, a memory that corrects a fact the night wrote,
 * and a memory deleted in chat with the fact written from it. `move-in-cards.test.ts` exports it and moves it in;
 * `cards-off.test.ts` puts the file itself under an account, as a store that arrived before the move-in left
 * cards behind.
 *
 * Hermetic: everything under the root the caller made and removes. Invented people.
 */
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, statSync } from "node:fs";
import { join } from "node:path";

import { CLAUDE_AI_HOST } from "../../src/adapters/hosts.js";
import { McpServer, openServer } from "../../src/adapters/mcp/index.js";
import type { SpawnPlan } from "../../src/adapters/spawn.js";
import { CARDS_ASK_KEY, CARDS_NIGHT_PREFIX, CARDS_TRIED_KEY } from "../../src/core/dream/index.js";
import { CARDS_SHOW_KEY, CARDS_WRITING_KEY, PERSON_CARD_PREFIX, isCardFact, readPersonCard, setCardsWriting } from "../../src/core/person-card.js";
import { openDb } from "../../src/core/store/db.js";
import { localDate } from "../../src/core/time.js";
import { swapIn } from "../src/move-in.js";
import type { Rig } from "./oauth-rig.js";

type Json = Record<string, unknown>;

export const BAKERY = "Orsolya kneads the rye at the Quillfeather bakery before dawn.";
export const BICYCLE = "Orsolya rides a mustard-yellow bicycle with a wicker basket.";
export const BEES = "Orsolya keeps bees on the allotment roof.";
export const ORGAN = "Benedek tunes the organ at the harbour chapel every autumn.";
export const KITE = "Benedek flies a box kite off the harbour wall.";
/** The night's own sentences: words no memory has, so a search of the files for them finds only a card's fact. */
export const FACT_ORSOLYA = "A baker by trade, at the Quillfeather.";
export const FACT_BENEDEK = "An organ tuner, by the harbour.";
export const FACT_RIDES = "Gets about by bicycle, basket and all.";
/** Said in a session, over a fact the night wrote: it takes that fact's place on her card. */
export const CORRECTION = "Orsolya no longer gets about by bicycle, basket and all: she sold it and goes on foot.";
export const LOOKALIKE = "Orsolya lent me her copy of the tide tables.";

export interface Local {
  /** The store's directory, closed. */
  readonly dir: string;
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
  /** The memory that corrected a night's fact, and the fact it corrected (one of `facts`, retired by it). */
  readonly correction: string;
  readonly corrected: string;
  /** A memory that changes the kite memory, which stays: its pointer is at a memory that is no card's fact. */
  readonly amended: string;
  readonly kite: string;
  /** A night's fact still on her card when the store was closed. */
  readonly standing: string;
}

/** A local store with person cards on, lived in a little, closed. */
export async function localWithCards(root: string): Promise<Local> {
  const dir = join(root, "local", "store");
  const server = openServer({ dir, host: "claude-code", env: {}, scopesFile: join(root, "local", "scopes.json"), lifecycle: { spawner: (_p: SpawnPlan) => ({ pid: 4242 }) }, manifestVersion: () => null });
  let bakery = "";
  let organ = "";
  let card = "";
  let start = "";
  let lookalike = "";
  let correction = "";
  let corrected = "";
  let standing = "";
  let amended = "";
  let kite = "";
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
    kite = String((await keep({ text: KITE, people: ["Benedek"] }))["id"]);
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
          { id: orsolya, kind: "person", facts: [{ text: FACT_ORSOLYA, from: [bakery] }, { text: FACT_RIDES, from: [bicycle] }], best: [bicycle] },
          { id: benedek, kind: "person", facts: [{ text: FACT_BENEDEK, from: [organ] }] },
        ],
      })
    ).structuredContent;
    assert.equal(wrote["facts"], 3, JSON.stringify(wrote));
    const factOf = (words: string): string => store.memoryTextsSince(0).find((m) => m.body === words)?.id ?? "";
    standing = factOf(FACT_ORSOLYA);
    corrected = factOf(FACT_RIDES);
    assert.ok(standing.length > 0 && corrected.length > 0);
    // A full read of one person begun and not finished, as a night records it (set by hand: person ids and times only).
    store.setMeta(CARDS_TRIED_KEY, JSON.stringify({ [benedek]: Date.now() }));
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
    // A night's fact put right in a session: the new memory names the fact it corrects, and the fact is retired.
    await server.call("recall", { session: "s1", ids: [corrected] });
    const put = await keep({ text: CORRECTION, updates: corrected, how: "corrected", people: ["Orsolya"] });
    correction = String(put["id"]);
    assert.equal((put["card"] as Json | undefined)?.["replaced"], corrected, JSON.stringify(put));
    assert.equal((JSON.parse(store.row(correction)?.meta ?? "{}") as Json)["updates"], corrected);
    // And an ordinary memory changed by a newer one, the usual way.
    await server.call("recall", { session: "s1", ids: [kite] });
    amended = String((await keep({ text: "Benedek flies a red box kite off the harbour wall on windy Sundays.", updates: kite, how: "changed", people: ["Benedek"] }))["id"]);
    assert.equal((JSON.parse(store.row(amended)?.meta ?? "{}") as Json)["updates"], kite);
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
    assert.ok(meta.has(CARDS_WRITING_KEY) && meta.has(CARDS_SHOW_KEY) && meta.has(CARDS_ASK_KEY) && meta.has(CARDS_TRIED_KEY));
    assert.equal([...meta].filter((k) => k.startsWith(PERSON_CARD_PREFIX)).length, 2);
    assert.ok([...meta].some((k) => k.startsWith(CARDS_NIGHT_PREFIX)));
    assert.equal(facts.length, 3);
    assert.equal(people.length, 2);
    assert.ok((db.get<{ n: number }>("SELECT COUNT(*) AS n FROM events WHERE name = 'person.cards.shown' AND instr(payload, ?) > 0", facts[0])?.n ?? 0) > 0, "the log names a fact shown");
    assert.ok((db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM removal_record WHERE memory_id IN (${facts.map(() => "?").join(", ")})`, ...facts)?.n ?? 0) > 0, "the held fact has its own hold row");
  } finally {
    db.close();
  }
  return { dir, facts, kept, people, bakery, organ, card, start, lookalike, correction, corrected, standing, amended, kite };
}

/**
 * THAT STORE'S OWN FILE, UNDER AN ACCOUNT, with no staging: a copy of the database goes where the account's is by
 * the app's own swap (`move-in.ts#swapIn`), as a store that arrived before the move-in left cards behind. Its
 * switches, cards' records and facts are all in it.
 */
export async function placeUnder(r: Rig, storeId: string, local: Local, root: string): Promise<void> {
  const from = join(local.dir, "counterparts.sqlite");
  assert.ok(!existsSync(`${from}-wal`) || statSync(`${from}-wal`).size === 0, "the closed store's file is whole");
  const raw = join(root, "raw");
  mkdirSync(raw, { recursive: true });
  cpSync(from, join(raw, "counterparts.sqlite"));
  await r.app.tenants.close(storeId);
  swapIn(r.app.tenants.root, storeId, { db: join(raw, "counterparts.sqlite"), dir: raw });
}
