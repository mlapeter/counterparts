/**
 * PERSON CARDS, BOTH HALVES: a memory kept through MCP `remember`, a night with a
 * scripted model that writes the card, then the real hooks that show it at the
 * start and when named. Hermetic; everything is invented.
 */
import { afterEach, beforeEach, expect, test } from "bun:test";

import { runNight } from "../src/adapters/claude-code/night-run.js";
import type { NightAnswer } from "../src/adapters/claude-code/night-run.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import { Counterpart } from "../src/core/counterpart.js";
import type { Seat } from "../src/core/counterpart.js";
import { setCardsWriting } from "../src/core/person-card.js";
import { CARDS_NAMED_HEADER, CARDS_START_HEADER } from "../src/core/person-cards-show.js";
import { CardWorld } from "./person-cards-fixture.js";

let w: CardWorld;
beforeEach(() => void (w = new CardWorld()));
afterEach(() => w.done());

const TALK = "aaaa1111-0000-4000-8000-000000000301";
const LATER = "aaaa1111-0000-4000-8000-000000000302";

test("remembered, written by the night, shown at the start and when named; what is told after comes with it", async () => {
  const odalys = w.person("Odalys");
  setCardsWriting(w.c.store, "on");
  w.c.revisePage("## Core\n\nI keep the garden ledger.", { reason: "first", by: "owner" });
  const remember = async (text: string): Promise<string> => {
    const s = new McpServer({ counterpart: w.c, session: TALK, scope: w.here, registryDir: w.store, env: {} });
    return (await s.call("remember", { session: TALK, text, saidBy: "owner" })).structuredContent["id"] as string;
  };
  const clocks = await remember("Odalys is my partner and she mends clocks.");
  const boat = await remember("Odalys grew up on a barge.");
  const open = (): Counterpart => Counterpart.open({ dir: w.store, timeZone: "UTC", budgetBytes: 9_000 });
  const seat: Seat<NightAnswer> = {
    name: "test",
    async answer(ask) {
      if (ask.act === "cards") {
        const c = open();
        try {
          const s = new McpServer({ counterpart: c, session: ask.session, scope: ask.scope, registryDir: w.store, env: { COUNTERPARTS_NIGHT_CHILD: ask.act, COUNTERPARTS_NIGHT_RUN: ask.run } });
          await s.call("dream", { session: ask.session, phase: "cards" });
          await s.call("dream", {
            session: ask.session,
            phase: "cards",
            people: [{ id: odalys, kind: "person", relation: "partner", relationFrom: [clocks], facts: [{ text: "Mends clocks.", from: [clocks] }, { text: "Raised aboard a barge.", from: [boat] }], best: [boat] }],
          });
        } finally {
          c.close();
        }
      }
      return { refused: null, started: true, code: 0, timedOut: false, error: null, ms: 1 };
    },
  };
  await runNight({ open, config: { dataDir: w.store, injectionBudgetBytes: 9_000 }, run: "nrn_both", session: "s-night-both", scope: w.here, kind: { kind: "night" }, seat });

  w.show("named-and-start");
  const start = w.start(LATER, { budget: 9_000 });
  const line = start.slice(start.indexOf(CARDS_START_HEADER)).split("\n")[1] ?? "";
  expect(line).toStartWith("- Odalys:");
  expect(line).toContain("Raised aboard a barge.");
  // The other fact is in the wake's own words already, so the card leaves it out.
  expect(start.slice(0, start.indexOf(CARDS_START_HEADER))).toContain("mends clocks");
  w.show("named");
  const named = w.say(TALK, "Odalys rang about dinner.");
  expect(named.slice(named.indexOf(CARDS_NAMED_HEADER))).toContain("Raised aboard a barge.");

  // Told since: nothing is held back, and what to know comes first.
  await remember("Odalys is selling the clock shed, but don't tell anyone.");
  await remember("Odalys died last night.");
  const after = w.say("aaaa1111-0000-4000-8000-000000000303", "I keep thinking of Odalys.");
  const card = after.slice(after.indexOf(CARDS_NAMED_HEADER));
  expect(card).toMatch(/- Odalys: May have died \(\d\d-\d\d\): check before speaking of them as living\. Some of this was told in confidence\./u);
  expect(card).toContain("Raised aboard a barge.");
  expect(card).toMatch(/Newer: \d\d-\d\d "Odalys died last night\."/u);
}, 120_000);
