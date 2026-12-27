/**
 * A TIME IN A QUESTION NEVER HIDES ITS TOPIC (2026-12-26). A past time filters:
 * what lies outside it is counted in the header, so the asker can ask again
 * without it. A time still to come orders: what is dated or due then leads, and
 * the best of what was told before follows, labelled as not dated then. And the
 * readings that filtered by the wrong window: "tonight", a bound word before a
 * day's name, "last time". All through `recall`, the door a session asks by.
 * Hermetic: a fresh temp dir per test, removed after; invented text.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { McpServer } from "../src/adapters/mcp/index.js";
import { readTimeAsk } from "../src/core/recall/time-ask.js";
import { Counterpart } from "../src/core/counterpart.js";

/** A Wednesday, 6 pm: this week began on the 14th, last week on the 7th. */
const NOW = "2026-12-16T18:00:00Z";
const LABEL = "told before it, not dated in the time asked";

let dir: string;
let clock = 0;
let c: Counterpart;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "counterparts-time-orders-"));
  clock = Date.parse("2026-10-01T12:00:00Z");
  c = Counterpart.open({ dir: join(dir, "store"), snapshotsDir: join(dir, "snaps"), now: () => clock, timeZone: "UTC" });
  // Others around them: a word most memories hold tells nothing apart.
  for (const text of ["Ana grows tomatoes on the balcony.", "The library card runs out in spring.", "Ben takes the early train.", "The bike has a slow puncture.", "The hallway lamp takes a small bulb.", "The piano was tuned by Lena.", "The recycling moved to the side gate.", "The attic ladder squeaks."]) c.store.put({ type: "memory", kind: "fact", body: text });
});

afterEach(() => {
  c.close();
  rmSync(dir, { recursive: true, force: true });
});

interface Fact {
  title?: string;
  occurredOn?: string;
  eventDate?: string;
  status?: "planned" | "done" | "asked" | "proposed";
}
/** A memory told on a day. */
function told(on: string, body: string, more: Fact = {}): string {
  clock = Date.parse(on.length === 10 ? `${on}T15:00:00Z` : on);
  return c.store.put({ type: "memory", kind: "fact", body, ...more });
}

interface Answer {
  text: string;
  /** What the header counts as matched. */
  matched: number;
  time: string;
  /** Its numbered results. */
  results: string[];
  /** What it shows under the label for a time still to come. */
  before: string[];
}
async function recall(question: string, at = NOW, page?: number): Promise<Answer> {
  clock = Date.parse(at);
  const s = new McpServer({ counterpart: c, session: "sess_time_orders", scope: "/scope/one", registryDir: join(dir, "store"), now: () => clock });
  const text = String((await s.call("recall", { question, mode: "facts", ...(page === undefined ? {} : { page }) })).structuredContent["answer"]);
  const lines = text.split("\n");
  const from = lines.findIndex((l) => l.startsWith(LABEL));
  const ids = (some: string[], lead: RegExp): string[] => some.filter((l) => lead.test(l)).map((l) => /mem_[0-9a-f]+/.exec(l)?.[0] ?? "?");
  return {
    text,
    matched: Number(/^(\d+) match/.exec(text)?.[1]),
    time: lines.find((l) => l.startsWith("time: ")) ?? "",
    results: ids(from < 0 ? lines : lines.slice(0, from), /^\d+\. /),
    before: from < 0 ? [] : ids(lines.slice(from, lines.findIndex((l, i) => i > from && (l.startsWith("next matches") || l.startsWith("also due"))) >>> 0), /^- /),
  };
}

