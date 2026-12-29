/**
 * A CARD THAT HOLDS MANY FACTS, THROUGH THE REAL HOOKS (`person-cards-fixture.ts`): the wake and the named-person
 * reader choose over the whole card. Its heaviest facts being ones they can't use (too long, said in the wake
 * already) must not leave them with nothing, and a question may be about a fact far down the card.
 *
 * Hermetic: a temp store per test, removed after. Invented people.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import { PERSON_CARD_PREFIX, readPersonCard } from "../src/core/person-card.js";
import { CardWorld, WRITER } from "./person-cards-fixture.js";

const THINGS = ["keeps bees", "mends clocks", "plays the tuba", "bakes rye bread", "sails a dinghy", "collects maps", "paints fences", "grows leeks", "carves spoons", "rings church bells", "breeds whippets", "restores bicycles", "teaches fencing", "brews cider", "knits socks", "keeps a weather diary", "plays chess by post", "swims in the estuary", "runs the village quiz", "binds books", "tunes pianos", "keeps hens", "maps footpaths", "presses apples"];

let w: CardWorld;
beforeEach(() => {
  w = new CardWorld();
  w.show("named-and-start");
  w.c.self.ensureIdentityCore({ name: "Ottoline" });
});
afterEach(() => w.done());

/**
 * Odalys's card, twenty-four facts, each from a memory of its own told less strongly than the one before: heaviest
 * first. `echo`: the sources say the facts' own words, so the strongest are in the wake already. `longtop`: the six
 * heaviest facts are longer than a session is shown.
 */
function build(mode: "echo" | "longtop"): string {
  const name = "Odalys";
  const p = w.person(name);
  const facts = THINGS.map((t, k) => {
    const sal = Math.round((0.95 - k * 0.03) * 100) / 100;
    const src = w.c.store.put({
      type: "memory",
      kind: "fact",
      body: mode === "echo" ? `${name} ${t}, and told me so at length (${String(k * 7919)}).` : `Heard item ${String(k)} (${String(k * 7919)}) at a different place each time, nothing else in it.`,
      about: "owner",
      salience: { relevance: sal, emotional: sal, predictive: sal, claimed: sal },
      origin: { session: WRITER, scope: w.here },
    });
    const text = mode === "longtop" && k < 6 ? `${`${name} ${t}, and ${"has kept at it through every season without missing one, ".repeat(4)}`.slice(0, 215).trim()}.` : `${name} ${t}.`;
    return w.c.store.put({ type: "memory", kind: "fact", body: text, source: "dreamed", saidBy: "owner", meta: { sources: [src], card: { person: p, run: "t", at: { [src]: w.c.store.row(src)?.revision } } }, about: "owner", salience: { relevance: 0.3, emotional: 0.3, predictive: 0.3 }, origin: { session: WRITER, scope: w.here } });
  });
  const roleFrom = w.memory(`Introduced: ${name} is my wife.`);
  w.c.store.setMeta(`${PERSON_CARD_PREFIX}${p}`, JSON.stringify({ who: "person", role: { is: "partner", at: { [roleFrom]: w.c.store.row(roleFrom)?.revision } }, facts, best: [], read: [], checkedAt: Date.now() + 1 }));
  return p;
}
const block = (out: string, head: string): string | null => (out.includes(head) ? (out.slice(out.indexOf(head)).split("\n\n")[0] as string) : null);

describe("a card of twenty-four facts, as a session is shown it", () => {
  test("the card is read whole, heaviest first", () => {
    const p = build("echo");
    const all = readPersonCard(w.c.store, p)?.facts ?? [];
    expect(all.length).toBe(24);
    expect(all.slice(0, 3).map((f) => f.text)).toEqual(["Odalys keeps bees.", "Odalys mends clocks.", "Odalys plays the tuba."]);
  });

  test("its strongest memories being in the wake already, the start still says who she is from the facts below", () => {
    build("echo");
    w.c.rebrief({ budgetBytes: 9000 });
    const close = block(w.start("aaaa1111-0000-4000-8000-000000000001", { budget: 9000 }), "People close by");
    expect(close).not.toBeNull();
    expect(close).toContain("Odalys");
  });

  test("its six heaviest facts being too long to show, the start and a turn that names her show the ones below", () => {
    build("longtop");
    w.c.rebrief({ budgetBytes: 9000 });
    const close = block(w.start("aaaa1111-0000-4000-8000-000000000001", { budget: 9000 }), "People close by");
    expect(close).toContain("Odalys paints fences");
    const named = block(w.say("aaaa1111-0000-4000-8000-000000000003", "Odalys is coming over later."), "Who you just named");
    expect(named).toContain("Odalys paints fences");
    expect(named).not.toContain("through every season");
  });

  test("a question about a fact far down the card is answered with that fact", () => {
    build("echo");
    const named = block(w.say("aaaa1111-0000-4000-8000-000000000004", "Does Odalys still ring the church bells, and does she run the quiz?"), "Who you just named");
    expect(named).toContain("rings church bells");
    expect(named).toContain("runs the village quiz");
  });
});
