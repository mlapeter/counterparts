/**
 * The people tab (2026-12-29): `/api/people`, through the dashboard's real
 * HTTP door, and the page's own words.
 *
 * What this file proves:
 *   1. A store with cards answers each one as `readPersonCard` shows it: the
 *      owner first, then people, then AIs; the line on top; who-they-are first;
 *      notes and best memories by id. A hidden person, a deleted fact and a
 *      fact whose source was corrected are nowhere in the reply.
 *   2. Asking changes nothing: the data dir is byte-identical afterwards.
 *   3. Cards switched off, and on with nobody yet, are both an empty list that
 *      says which, and the page has one plain line for each.
 *   4. A person's subject page links to their card, and only when one shows.
 *   5. The hosted host neither serves the view nor shows the tab.
 *
 * Hermetic: every store is a fresh temp dir, removed after. Invented people.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

import { Dashboard } from "../src/adapters/dashboard/index.js";
import { HOSTED_HOST, HOSTED_VIEWS, LOCAL_HOST, viewReply } from "../src/adapters/dashboard/web/respond.js";
import { startDashboard } from "../src/adapters/dashboard/web/server.js";
import { topWords } from "../src/adapters/dashboard/web/views.js";
import type { PeopleView, SubjectPage } from "../src/adapters/dashboard/web/views.js";
import { OWNER_CARD_ID, PERSON_CARD_PREFIX, setCardsWriting } from "../src/core/person-card.js";
import { CardWorld } from "./person-cards-fixture.js";

const WEB = new URL("../src/adapters/dashboard/web/", import.meta.url).pathname;

let worlds: CardWorld[] = [];
afterEach(() => {
  for (const w of worlds) w.done();
  worlds = [];
});

function world(): CardWorld {
  const w = new CardWorld();
  worlds.push(w);
  return w;
}

/** A closed copy to serve, so nothing but the dashboard has the store open. */
function served(w: CardWorld): CardWorld {
  const copy = w.copy();
  worlds.push(copy);
  return copy;
}

function snapshot(dir: string): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (d: string): void => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else out.set(p, createHash("sha256").update(readFileSync(p)).digest("hex"));
    }
  };
  walk(dir);
  return out;
}

