/**
 * WHAT KIND OF THING A CARD IS ABOUT, when a store joins. The repair every store
 * runs once (`schemas/tags.ts#repairBirthKindSubjects`) is for its own old cards:
 * it must be over before others' come, and must still mend what an old store
 * brings. Through the real doors, with the background run after them. Builder B.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { KINDS_REPAIR_KEY } from "../../src/core/schemas/index.js";
import { Store } from "../../src/core/store/index.js";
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
