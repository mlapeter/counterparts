/**
 * WHAT WAS SAID OF A CARD, when a store joins: what kind of thing it is about,
 * and that two of one name are two. The repairs every store runs once
 * (`schemas/tags.ts#repairBirthKindSubjects`, `Schemas#mergeTwinCards`) are for
 * its own old cards: they must be over before others' come, and must still mend
 * what an old store brings. Through the real doors, with the background run after them. Builder B.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { KINDS_REPAIR_KEY } from "../../src/core/schemas/index.js";
import { Store } from "../../src/core/store/index.js";
import { unarchiveTwin } from "../../src/core/store/owner-op-seam.js";
import { HOUR, World, level, save } from "./sync-end-to-end-kit.js";
import type { Machine, Person, Place } from "./sync-end-to-end-kit.js";

const START = Date.UTC(2026, 11, 1, 16);

async function live(label: string, then: (h: { w: World; ann: Person; laptop: Machine; desk: Machine; everywhere: readonly Place[] }) => Promise<void>): Promise<void> {
  const w = await World.open(label, START);
  try {
    const ann = w.person("ann@example.com");
    const [laptop, desk] = [await ann.computer("laptop"), await ann.computer("desk")];
    await then({ w, ann, laptop, desk, everywhere: [laptop, desk, ann.online] });
  } finally {
    await w.close();
  }
}
const kinds = (places: readonly Place[], name: string): Promise<unknown[]> =>
  Promise.all(places.map((p) => p.look((s) => s.list({ type: "schema" }).filter((id) => s.row(id)?.title === name).map((id) => s.row(id)?.subject_kind))));
/** An old store: a card that says "person" only because it was born one, and the repair not run. */
function asBefore(m: Machine, name: string): void {
  const s = Store.open({ dir: m.dir, now: () => START });
  try {
    assert.equal(s.getMeta(KINDS_REPAIR_KEY), undefined, "its first night hasn't been");
    s.put({ type: "schema", kind: "person", title: name, body: `# ${name}\n\nKeeps the dye recipes.\n`, subjectKind: "person", meta: { role: "entity", name, aliases: [] } });
  } finally {
    s.close();
  }
}
async function nights({ w, laptop, desk }: { w: World; laptop: Machine; desk: Machine }): Promise<void> {
  for (let d = 0; d < 2; d += 1) {
    await w.pass(26 * HOUR);
    await laptop.worker();
    await desk.worker();
    await level(laptop, desk);
  }
}

test("a person stays one on a computer that joins and in the online memory, through the background runs that follow", { timeout: 60_000 }, () =>
  live("kind-joins", async (h) => {
    const { ann, laptop, desk, everywhere } = h;
    await laptop.worker();
    await save(laptop, "Odile lent us the long saw.", { people: ["Odile"] });
    await laptop.syncOn();
    await desk.syncOn();
    await ann.online.tool("recall", { question: "what did Odile lend us?" });
    await nights(h);
    assert.deepEqual(await kinds(everywhere, "Odile"), [["person"], ["person"], ["person"]]);
  }));

test("an old store that turns sync on before its first night is still mended, everywhere, and who is known as a person stays one", { timeout: 60_000 }, () =>
  live("kind-old", async (h) => {
    const { laptop, desk, everywhere } = h;
    await save(laptop, "Odile lent us the long saw.", { people: ["Odile"] });
    asBefore(laptop, "Madder");
    await desk.syncOn();
    await laptop.syncOn();
    await level(laptop, desk);
    await nights(h);
    assert.deepEqual(await kinds(everywhere, "Madder"), [[null], [null], [null]]);
    assert.deepEqual(await kinds(everywhere, "Odile"), [["person"], ["person"], ["person"]]);
  }));