describe("a time still to come orders", () => {
  test("meal prep next week: tastes told on a day, or on none, follow under the label; none is a result", async () => {
    const taste = told("2026-11-03", "Noor can't stand mushrooms in a meal, and loves lentil soup.", { occurredOn: "2026-11-02" });
    const prep = told("2026-11-20", "Noor does her meal prep on Sundays, four boxes at a time.");
    const got = await recall("What should Noor meal prep for next week?");
    expect(got.time).toBe("time: next week → 12-21..12-27 · 2 more match outside it");
    expect(got.matched).toBe(0);
    expect(got.results).toEqual([]);
    expect(got.before.sort()).toEqual([taste, prep].sort());
    expect(got.text).toContain("Nothing matched inside the time asked.");
    expect(got.text).toContain(`${LABEL} (the best 2 of 2):`);
  });

  test("what is due then leads, and what was told of it follows, never counted as a result", async () => {
    const due = told("2026-12-01", "Dentist for Noor, bring the x-rays.", { eventDate: "2026-12-22" });
    const about = told("2026-11-10", "Noor's dentist said to rinse with salt water.", { occurredOn: "2026-11-09" });
    const got = await recall("what about Noor's dentist next week?");
    expect(got.matched).toBe(1);
    expect(got.results).toEqual([due]);
    expect(got.before).toEqual([about]);
  });

  test("an undated plan is still found: dinner next Thursday, written with no date", async () => {
    const plan = told("2026-12-15", "Dinner with Omar next Thursday at the noodle place.");
    const got = await recall("dinner with Omar next week?");
    expect(got.results).toEqual([]);
    expect(got.before).toEqual([plan]);
  });

  test("never under it: a reminder due after the time asked, or a repeat", async () => {
    const later = told("2026-12-01", "The zither lesson fee is due.", { eventDate: "2027-01-15" });
    clock = Date.parse("2026-12-01T15:00:00Z");
    const s = new McpServer({ counterpart: c, session: "sess_zither", scope: "/scope/one", registryDir: join(dir, "store"), now: () => clock });
    const weekly = String((await s.call("remember", { text: "Zither lesson with Lena.", eventDate: "2026-12-14", recurring: "weekly" })).structuredContent["id"]);
    expect(weekly).toMatch(/^mem_/);
    const got = await recall("zither lesson tomorrow?");
    expect(got.time).toContain("2 more match outside it");
    expect(got.before).toEqual([]);
    expect(got.text).not.toContain(later);
    expect(got.text).not.toContain(weekly);
  });

  test("at most five, on the first page only", async () => {
    const say = ["glazed twice", "cracked in the frost", "sold to a cafe", "fired too hot", "given to Lena", "used for soup", "stacked by size", "photographed outside"];
    say.forEach((s, i) => told(`2026-11-0${String(i + 1)}`, `The stoneware bowls were ${s}.`));
    // Eleven due then fill more than a page.
    for (let i = 0; i < 11; i += 1) told("2026-12-02", `Stoneware bowls order ${["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven"][i] as string}, pack and post to ${["Ghent", "Lyon", "Turin", "Porto", "Graz", "Bern", "Oslo", "Riga", "Cork", "Split", "Brno"][i] as string}.`, { eventDate: "2026-12-23" });
    const first = await recall("stoneware bowls next week");
    expect(first.matched).toBe(11);
    expect(first.before.length).toBe(5);
    expect(first.text).toContain(`${LABEL} (the best 5 of 8):`);
    const second = await recall("stoneware bowls next week", NOW, 2);
    expect(second.results.length).toBeGreaterThan(0);
    expect(second.text).not.toContain(LABEL);
  });

  test("only a time, no topic: what is due then and nothing else", async () => {
    const due = told("2026-12-01", "Return the borrowed ladder.", { eventDate: "2026-12-22" });
    told("2026-12-02", "The borrowed ladder is green.");
    const on = await recall("what's on next week?");
    expect(on.results).toEqual([due]);
    expect(on.text).not.toContain(LABEL);
    // "Due" is no topic: it asks for that list, not for a memory that says "due" of another month.
    told("2026-12-02", "Rent is due on the first.", { eventDate: "2027-01-01" });
    const asked = await recall("what's due next week?");
    expect(asked.results).toEqual([due]);
    expect(asked.text).not.toContain(LABEL);
  });

  test("plan, plans, planned and scheduled alone ask for the list of a time still to come; with a topic, or about the past, they don't", async () => {
    const due = told("2026-12-01", "Return the borrowed ladder.", { eventDate: "2026-12-16" });
    const soon = told("2026-12-01", "The kiln inspector visits.", { eventDate: "2026-12-22" });
    const garden = told("2026-11-20", "Garden plan: mulch the roses.");
    told("2026-11-21", "We planned the shelf wall, and scheduled the painter.");
    // Done today, and told last: in today's list, after what is due.
    const walk = told("2026-12-16", "Walked the dog by the river.", { occurredOn: "2026-12-16", status: "done" });
    for (const q of ["What's planned today?", "What's the plan for today?", "What's scheduled today?"]) {
      const got = await recall(q);
      expect([q, got.results, got.before]).toEqual([q, [due, walk], []]);
    }
    expect((await recall("What are my plans for next week?")).results).toEqual([soon]);
    const topic = await recall("What's the plan for the garden next week?");
    expect(topic.before[0]).toBe(garden);
    const past = await recall("What was planned last month?");
    expect(past.text).toContain("We planned the shelf wall");
    expect(past.text).not.toContain("the borrowed ladder");
  });

  test("on one day, what is planned comes before what was done, with no reminder on it", async () => {
    const plan = told("2026-12-10", "Lunch with Lena at the noodle place.", { occurredOn: "2026-12-16", status: "planned" });
    const walk = told("2026-12-16", "Walked the dog by the river.", { occurredOn: "2026-12-16", status: "done" });
    const later = told("2026-12-16", "Fixed the kitchen sink.", { occurredOn: "2026-12-16", status: "done" });
    const got = (await recall("What's planned today?")).results;
    expect(got[0]).toBe(plan);
    expect([...got].sort()).toEqual([plan, walk, later].sort());
  });

  test("five newer open questions and proposals don't stand in for one undated plan", async () => {
    const dinner = told("2026-12-01", "Dinner next Thursday with Omar.", { status: "planned" });
    for (const [i, t] of ["Asked Sam: publish on Friday?", "Which paint for the hall?", "Move the stand-up to nine?", "Should the shed get a lock?", "Swap the bench for a table?"].entries()) told("2026-12-15", t, { status: i % 2 === 0 ? "asked" : "proposed" });
    const { text } = await recall("What are my plans next week?");
    expect(text).toContain("planned, with no date given (the newest 1 of 1):");
    expect(text.split("\n").filter((l) => l.startsWith("- ")).map((l) => l.includes(dinner))).toEqual([true]);
  });

  test("undated plans follow the dated ones in a list of a time still to come: marked, the newest five, counted", async () => {
    const LABEL = "planned, with no date given";
    const block = (text: string): string[] => {
      const lines = text.split("\n");
      const at = lines.findIndex((l) => l.startsWith(LABEL));
      return at < 0 ? [] : [lines[at] as string, ...lines.slice(at).filter((l) => l.startsWith("- ")).map((l) => /mem_[0-9a-f]+/.exec(l)?.[0] ?? "?")];
    };
    // By its status alone: nothing else in it says it's a plan.
    const dinner = told("2026-12-15", "Dinner next Thursday with Omar.", { status: "planned" });
    for (const q of ["What are my plans next week?", "What's planned next week?"]) {
      const got = await recall(q);
      expect([q, got.results, block(got.text)]).toEqual([q, [], [`${LABEL} (the newest 1 of 1):`, dinner]]);
      expect(got.text).not.toContain("Nothing matched. Try");
    }
    // By its words, with no status; not one done, closed, replaced, or dated another day.
    const letter = told("2026-12-01", "The newsletter goes out.", { eventDate: "2026-12-22" });
    const words = told("2026-12-14", "The plan is a picnic by the lake with Priya.");
    told("2026-12-14", "We planned the shelf wall together.", { status: "done" });
    told("2026-12-14", "The planned boat trip with Theo.", { occurredOn: "2027-02-03", status: "planned" });
    told("2026-12-14", "Rehang the attic door.", { eventDate: "2027-03-01", status: "planned" });
    const got = await recall("What are my plans next week?");
    expect(got.results).toEqual([letter]);
    expect(block(got.text)).toEqual([`${LABEL} (the newest 2 of 2):`, dinner, words]);
    expect(got.text.indexOf(letter)).toBeLessThan(got.text.indexOf(LABEL));

    const more = ["Paint the fence", "Phone the clinic", "Sweep the chimney", "Order new filters", "Mail the parcel"].map((t, i) => told(`2026-11-${String(10 + i)}`, `${t} before the visitors come.`, { status: "planned" }));
    expect(block((await recall("What are my plans next week?")).text)).toEqual([`${LABEL} (the newest 5 of 7):`, dinner, words, ...[...more].reverse().slice(0, 3)]);
    // Only for the list, still to come: not what's due, not with a topic, not about the past.
    for (const q of ["What's due next week?", "What do I have next week?", "What's the plan for the newsletter next week?", "What was planned last week?"]) expect([q, (await recall(q)).text.includes(LABEL)]).toEqual([q, false]);
  });

  test("by, until or as of today, with no topic, is today's list: what is due today, not everything told", async () => {
    for (let i = 0; i < 12; i += 1) told(`2026-11-${String(i + 10)}`, `Bought ${["bread", "a lamp", "a ladder", "a scarf", "candles", "a kettle", "a basket", "a pillow", "a hammer", "a bucket", "twine", "a mirror"][i] as string} on the way home.`);
    const form = told("2026-12-14", "The tax form has to be in by Wednesday.", { eventDate: "2026-12-16" });
    for (const [q, cue] of [["What do I have to do by today?", "by today"], ["What do I have until today?", "until today"], ["What do I have as of today?", "as of today"], ["What do I have to do by December 16?", "by December 16"], ["What's due by today?", "by today"]] as const) {
      const got = await recall(q);
      expect([q, got.results]).toEqual([q, [form]]);
      expect(got.time).toBe(`time: ${cue} → 12-16`);
    }
    // Asked about the past, or with a topic, it still reaches back.
    expect((await recall("What did I do until today?")).matched).toBeGreaterThan(12);
    const topic = await recall("What do I know about the kettle as of today?");
    expect(topic.time).toStartWith("time: as of today → through 12-16");
    expect(topic.matched).toBe(1);
  });

  test("something else dated then doesn't lead for want of a better match: it's under also due when it's due, or a weak match", async () => {
    const plans = ["plant garlic along the wall", "order raised beds", "mulch the roses", "move the compost", "prune the apple tree", "buy a rain barrel"].map((p, i) => told(`2026-11-${String(10 + i)}`, `Garden plan: ${p} in the garden.`));
    const letter = told("2026-12-15", "The newsletter goes out, with a small word about the community garden among the many other things it lists this month.", { eventDate: "2026-12-22" });
    const talk = told("2026-12-15", "A lecture on bridges, tunnels and harbour walls, in the hall by the garden centre car park across the river from the station.", { occurredOn: "2026-12-23" });
    const got = await recall("What garden plan should I prune, mulch, plant or order in the garden next week?");
    expect(got.results).toEqual([]);
    expect(got.before.length).toBe(5);
    expect(plans).toEqual(expect.arrayContaining(got.before));
    expect(got.text).toContain("also due in this window (1), not matches");
    expect(got.text.slice(got.text.indexOf("also due in this window"))).toContain(letter);
    expect(got.text).not.toContain(talk);
    expect(got.text).toContain("1 weak match not shown");
    // Its own question still finds it as a result.
    expect((await recall("When does the newsletter go out next week?")).results).toEqual([letter]);
  });

  test("nothing matches but something is due then: said so, not \"try other words\"", async () => {
    const due = told("2026-12-01", "Return the borrowed ladder.", { eventDate: "2026-12-22" });
    const got = await recall("anything about the trombone next week?");
    expect(got.matched).toBe(0);
    expect(got.text).toContain("Nothing in the time asked matched the words, but something is due then.");
    expect(got.text).toContain(due);
    expect(got.text).not.toContain("Nothing matched. Try");
  });

  test("more than five outside the time asked: the count says to ask again without the time", async () => {
    const how = "; ask again without the time to see them";
    ["oak", "ash", "elm", "yew", "fir"].forEach((w, i) => told(`2026-11-0${String(i + 1)}`, `The zither case is made of ${w}.`));
    for (const q of ["the zither case next week", "what about the zither case on 2026-11-20?"]) expect((await recall(q)).time).toEndWith(" · 5 more match outside it");
    told("2026-11-06", "The zither case is made of pine.");
    for (const q of ["the zither case next week", "what about the zither case on 2026-11-20?"]) expect((await recall(q)).time).toEndWith(` · 6 more match outside it${how}`);
    expect((await recall("the zither case")).matched).toBe(6);
  });

  test("tonight, asked forward, is today's plan; asked about the past it is still the evening", async () => {
    const plan = told("2026-12-16T08:00:00Z", "Choir rehearsal, doors at seven.", { eventDate: "2026-12-16" });
    const songs = told("2026-11-20", "The choir rehearsal songs are in the blue folder.");
    const forward = await recall("what do I need for choir rehearsal tonight?");
    expect(forward.results).toEqual([plan]);
    expect(forward.before).toEqual([songs]);
    const morning = told("2026-12-16T08:30:00Z", "Choir warm-up went flat in the kitchen.");
    const evening = told("2026-12-16T20:30:00Z", "Choir sang the carol twice.");
    const past = await recall("what happened with the choir tonight?", "2026-12-16T22:00:00Z");
    expect(past.results).toContain(evening);
    expect(past.results).not.toContain(morning);
  });
});

