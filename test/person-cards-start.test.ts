/**
 * PERSON CARDS AT THE START (PEOPLE-2; `core/person-cards-start.ts`), through the
 * real session-start hook as a child process, on both roads a wake is composed by,
 * and the chat hosts' `wake`. Hermetic: a fresh temp store per test, removed
 * after. Everything is invented.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import { CLAUDE_AI_HOST } from "../src/adapters/hosts.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import { WAKE_SHAPE_KEY } from "../src/core/counterpart-wake-shape.js";
import { OWNER_CARD_ID } from "../src/core/person-card.js";
import { CARDS_NAMED_HEADER, CARDS_START_HEADER, CARD_LIMITS } from "../src/core/person-cards-show.js";
import { closestPeople } from "../src/core/person-cards-start.js";
import { readSentinel } from "../src/core/self/index.js";
import { addDays } from "../src/core/time.js";
import { CardWorld, WRITER, still, withoutWhose } from "./person-cards-fixture.js";

let w: CardWorld;
beforeEach(() => void (w = new CardWorld()));
afterEach(() => w.done());

const S = (n: number): string => `aaaa1111-0000-4000-8000-0000000002${String(n).padStart(2, "0")}`;
const BUDGET = 9_000;
/** What `crowded` fills. */
const TIGHT = 5_600;

function cards(wake: string): string {
  const at = wake.indexOf(CARDS_START_HEADER);
  return at < 0 ? "" : wake.slice(at, wake.indexOf("\n\n", at));
}
/** The wake block alone, its session field and byte counts out. */
function body(out: string): string {
  const at = out.indexOf("<!-- counterparts:wake ");
  const end = out.indexOf("\n", out.indexOf("<!-- counterparts:wake/end"));
  return out.slice(at, end < 0 ? undefined : end);
}
function intact(out: string): void {
  const s = readSentinel(body(out));
  expect(s.intact).toBe(true);
  expect(s.actualBytes).toBeLessThanOrEqual(BUDGET);
}
function part(wake: string, head: string): string {
  return body(wake).split("\n\n").find((p) => p.startsWith(head)) ?? "";
}

/** Everyone a household has: the owner, a partner, two children, four others, an AI. */
function household(): Record<string, string> {
  w.c.self.ensureIdentityCore({ name: "Ottoline" });
  w.card(OWNER_CARD_ID, { facts: ["Swims before breakfast.", "Reads tide tables for fun.", "Afraid of geese.", "Plays the cello badly."] });
  const out: Record<string, string> = {};
  const add = (name: string, n: number, spec: Parameters<CardWorld["card"]>[1]): void => {
    const id = w.person(name);
    w.card(id, spec);
    for (let i = 0; i < n; i++) w.memory(`${name} came round, visit ${String(i)}, and talked a while.`);
    out[name] = id;
  };
  add("Tomas", 9, { who: "ai", facts: ["An assistant at the library."] });
  add("Corwin", 6, { facts: ["Keeps bees on a roof."] });
  add("Birgit", 5, { facts: ["Runs the ferry kiosk."] });
  add("Anselm", 4, { facts: ["Paints shop doors."] });
  add("Odalys", 1, { role: "partner", facts: ["Mends clocks in a shed.", "Allergic to walnuts."] });
  add("Pia", 1, { role: "child", facts: ["Learning to juggle."] });
  add("Rufus", 1, { role: "child", facts: [] });
  add("Odile", 3, { facts: ["Teaches knots."] });
  return out;
}