test("an old store that is moved in is mended too, though the online memory's own repair is over", { timeout: 60_000 }, () =>
  live("kind-moves-in", async ({ w, ann, laptop }) => {
    await save(ann.online, "Odile lent us the long saw.", { people: ["Odile"] });
    await save(laptop, "The blue jug is Tobias's.", { people: ["Tobias"] });
    asBefore(laptop, "Madder");
    const r = await ann.moveIn(laptop, true);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    await w.pass(26 * HOUR);
    await ann.online.tool("recall", { question: "whose is the blue jug?" });
    for (const [name, kind] of [["Odile", "person"], ["Tobias", "person"], ["Madder", null]] as const) assert.deepEqual(await kinds([ann.online], name), [[kind]], name);
  }));

/** Two cards of one name that differ in nothing, as two workers at once once made them. */
function twins(m: Machine, name: string): string[] {
  const s = Store.open({ dir: m.dir, now: () => START });
  try {
    return [1, 2].map(() => s.put({ type: "schema", kind: "entity", title: name, body: `# ${name}\n\nAsserts nothing yet.\n`, meta: { role: "entity", name, aliases: [] } }));
  } finally {
    s.close();
  }
}
const livingOf = (places: readonly Place[], ids: readonly string[]): Promise<unknown[]> => Promise.all(places.map((p) => p.look((s) => ids.map((id) => s.row(id)?.archived === 0))));

test("two cards of one name that somebody put back as two stay two, here and wherever they come", { timeout: 60_000 }, () =>
  live("twins-undone", async (h) => {
    const { w, ann, laptop, desk, everywhere } = h;
    const two = twins(laptop, "Madder");
    await laptop.worker();
    await w.pass(HOUR);
    assert.deepEqual(await livingOf([laptop], two).then((x) => (x[0] as boolean[]).filter(Boolean).length), 1, "the laptop's night merged them");
    const s = Store.open({ dir: laptop.dir, now: () => START + HOUR });
    try {
      assert.equal(unarchiveTwin(s, two.find((id) => s.row(id)?.archived === 1)!).noop, false);
    } finally {
      s.close();
    }
    await laptop.syncOn();
    await desk.syncOn();
    await ann.online.tool("recall", { question: "who is Madder?" });
    await nights(h);
    assert.deepEqual(await livingOf(everywhere, two), [[true, true], [true, true], [true, true]]);
  }));

test("an old store that turns sync on before its first night still has its twin cards merged, and the others have the one", { timeout: 60_000 }, () =>
  live("twins-old", async (h) => {
    const { laptop, desk, everywhere } = h;
    const two = twins(laptop, "Madder");
    await desk.syncOn();
    await laptop.syncOn();
    await level(laptop, desk);
    await nights(h);
    const there = await livingOf(everywhere, two);
    assert.equal((there[0] as boolean[]).filter(Boolean).length, 1);
    assert.deepEqual(there, [there[0], there[0], there[0]]);
  }));

test("twins put back while sync is on are two on that computer for now, and the command says so", { timeout: 60_000 }, () =>
  live("twins-undone-on", async (h) => {
    const { laptop, desk, everywhere } = h;
    const two = twins(laptop, "Madder");
    await laptop.syncOn();
    await desk.syncOn();
    await nights(h);
    const one = await livingOf(everywhere, two);
    assert.deepEqual(one.map((x) => (x as boolean[]).filter(Boolean).length), [1, 1, 1]);
    const said = await laptop.cli(["dream", "--undo-twins"]);
    assert.equal(said.code, 0, said.text);
    await nights(h);
    assert.deepEqual(await livingOf(everywhere, two), [[true, true], one[1], one[2]]);
    assert.match(said.text, /for now, your online memory and your other computers still show one/);
    const gone = two.find((_, i) => (one[0] as boolean[])[i] === false)!;
    assert.doesNotMatch((await laptop.cli(["dream", "--undo-twins", gone])).text, /still show one/, "nothing was put back");

    await laptop.syncOff();
    assert.doesNotMatch((await laptop.cli(["dream", "--undo-twins", gone])).text, /still show one/);
  }));