describe("a past time filters, and says how much lies outside it", () => {
  test("none inside: every match outside is counted, dated or not, before it or after, and the best from before shown as ever", async () => {
    told("2026-11-02", "The greenhouse vent sticks.", { occurredOn: "2026-11-01" });
    told("2026-11-04", "The greenhouse heater was serviced.");
    told("2026-12-15", "The greenhouse door hinge broke.", { occurredOn: "2026-12-15" });
    const got = await recall("what happened in the greenhouse on 2026-11-20?");
    expect(got.matched).toBe(0);
    expect(got.time).toBe("time: 2026-11-20 → 11-20 · 3 more match outside it");
    expect(got.text).toContain("outside the window, from before it (the best 2 of 2; not in the time asked):");
    // Asked again without the time: that many, no more and no fewer.
    expect((await recall("what happened in the greenhouse?")).matched).toBe(3);
  });

  test("a few inside: they are the results, and the rest are counted", async () => {
    const inside = told("2026-12-09", "The greenhouse vent was oiled.", { occurredOn: "2026-12-09" });
    told("2026-11-02", "The greenhouse vent sticks.", { occurredOn: "2026-11-01" });
    told("2026-11-04", "The greenhouse vent handle is brass.");
    told("2026-10-08", "A greenhouse vent costs forty.", { occurredOn: "2026-10-07" });
    const got = await recall("what about the greenhouse vent last week?");
    expect(got.results).toEqual([inside]);
    expect(got.time).toMatch(/^time: last week → 12-07\.\.12-13, .* · 3 more match outside it$/);
    expect((await recall("what about the greenhouse vent?")).matched).toBe(4);
  });

  test("a window that began before today and runs past it adds no rows beside its own; the count still says", async () => {
    const inside = told("2026-12-05", "Shipped one bowl to a cousin, with a long note about the weather and the road.", { occurredOn: "2026-12-05" });
    told("2026-10-02", "The studio shipped glazed bowls, shipped bowls to Ghent.", { occurredOn: "2026-10-02" });
    for (const q of ["what bowls did we ship in December?", "what bowls did we ship between 12-01 and 12-20?"]) {
      const got = await recall(q);
      expect(got.results).toEqual([inside]);
      expect(got.time).toContain("1 more match outside it");
      expect(got.text).not.toContain("told before it");
      expect(got.text).not.toContain("from before it");
    }
    // Holding nothing, it shows its best few, as it did.
    const none = await recall("bowls shipped between 12-10 and 12-20");
    expect(none.matched).toBe(0);
    expect(none.before.length).toBe(2);
  });

  test("nothing outside: the header says no count", async () => {
    told("2026-12-09", "The greenhouse vent was oiled.", { occurredOn: "2026-12-09" });
    expect((await recall("what about the greenhouse vent last week?")).time).not.toContain("outside");
  });
});