/** More of everything than a start has room for. */
function crowded(): { due: string; plain: string; overdue: string } {
  const today = w.c.store.today();
  // A session open in the other folder, before there is a reminder for it to be told.
  w.hook("SessionStart", WRITER, { source: "startup", cwd: w.there }, { budget: TIGHT });
  // A page near its room, with one fact a card has too.
  w.c.revisePage(`## Core\n\nI keep the garden ledger. She swims before breakfast.\n\n${Array.from({ length: 40 }, (_, i) => `On walk ${String(i)} I noticed the hedge again, and wrote down how it leaned and why that pleased me.`).join("\n\n")}`, { reason: "first", by: "owner" });
  for (let i = 0; i < 14; i++) w.memory(`Still deciding about the ${["cellar", "attic", "porch", "gate", "well", "loft", "shed", "stair", "roof", "wall", "sill", "path", "pond", "arch"][i] as string} door and what colour it should have in the end.`, { title: `Undecided colour for the ${["cellar", "attic", "porch", "gate", "well", "loft", "shed", "stair", "roof", "wall", "sill", "path", "pond", "arch"][i] as string} door, and whether to paint it at all this year`, meta: { unresolved: true } });
  for (let i = 0; i < 4; i++) w.memory(`The bakery's oven number ${String(i)} was relit and holds its heat.`, { title: `Oven ${String(i)} relit and holding its heat through the whole night`, scope: w.there });
  const due = w.memory("Return the ladder to the neighbours.", { title: "Return the ladder", eventDate: today, status: "planned" });
  const overdue = w.memory("Send the kiosk its receipt.", { title: "Send the receipt", eventDate: addDays(today, -3), status: "planned" });
  const plain = w.memory("Take the bins out tonight.", { title: "Bins", eventDate: today, meta: { remind: "plain" } });
w.c.writeHandoff(`Next: finish the trellis by the south wall, then count the bulbs. ${"The trellis needs two more battens and the long screws from the tin. ".repeat(4)}`, { scope: w.here, session: WRITER });
  return { due, plain, overdue };
}

/** The store as a night leaves it: a wake published, which the road without the shape starts from. */
function lived(shape: "on" | "off" = "on", tight = false): void {
  w.c.rebrief({ budgetBytes: tight ? TIGHT : BUDGET });
  w.c.store.setMeta(WAKE_SHAPE_KEY, shape);
}

