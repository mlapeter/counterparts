/**
 * PERSON CARDS OFF FOR A HOST, whatever the store's settings say (`StoreOptions.personCards`, 2026-12-31).
 *
 * The hosted service has no person cards, and a store can arrive there with its switches on. A host that opens a
 * store with `personCards: "off"` reads both switches as unset; the store itself is not changed, so the same store
 * opened without it has its cards as before. Hermetic: a fresh temp store per test, removed after. All invented.
 */
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { loadConfig, personCardsOption } from "../src/adapters/config.js";
import { Counterpart } from "../src/core/counterpart.js";
import { CARDS_WRITING_KEY, cardsWriting, setCardsWriting } from "../src/core/person-card.js";
import { CARDS_SHOW_KEY, cardsShow } from "../src/core/person-cards-show.js";
import { PERSON_CARD_SWITCHES } from "../src/core/store/card-fact.js";
import { openDb } from "../src/core/store/db.js";
import { Store } from "../src/core/store/index.js";

let dir = "";
beforeEach(() => void (dir = realpathSync(mkdtempSync(join(tmpdir(), "cp-cards-host-off-")))));
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** A store with both switches on and one person's card record listing a memory. */
function withCardsOn(): string {
  const store = Store.open({ dir });
  try {
    const fact = store.put({ type: "memory", kind: "person", body: "Mends clocks in a shed by the canal.", source: "authored" });
    const person = store.put({ type: "schema", kind: "person", body: "# Odalys" });
    setCardsWriting(store, "on");
    store.setMeta(CARDS_SHOW_KEY, "named-and-start");
    store.setMeta(`person.card.${person}`, JSON.stringify({ who: "person", role: null, over: null, facts: [], best: [], said: [fact] }));
    return fact;
  } finally {
    store.close();
  }
}

const settings = (): Record<string, string> => {
  const db = openDb(join(dir, "counterparts.sqlite"));
  try {
    return Object.fromEntries(db.all<{ key: string; value: string }>("SELECT key, value FROM meta WHERE key IN ('dream.cards', 'people.cards.show') OR key LIKE 'person.card.%' ORDER BY key").map((r) => [r.key, r.value]));
  } finally {
    db.close();
  }
};

test("the two switches are the two the engine reads", () => {
  expect([...PERSON_CARD_SWITCHES].sort()).toEqual([CARDS_WRITING_KEY, CARDS_SHOW_KEY].sort());
});

test("opened as ever, the store's settings decide; opened with person cards off, both switches read as unset and nothing is changed", () => {
  const fact = withCardsOn();
  const before = settings();
  expect(before["dream.cards"]).toBe("on");

  const plain = Store.open({ dir });
  let version: string | undefined;
  try {
    version = plain.getMeta("schemaVersion");
    expect(version).toBeDefined();
    expect([cardsWriting(plain), cardsShow(plain)]).toEqual(["on", "named-and-start"]);
    expect([...plain.onCardIds()]).toEqual([fact]);
  } finally {
    plain.close();
  }

  const off = Store.open({ dir, personCards: "off" });
  try {
    expect([cardsWriting(off), cardsShow(off)]).toEqual(["off", "off"]);
    expect(off.onCardIds().size).toBe(0);
    // Only the two switches: every other setting reads as it is.
    expect(off.getMeta("schemaVersion")).toBe(version);
    expect([...off.metaWithPrefix("person.card.").keys()].length).toBe(1);
  } finally {
    off.close();
  }
  expect(settings()).toEqual(before);

  // The same through `Counterpart.open`, as a host's server and its worker open it.
  const cp = Counterpart.open({ dir, personCards: "off" });
  try {
    expect([cardsWriting(cp.store), cardsShow(cp.store)]).toEqual(["off", "off"]);
  } finally {
    cp.close();
  }
  const usual = Counterpart.open({ dir });
  try {
    expect([cardsWriting(usual.store), cardsShow(usual.store)]).toEqual(["on", "named-and-start"]);
  } finally {
    usual.close();
  }
  expect(settings()).toEqual(before);
});

test("a host's configuration file says it with one word, and nothing else does", () => {
  expect(personCardsOption(loadConfig({ personCards: "off" }).config)).toEqual({ personCards: "off" });
  for (const raw of [{}, { personCards: "on" }, { personCards: true }, { personCards: "OFF" }, { personCards: null }]) {
    const loaded = loadConfig(raw);
    expect(loaded.ok).toBe(true);
    expect(personCardsOption(loaded.config)).toEqual({});
  }
});