describe("a word that bounds a date bounds a day's name too", () => {
  const said = (q: string): string => {
    const t = readTimeAsk(q, { now: Date.parse(NOW), zone: "UTC" });
    return `${t?.cue ?? "-"} ${t?.said?.from ?? ""}..${t?.said?.to ?? ""}`;
  };
  const DAYS = { today: ["2026-12-16", "2026-12-16", "2026-12-15"], yesterday: ["2026-12-15", "2026-12-15", "2026-12-14"], "last week": ["2026-12-07", "2026-12-13", "2026-12-06"] } as const;
  for (const [name, [first, last, eve]] of Object.entries(DAYS)) {
    test(`since, before, until, by, as of ${name}`, () => {
      expect(said(`the fence since ${name}`)).toBe(`since ${name} ${first}..2026-12-16`);
      expect(said(`the fence before ${name}`)).toBe(`before ${name} 0001-01-01..${eve}`);
      for (const word of ["until", "by", "as of"]) expect(said(`the fence ${word} ${name}`)).toBe(`${word} ${name} 0001-01-01..${last}`);
    });
  }

  test("since something N weeks ago runs to today; a since in another clause does not", () => {
    expect(said("what have I painted since I started again three weeks ago?")).toBe("since three weeks ago 2026-11-23..2026-12-16");
    expect(said("since I moved, what did I eat three days ago?")).toBe("three days ago 2026-12-13..2026-12-13");
  });

  test("not a bound: the day before yesterday, the week before last week, a day still to come", () => {
    expect(said("what did we do the day before yesterday?")).toBe("the day before yesterday 2026-12-14..2026-12-14");
    expect(said("what did we do the week before last week?")).toBe("last week 2026-12-07..2026-12-13");
    expect(said("what is due by tomorrow?")).toBe("tomorrow 2026-12-17..2026-12-17");
    expect(said("the fence before next week")).toBe("next week 2026-12-21..2026-12-27");
  });

  test("through recall: before today, as of yesterday and since last week hold what they say", async () => {
    const old = told("2026-11-10", "The fence was painted green.", { occurredOn: "2026-11-10" });
    const lately = told("2026-12-15", "The fence was painted blue.", { occurredOn: "2026-12-15" });
    const now = told("2026-12-16T09:00:00Z", "The fence lost a board.", { occurredOn: "2026-12-16" });
    expect((await recall("the fence before today")).results.sort()).toEqual([old, lately].sort());
    expect((await recall("the fence as of yesterday")).results.sort()).toEqual([old, lately].sort());
    expect((await recall("the fence since last week")).results.sort()).toEqual([lately, now].sort());
  });

  test("by today still reads what is due today", async () => {
    const due = told("2026-12-01", "Varnish the oak shelf.", { eventDate: "2026-12-16" });
    expect((await recall("what oak shelf work do I need to finish by today?")).text).toContain(`due Wed 12-16`);
    expect((await recall("the oak shelf by today")).results).toEqual([due]);
  });
});