describe("/api/people over the wire", () => {
  test("each card as it is shown, nobody hidden, nothing corrected or deleted, and nothing written", async () => {
    const w = world();
    setCardsWriting(w.c.store, "on");
    w.card(OWNER_CARD_ID, { facts: ["Grows quinces behind the shed."] });
    // The owner's own row: their card links to its page, and it is no second card.
    const core = w.c.store.put({ type: "schema", kind: "self", title: "Tamsin", body: "Tamsin", meta: { role: "entity", name: "Tamsin", aliases: [] } });
    const anselm = w.person("Anselm");
    const made = w.card(anselm, {
      role: "friend",
      facts: ["Keeps bees.", { text: "Anselm is the neighbour with the red van.", who: true, saidBy: "owner" }, "Collects brass kettles.", "Sings bass in the choir."],
      best: ["The night the hives swarmed"],
    });
    // One fact deleted, one whose source was reworded since the night read it.
    w.c.store.appendRemovalRecord({ memoryId: made.facts[2] as string, stage: "held", actor: "owner", reason: "t" });
    w.c.store.revise(made.sources[3] as string, { body: "Anselm gave up the choir in spring.", reason: "reworded" });
    // Hidden by command: no card at all.
    const birgit = w.person("Birgit");
    w.card(birgit, { facts: ["Mends accordions in the cellar."] });
    w.c.store.setMeta("person.out", JSON.stringify({ [birgit]: { by: "command", at: 1 } }));
    const pell = w.person("Pell");
    w.card(pell, { who: "ai", facts: ["Answers in rhyme when asked nicely."] });
    // A night read that Zenobia has died: the line on top.
    const zenobia = w.person("Zenobia");
    const z = w.card(zenobia, { facts: ["Taught the owner to whittle."] });
    const rec = JSON.parse(w.c.store.getMeta(`${PERSON_CARD_PREFIX}${zenobia}`) as string) as Record<string, unknown>;
    const told = z.sources[0] as string;
    w.c.store.setMeta(`${PERSON_CARD_PREFIX}${zenobia}`, JSON.stringify({ ...rec, over: { how: "died", sure: true, at: { [told]: w.c.store.row(told)?.content_hash } } }));
    // Told of Anselm since the night last looked.
    Bun.sleepSync(5);
    const note = w.memory("Anselm lent out his ladder again.", { title: "Anselm's ladder" });
    w.c.store.linkSubjects([{ memoryId: note, subjectId: anselm }], "write");

    const copy = served(w);
    const running = await startDashboard({ dir: copy.store, port: 0 });
    const before = snapshot(copy.store);
    let raw = "";
    let subjectOf: (id: string) => Promise<SubjectPage>;
    try {
      const res = await fetch(`${running.url}/api/people`);
      expect(res.status).toBe(200);
      raw = await res.text();
      // Asked twice: the kept body is the same answer.
      expect(await (await fetch(`${running.url}/api/people`)).text()).toBe(raw);
      subjectOf = async (id) => (await (await fetch(`${running.url}/api/subject?id=${encodeURIComponent(id)}`)).json()) as SubjectPage;
      expect(await subjectOf(anselm)).toMatchObject({ found: true, personCard: anselm });
      expect(await subjectOf(birgit)).toMatchObject({ found: true, personCard: null });
      expect(await subjectOf(core)).toMatchObject({ found: true, owner: true, personCard: OWNER_CARD_ID });
      // The page and its module are served.
      expect(await (await fetch(`${running.url}/`)).text()).toContain('id="tab-people"');
      expect((await fetch(`${running.url}/pages/people/index.js`)).status).toBe(200);
      expect((await fetch(`${running.url}/pages/people/people.css`)).status).toBe(200);
      expect(snapshot(copy.store)).toEqual(before);
    } finally {
      await running.stop();
    }

    const d = JSON.parse(raw) as PeopleView;
    expect(d.writing).toBe("on");
    expect(d.people.map((p) => [p.name, p.kind, p.owner])).toEqual([
      ["Tamsin", "person", true],
      ["Anselm", "person", false],
      ["Zenobia", "person", false],
      ["Pell", "ai", false],
    ]);
    const a = d.people[1] as PeopleView["people"][number];
    expect(a).toMatchObject({ id: anselm, relation: "friend", top: null, subject: anselm });
    expect(a.facts.map((f) => [f.text, f.who, f.saidBy])).toEqual([
      ["Anselm is the neighbour with the red van.", true, "owner"],
      ["Keeps bees.", false, null],
    ]);
    expect(a.facts.map((f) => f.id)).toEqual([made.facts[1] as string, made.facts[0] as string]);
    expect(a.facts[0]?.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(a.notes).toEqual([{ id: note, text: "Anselm lent out his ladder again.", date: a.notes[0]?.date ?? null }]);
    expect(a.best).toEqual([{ id: made.best[0] as string, title: "The night the hives swarmed" }]);
    expect(d.people[0]).toMatchObject({ id: OWNER_CARD_ID, subject: core, relation: null, facts: [{ text: "Grows quinces behind the shed." }] });
    expect(d.people[2]).toMatchObject({ top: "They have died." });
    // Nowhere in the reply: the hidden person, the deleted fact, the fact whose source changed.
    for (const gone of ["Birgit", birgit, "accordions", "brass kettles", made.facts[2] as string, "choir", made.facts[3] as string]) expect(raw).not.toContain(gone);
  });

  test("switched off, and on with nobody yet: an empty list that says which", async () => {
    const w = world();
    w.memory("The gate squeaks.");
    const off = served(w);
    const running = await startDashboard({ dir: off.store, port: 0 });
    try {
      expect(await (await fetch(`${running.url}/api/people`)).json()).toEqual({ writing: "off", people: [] });
    } finally {
      await running.stop();
    }
    setCardsWriting(w.c.store, "on");
    // Judged nobody with a card: a record and no card.
    w.c.store.setMeta(`${PERSON_CARD_PREFIX}${w.person("Corwin")}`, JSON.stringify({ who: "no", role: null, facts: [], best: [], read: [], checkedAt: 1 }));
    const on = served(w);
    const again = await startDashboard({ dir: on.store, port: 0 });
    try {
      expect(await (await fetch(`${again.url}/api/people`)).json()).toEqual({ writing: "on", people: [] });
    } finally {
      await again.stop();
    }
  });

  test("off keeps the cards already written", () => {
    const w = world();
    w.card(w.person("Odalys"), { facts: ["Keeps bees."] });
    const copy = served(w);
    const d = Dashboard.open({ dir: copy.store });
    try {
      const reply = viewReply(new URL("http://x.invalid/api/people"), d.source, LOCAL_HOST);
      expect(JSON.parse(reply?.body ?? "{}")).toMatchObject({ writing: "off", people: [{ name: "Odalys" }] });
    } finally {
      d.close();
    }
  });
});

describe("hosted leaves people out", () => {
  test("the view does not answer there, and the tab is not one it shows", () => {
    expect(HOSTED_VIEWS.has("/api/people")).toBe(false);
    const w = world();
    w.card(w.person("Odalys"), { facts: ["Keeps bees."] });
    const copy = served(w);
    const d = Dashboard.open({ dir: copy.store });
    try {
      expect(viewReply(new URL("http://x.invalid/api/people"), d.source, HOSTED_HOST)).toBeNull();
      expect(viewReply(new URL("http://x.invalid/api/people"), d.source, LOCAL_HOST)?.status).toBe(200);
    } finally {
      d.close();
    }
    const hosted = /hosted: \{[\s\S]*?tabs: (\[[^\]]*\])/u.exec(readFileSync(join(WEB, "shared/host.js"), "utf8"));
    expect(hosted).not.toBeNull();
    expect(JSON.parse(hosted?.[1] ?? "[]")).not.toContain("people");
    // And the local nav has it, after subjects.
    expect(readFileSync(join(WEB, "shell/pages.js"), "utf8")).toContain("subjects, people, self");
  });
});

describe("the page's words", () => {
  test("one plain line for each absence; every line on a card opens its memory", async () => {
    const page = (await import(join(WEB, "pages/people/index.js"))) as {
      noteHtml: (d: PeopleView) => string;
      cardHtml: (p: PeopleView["people"][number]) => string;
      listHtml: (d: PeopleView) => string;
      lede: (d: PeopleView) => string;
    };
    const off = page.noteHtml({ writing: "off", people: [] });
    expect(off).toContain("switched off");
    expect(off).toContain("To start them, run <code>counterparts dream --cards on</code>; the first ones are written overnight.");
    expect(off).toContain('class="empty"');
    const none = page.noteHtml({ writing: "on", people: [] });
    expect(none).toContain("Nobody has a card yet. The first ones are written overnight.");
    for (const words of [off, none]) expect(words).not.toMatch(/schema|meta|observer|store|dream\.cards/u);
    const p: PeopleView["people"][number] = {
      id: "sch_1",
      name: "Odalys <b>",
      owner: false,
      kind: "person",
      relation: "former-partner",
      top: "You two have parted ways.",
      subject: "sch_1",
      facts: [{ id: "mem_f", text: "Keeps bees.", saidBy: "owner", date: "2025-03-02", who: true }],
      notes: [{ id: "mem_n", text: "Rang on Tuesday.", date: null }],
      best: [{ id: "mem_b", title: "The long table" }],
    };
    const html = page.cardHtml(p);
    for (const id of ["mem_f", "mem_n", "mem_b"]) expect(html).toContain(`data-do="open-memory" data-id="${id}"`);
    expect(html).toContain("Odalys &lt;b&gt;");
    expect(html).toContain("former partner");
    expect(html).toContain("You two have parted ways.");
    expect(html).toContain("you said · Mar 2nd, 2025");
    expect(html).toContain('href="#subjects/sch_1"');
    expect(html).not.toContain("onclick");
    expect(page.noteHtml({ writing: "off", people: [p] })).toContain("no new ones are written. To start them again, run <code>counterparts dream --cards on</code>.");
    // A human card carries no kind chip; an AI's and the owner's do.
    expect(html).not.toContain('<span class="subj-kind">');
    expect(page.cardHtml({ ...p, kind: "ai" })).toContain('<span class="subj-kind">an AI</span>');
    const mine = page.cardHtml({ ...p, id: "owner", owner: true, relation: null });
    expect(mine).toContain('<span class="subj-kind">you</span>');
    expect(mine).toContain("what I believe about you, and the memories that mention you →");
    expect(html).toContain("everything else about Odalys &lt;b&gt; →");
    expect(page.cardHtml({ ...p, facts: [{ ...p.facts[0]!, saidBy: "inferred" }] })).toContain("I worked out · Mar 2nd, 2025");
    expect(page.lede({ writing: "on", people: [p] })).toBe("1 card: the people and AIs you've told me about.");
    // You first, then people and AIs under their own headings; a group with nobody has no heading.
    const both = page.listHtml({ writing: "on", people: [{ ...p, id: "owner", owner: true, relation: null }, p, { ...p, id: "sch_ai", kind: "ai" }] });
    expect(both.indexOf('id="person-owner"')).toBeLessThan(both.indexOf('<h2 class="people-group">People <span class="people-count">1</span></h2>'));
    expect(both.indexOf('<h2 class="people-group">People ')).toBeLessThan(both.indexOf('<h2 class="people-group">AIs <span class="people-count">1</span></h2>'));
    expect(both.indexOf('<h2 class="people-group">AIs ')).toBeLessThan(both.indexOf('id="person-sch_ai"'));
    expect(page.listHtml({ writing: "on", people: [p] })).not.toContain("AIs");
    expect(page.lede({ writing: "on", people: [{ ...p, owner: true }, p] })).toBe("2 cards: you, and the people and AIs you've told me about.");
    expect(page.lede({ writing: "on", people: [{ ...p, owner: true }] })).toBe("1 card: you.");
    expect(page.noteHtml({ writing: "on", people: [p] })).toBe("");
  });
});

describe("the line on top, said to the person reading", () => {
  const none = { out: null, ending: null, confided: false } as const;
  const old = "2025-03-02";
  test("each sign has its own plain words, with the page's dates", () => {
    expect(topWords(none)).toBeNull();
    expect(topWords({ ...none, ending: { how: "died", sure: true, date: old } })).toBe("They have died.");
    expect(topWords({ ...none, ending: { how: "died", sure: false, date: old } })).toBe("I think they may have died (heard Mar 2nd, 2025). Open a memory below if that's wrong.");
    expect(topWords({ ...none, ending: { how: "died", sure: false, date: null } })).toBe("I think they may have died. Open a memory below if that's wrong.");
    expect(topWords({ ...none, ending: { how: "ended", sure: true, date: old } })).toBe("You two have parted ways.");
    expect(topWords({ ...none, ending: { how: "ended", sure: false, date: old } })).toBe("I think you two may have parted ways (heard Mar 2nd, 2025).");
    expect(topWords({ ...none, ending: { how: "ended", sure: false, date: null } })).toBe("I think you two may have parted ways.");
    expect(topWords({ ...none, out: "asked" })).toBe("You asked me not to bring them up.");
    expect(topWords({ ...none, confided: true })).toBe("You told me some of this in confidence.");
    // Hidden has no card at all, so no words here.
    expect(topWords({ ...none, out: "hidden" })).toBeNull();
    expect(topWords({ out: "asked", confided: true, ending: { how: "ended", sure: true, date: null } })).toBe("You two have parted ways. You asked me not to bring them up. You told me some of this in confidence.");
  });
});