for (const shape of ["on", "off"] as const) {
  describe(`the wake's shape ${shape}`, () => {
    test("off and named leave the start as it was, byte for byte", () => {
      household();
      crowded();
      lived(shape);
      const one = still(w.start(S(1), { budget: BUDGET, source: "compact" }));
      w.show("off");
      const two = still(w.start(S(1), { budget: BUDGET, source: "compact" }));
      w.show("named");
      const three = still(w.start(S(1), { budget: BUDGET, source: "compact" }));
      expect(two).toBe(one);
      expect(three).toBe(one);
      expect(w.shown()).toEqual([]);
    }, 60_000);

    test("a card's facts are nowhere in a start but its cards, and the memories behind them stay", () => {
      const id = w.person("Odalys");
      const made = w.card(id, { role: "partner", facts: [{ text: "Mends clocks in a shed.", source: "Odalys showed me the shed where she mends clocks." }, "Grew up on a barge."] });
      lived(shape);
      for (const [i, mode] of (["off", "named", "named-and-start"] as const).entries()) {
        w.show(mode);
        const out = w.start(S(i + 1), { budget: BUDGET });
        const rest = out.replace(cards(out), "");
        expect(cards(out) === "").toBe(mode !== "named-and-start");
        expect(`${mode} ${rest}`).not.toContain("Mends clocks in a shed.");
        for (const said of ["Grew up on a barge", ...made.facts]) expect(`${mode} ${rest}`).not.toContain(said);
        expect(`${mode} ${rest}`).toContain("showed me the shed where she mends clocks");
      }
    }, 60_000);

    test("a start with room: the owner, partner and children first, then who was most about lately, no AI; nothing gives way", () => {
      w.whose = true;
      const ids = household();
      lived(shape);
      const before = w.start(S(1), { budget: BUDGET, source: "compact" });
      w.show("named-and-start");
      const out = w.start(S(1), { budget: BUDGET, source: "compact" });
      intact(out);
      const lines = cards(out).split("\n").slice(1);
      expect(lines.map((l) => /^- (\w+):/u.exec(l)?.[1])).toEqual(["Ottoline", "Odalys", "Pia", "Corwin", "Birgit", "Anselm"]);
      expect(Buffer.byteLength(`${cards(out)}\n\n`)).toBeLessThanOrEqual(CARD_LIMITS.START_BYTES);
      expect(cards(out)).not.toContain("mem_");
      const [row] = w.shown();
      expect(row).toMatchObject({ via: "start", reason: "shown", displaced: { open: { items: 0, ids: [], bytes: 0 }, elsewhere: { items: 0, ids: [], bytes: 0 } } });
      expect((row?.["people"] as string[]).slice(0, 2)).toEqual([OWNER_CARD_ID, ids["Odalys"] as string]);
      // Every other block is the block it was.
      const rest = (t: string): string[] => body(t).split("\n\n").slice(1, -1).filter((p) => !p.startsWith(CARDS_START_HEADER));
      expect(rest(out)).toEqual(rest(before));
    }, 60_000);

    test("a full start: only Still open and other folders' news give way, and what gave way is on the row", () => {
      w.whose = true;
      household();
      const { due, overdue } = crowded();
      lived(shape, true);
      const before = w.start(S(1), { budget: TIGHT, source: "compact" });
      w.show("named-and-start");
      const out = w.start(S(1), { budget: TIGHT, source: "compact" });
      intact(out);
      expect(Buffer.byteLength(body(before))).toBeGreaterThan(TIGHT - 300);
      expect(cards(out)).toContain("- Ottoline:");
      // On the page already: the next fact in its place.
      expect(cards(out)).not.toContain("Swims before breakfast");
      const gives = (p: string): boolean => /^(?:Still open|Elsewhere|Today, elsewhere)/u.test(p);
      const keep = (t: string): string[] => body(t).split("\n\n").slice(1, -1).filter((p) => !gives(p) && !p.startsWith(CARDS_START_HEADER));
      expect(keep(out)).toEqual(keep(before));
      expect(out).toContain("(End of my page.)");
      expect(out).toContain("trellis");
      expect(out).toContain(due);
      expect(out.includes(overdue)).toBe(before.includes(overdue));
      expect(out).toContain("Take the bins out tonight");
      const [row] = w.shown() as { displaced: Record<"open" | "elsewhere", { items: number; ids: string[]; bytes: number }> }[];
      // Each open line that went, by its words, is one the row names.
      const open = (t: string): string[] => part(t, "Still open:").split("\n").filter((l) => l.startsWith("- "));
      const door = (l: string): string => /the (\w+) door/u.exec(l)?.[1] ?? "";
      const lost = open(before).map(door).filter((d) => !open(out).map(door).includes(d));
      expect(lost.length).toBeGreaterThan(0);
      expect((row?.displaced.open.ids ?? []).map((id) => door(w.c.store.row(id)?.body ?? "")).sort()).toEqual(lost.sort());
      expect(row?.displaced.open.items).toBe(lost.length);
      expect(row?.displaced.open.bytes).toBeGreaterThan(0);
      // The other folder's news: its line went, and is counted.
      expect(before).toMatch(/\n(?:Elsewhere:\n- |Today, elsewhere: )/u);
      expect(out).not.toMatch(/\n(?:Elsewhere:\n- |Today, elsewhere: )/u);
      expect(row?.displaced.elsewhere.items).toBe(1);
      // Its lines are still counted behind the door.
      const count = (t: string): number => Number(/\((\d+) more (?:of mine|open)/u.exec(t)?.[1] ?? 0);
      expect(count(out) - count(before)).toBe(lost.length);
    }, 60_000);

    test("a line that gave way isn't counted as raised", () => {
      household();
      crowded();
      lived(shape, true);
      w.show("named-and-start");
      const out = w.start(S(1), { budget: TIGHT });
      const [row] = w.shown() as { displaced: { open: { ids: string[] } } }[];
      const raised = JSON.stringify(w.rows("select key, value from meta where key like '%rais%' or key like '%open%'"));
      expect(row?.displaced.open.ids.length).toBeGreaterThan(0);
      for (const id of row?.displaced.open.ids ?? []) expect(raised).not.toContain(id);
      expect(part(out, "Still open:")).not.toBe("");
    }, 60_000);
  });
}

describe("endings, and who said it (decisions 16, 17, 20)", () => {
  const shows = (text: string): string => cards(text);
  test("with who it is from and when; what isn't fair to them isn't shown, whatever wrote it", () => {
    w.whose = true;
    const id = w.person("Odalys");
    w.card(id, { role: "partner", facts: [{ text: "Is a selfish liar.", saidBy: "owner" }, { text: "Has a drinking problem.", saidBy: "owner" }, { text: "Mends clocks in a shed.", saidBy: "owner" }] });
    lived();
    w.show("named-and-start");
    const out = shows(w.start(S(1), { budget: BUDGET }));
    expect(out).toMatch(/- Odalys: Mends clocks in a shed \(you said, \p{L}+ \d{4}\)\.$/u);
  });
  test("once a night has read it: no seat at the start for either, and by name only what is past", () => {
    w.whose = true;
    const ended = (name: string, role: "partner" | "child", how: "died" | "ended", said: string, facts: string[]): void => {
      const id = w.person(name);
      w.card(id, { role, facts });
      const why = w.memory(said, { saidBy: "owner" });
      const key = `person.card.${id}`;
      const rec = JSON.parse(w.c.store.getMeta(key) as string) as Record<string, unknown>;
      w.c.store.setMeta(key, JSON.stringify({ ...rec, checkedAt: Date.now() + 1, over: { how, sure: true, at: { [why]: w.c.store.row(why)?.content_hash } } }));
    };
    w.card(w.person("Birgit"), { facts: ["Runs the ferry kiosk."] });
    for (let i = 0; i < 3; i++) w.memory(`Birgit came round, visit ${String(i)}, and talked a while.`);
    ended("Odalys", "partner", "ended", "Odalys and I broke up.", ["Mends clocks in a shed."]);
    ended("Pia", "child", "died", "Pia died in the spring.", ["Collects sea glass.", "Loved the red boat."]);
    lived();
    w.show("named-and-start");
    const out = shows(w.start(S(1), { budget: BUDGET }));
    expect(out).toContain("Birgit");
    for (const gone of ["Odalys", "Pia"]) expect(out).not.toContain(gone);
    const named = w.say(S(2), "I was thinking of Pia today.");
    expect(named).toContain("- Pia (has died): Loved the red boat");
    expect(named).not.toContain("Collects sea glass");
  });

  test("the owner's own card doesn't speak of them either", () => {
    w.c.self.ensureIdentityCore({ name: "Ottoline" });
    w.card(w.person("Kitto"), { role: "child", facts: ["Collects sea glass."] });
    w.card(OWNER_CARD_ID, { facts: ["Walks Kitto to school every morning.", "Afraid of geese."] });
    lived();
    w.show("named-and-start");
    expect(shows(w.start(S(1), { budget: BUDGET }))).toContain("Walks Kitto to school");
    w.memory("Kitto died on Tuesday.", { saidBy: "owner" });
    const after = shows(w.start(S(2), { budget: BUDGET }));
    expect(after).toContain("Afraid of geese.");
    expect(after).not.toContain("Kitto");
  });

  test("asked for a while: once it is over, back when named, and at the start only after the owner has spoken of them", () => {
    const id = w.person("Kitto");
    w.card(id, { role: "partner", facts: ["Mends clocks in a shed."] });
    w.card(w.person("Odalind"), { role: "child", facts: ["Rows with Kitto on Sundays.", "Afraid of geese."] });
    const day = 86_400_000;
    const mark = { by: "asked", at: Date.now() - 31 * day, until: Date.now() - day };
    w.c.store.setMeta("person.out", JSON.stringify({ [id]: mark }));
    for (const p of [id]) { const k = `person.card.${p}`; w.c.store.setMeta(k, JSON.stringify({ ...JSON.parse(w.c.store.getMeta(k) as string), checkedAt: Date.now() + 1 })); }
    lived();
    w.show("named-and-start");
    const start = shows(w.start(S(1), { budget: BUDGET }));
    expect(start).toContain("Afraid of geese.");
    expect(start).not.toContain("Kitto");
    expect(w.say(S(2), "Has Kitto rung?")).toContain("Mends clocks");
    w.memory("Kitto rang, and it was good to hear them.", { saidBy: "owner" });
    w.read();
    expect(shows(w.start(S(3), { budget: BUDGET }))).toContain("Kitto: Mends clocks");
    // A night out, "tonight", is no such thing: they are back the day after.
    w.c.store.setMeta("person.out", JSON.stringify({ [id]: { by: "asked", at: Date.now() - 2 * day, until: Date.now() - day } }));
    expect(shows(w.start(S(4), { budget: BUDGET }))).toContain("Kitto");
  });

  for (const [how, role, said, later] of [["died", "child", "Kitto died on Tuesday.", "Kitto died on Tuesday after the accident; the funeral is Friday."], ["ended", "partner", "Kitto and I broke up.", "Kitto and I broke up; the piano goes on Friday."]] as const) {
    test(`the memory of it replaced never seats them again (${how})`, () => {
      const id = w.person("Kitto");
      w.card(id, { role, facts: ["Loved the red boat."] });
      w.card(w.person("Odalind"), { role: "child", facts: ["Takes Kitto swimming on Saturdays.", "Bakes rye."] });
      const why = w.memory(said, { saidBy: "owner" });
      const key = `person.card.${id}`;
      const rec = JSON.parse(w.c.store.getMeta(key) as string) as Record<string, unknown>;
      w.c.store.setMeta(key, JSON.stringify({ ...rec, checkedAt: Date.now() + 1, over: { how, sure: true, known: true, since: Date.now() + 1, at: { [why]: w.c.store.row(why)?.content_hash } } }));
      lived();
      w.show("named-and-start");
      const first = shows(w.start(S(1), { budget: BUDGET }));
      expect(first).toContain("Odalind: Bakes rye.");
      expect(first).not.toContain("Kitto");
      w.c.store.supersede(why, { type: "memory", kind: "fact", body: later, about: "owner", saidBy: "owner", salience: { relevance: 0.6, emotional: 0.3, predictive: 0.4 } }, "update");
      expect(shows(w.start(S(2), { budget: BUDGET }))).not.toContain("Kitto");
      expect(w.say(S(3), "What did Kitto love?")).not.toContain("Who you just named");
    });
  }

  for (const [said, seat] of [["Odalys died last night.", false], ["Odalys and I broke up.", false], ["Odalys left me.", false], ["Please don't bring Odalys up again.", false], ["Odalys rang about the hedge.", true]] as const) {
    test(`from the moment it is said, at the start and when named: ${said}`, () => {
      const id = w.person("Odalys");
      w.card(id, { role: "partner", facts: ["Mends clocks in a shed."] });
      lived();
      w.show("named-and-start");
      expect(shows(w.start(S(1), { budget: BUDGET }))).toContain("Odalys");
      w.memory(said, { saidBy: "owner" });
      // Not for being unread: what holds it is what was said.
      w.read();
      expect(shows(w.start(S(2), { budget: BUDGET })).includes("Odalys")).toBe(seat);
      expect(w.say(S(3), "What does Odalys do again?").includes("Who you just named")).toBe(seat);
    });
  }
});

describe("beside a reminder", () => {
  test("cards in spare room never send today's reminder on to the first prompt", () => {
    let near = 0;
    for (const n of [23, 24, 25, 26]) {
      const seen = (["off", "named-and-start"] as const).map((mode) => {
        w.done();
        w = new CardWorld();
        w.whose = true;
        household();
        w.c.revisePage(`## Core\n\n${"I noticed the hedge again and wrote it down. ".repeat(85)}`, { reason: "first", by: "owner" });
        for (let i = 0; i < n; i++) w.memory(`Take bin ${String(i)} out tonight.`, { title: `Bin ${String(i)} goes out to the ${"far ".repeat(20)}kerb`, eventDate: w.c.store.today(), meta: { remind: "plain" } });
        lived();
        w.show(mode);
        const out = w.start(S(1), { budget: BUDGET });
        intact(out);
        return { out, told: out.slice(0, out.indexOf("<!-- counterparts:wake ")).split("Their reminder").length - 1 };
      });
      const [off, on] = seen as [(typeof seen)[number], (typeof seen)[number]];
      expect(on.told).toBe(off.told);
      if (off.told === n && Buffer.byteLength(off.out) + 330 > 10_000) near += 1;
    }
    expect(near).toBeGreaterThan(0);
  }, 120_000);
});

describe("then named", () => {
  test("shown at the start, not again when named, unless another fact fits what was said", () => {
    const id = w.person("Odalys");
    w.card(id, { role: "partner", facts: ["Keeps the walnut trees.", "Mends clocks in a shed.", "Grew up on a barge.", "Sings alto in the harbour choir."] });
    w.c.revisePage("## Core\n\nI keep the garden ledger.", { reason: "first", by: "owner" });
    lived();
    w.show("named-and-start");
    const start = cards(w.start(S(1), { budget: BUDGET }));
    const left = ["walnut", "clocks", "barge", "choir"].filter((x) => !start.includes(x));
    expect(left).toHaveLength(1);
    expect(w.say(S(1), "Odalys rang.")).not.toContain(CARDS_NAMED_HEADER);
    for (let i = 0; i < 8; i++) w.memory(`About the ${left[0] as string}, page ${String(i)}: the ${left[0] as string} in question, again.`, { title: `${left[0] as string} page ${String(i)}` });
    const out = w.say(S(1), `Did Odalys say anything about the ${left[0] as string}?`);
    const named = out.slice(out.indexOf(CARDS_NAMED_HEADER));
    expect(out).toContain(CARDS_NAMED_HEADER);
    expect(named).toContain(left[0] as string);
    for (const said of ["walnut", "clocks", "barge", "choir"].filter((x) => x !== left[0])) expect(named).not.toContain(said);
  }, 60_000);
});

describe("the turn after", () => {
  test("a start's cards leave the first prompt's recall as it is with the switch off", () => {
    const turn = (mode: "off" | "named-and-start"): string => {
      const from = w.copy();
      try {
        from.show(mode);
        const start = from.start(S(1), { budget: BUDGET });
        expect(cards(start) !== "").toBe(mode !== "off");
        const out = still(from.say(S(1), "Did the trellis get its battens, and what of the attic door?"));
        return out.split(`\n${CARDS_NAMED_HEADER}`)[0] as string;
      } finally {
        from.done();
      }
    };
    household();
    crowded();
    lived();
    const off = turn("off");
    expect(off).toContain("counterparts:recall t=1");
    expect(turn("named-and-start")).toBe(off);
  }, 60_000);
});

describe("who is closest", () => {
  test("recent use or all-time use, one function; a relative with nothing to say gives up the seat", () => {
    const ids = household();
    const cp = w.c;
    // Corwin's visits are old: the month's use is Birgit's.
    for (const m of cp.store.memoriesNaming(ids["Corwin"] as string)) w.sql(`update memories set last_used_day = -60 where id = '${m}'`);
    const names = (rule: "recent" | "all-time"): string[] => closestPeople(cp, { rule }).map((p) => p.name);
    expect(names("recent")).toEqual(["Odalys", "Pia", "Birgit", "Anselm", "Odile"]);
    expect(names("all-time")).toEqual(["Odalys", "Pia", "Corwin", "Birgit", "Anselm"]);
  });
});

describe("who doesn't get them", () => {
  test("a confided fact, a closed folder's fact; an observer writes nothing", () => {
    w.card(w.person("Odalys"), { role: "partner", facts: ["Leaving the bakery, but don't tell Anselm.", { text: "Owes the ledger club.", scope: w.there }, "Bakes rye."] });
    w.c.revisePage("## Core\n\nI keep the garden ledger.", { reason: "first", by: "owner" });
    lived();
    w.show("named-and-start");
    w.scopes({ [w.here]: "on", [w.there]: "off" });
    expect(cards(w.start(S(1), { budget: BUDGET }))).toBe(`${CARDS_START_HEADER}\n- Odalys: Bakes rye.`);
    const n = w.shown().length;
    w.scopes({ [w.here]: "observer", [w.there]: "off" });
    w.start(S(2), { budget: BUDGET });
    expect(w.shown()).toHaveLength(n);
  }, 60_000);

  test("claude.ai's wake carries them; fitted into a hook's room they go first and leave no record", async () => {
    household();
    lived();
    w.show("named-and-start");
    const server = new McpServer({ counterpart: w.c, scope: w.here, host: CLAUDE_AI_HOST, env: {}, lifecycle: { spawner: () => ({ pid: 4242 }) } });
    const text = withoutWhose(JSON.stringify(await server.call("wake", {})));
    expect(text).toContain("- Odalys: Mends clocks in a shed.");
    expect(w.shown()).toHaveLength(1);
    const whole = server.hookWake({ fitBytes: 9_000 });
    expect(JSON.stringify(whole.result)).toContain(CARDS_START_HEADER);
    expect(w.shown()).toHaveLength(1);
    whole.commit();
    expect(w.shown()).toHaveLength(2);
    const bytes = Buffer.byteLength(JSON.stringify(whole.result.content[0]), "utf8");
    const tight = server.hookWake({ fitBytes: bytes - 150 });
    expect(JSON.stringify(tight.result)).not.toContain(CARDS_START_HEADER);
    expect(JSON.stringify(tight.result)).not.toContain("leaves out");
    tight.commit();
    expect(w.shown()).toHaveLength(2);
  }, 60_000);
});