describe("last time", () => {
  async function sessions(): Promise<{ before: string; last: string }> {
    const write = async (session: string, at: string, text: string): Promise<string> => {
      clock = Date.parse(at);
      const s = new McpServer({ counterpart: c, session, scope: "/scope/one", registryDir: join(dir, "store"), now: () => clock });
      return String((await s.call("remember", { text })).structuredContent["id"]);
    };
    return {
      before: await write("sess_earlier", "2026-12-02T15:00:00Z", "Decided the garden wall gets a cedar trellis."),
      last: await write("sess_last", "2026-12-10T15:00:00Z", "Decided the garden wall gets lime wash first."),
    };
  }

  test("with a topic: that session's leads, nothing is filtered, and the header says so", async () => {
    const { before, last } = await sessions();
    const got = await recall("what did we decide last time about the garden wall?");
    expect(got.results).toEqual([last, before]);
    expect(got.time).toBe("time: last time → 12-10 (session sess_las, its rows first), nothing filtered by date");
  });

  test("the last time we discussed, went over or worked on it is our last talk too: its rows lead a stronger, older match", async () => {
    const { last } = await sessions();
    const strong = told("2026-10-02", "We decided the garden wall: the garden wall stays pine, decided with Holt for the garden wall.");
    for (const v of ["talked about", "discussed", "went over", "worked on", "had a conversation about", "had a chat about"]) {
      const got = await recall(`What did we decide the last time we ${v} the garden wall?`);
      expect([v, got.time]).toEqual([v, "time: last time → 12-10 (session sess_las, its rows first), nothing filtered by date"]);
      expect([v, got.results[0]]).toEqual([v, last]);
      expect(got.results).toContain(strong);
    }
    // Without the session, the stronger one would lead.
    expect((await recall("What did we decide about the garden wall?")).results[0]).toBe(strong);
  });

  test("alone: that session, as before", async () => {
    const { before, last } = await sessions();
    const got = await recall("what did we decide last time?");
    expect(got.results).toEqual([last]);
    expect(got.time).toBe("time: last time → 12-10 (session sess_las, its rows first)");
    expect(got.text).not.toContain(before);
  });

  test("\"the last time I went to the dentist\" is the visit's: no time read, and no empty header", async () => {
    await sessions();
    const visit = told("2026-06-04", "Went to the dentist, one filling.", { occurredOn: "2026-06-04" });
    for (const q of ["when was the last time I went to the dentist?", "did I see the dentist for the last time?"]) {
      const got = await recall(q);
      expect(got.results).toContain(visit);
      expect(got.time).toBe("");
    }
  });
});
