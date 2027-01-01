/**
 * WHAT A SESSION DOES IS RECORDED BY DOING IT (`core/sync/describe.ts`, builder
 * A): every action here comes from the memory server's own tools, and is then
 * read into a second store, which has to end the same. Real stores in temp
 * folders; invented text.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { asWritten } from "../src/core/sync/as-written.js";
import { FakeLog } from "../src/core/sync/fake-log.js";
import type { AnyAction, Ref } from "../src/core/sync/types.js";
import { computer, picture } from "./sync-d-fixture.js";
import type { Computer } from "./sync-d-fixture.js";

const NOON = Date.UTC(2026, 11, 1, 12);
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
let root: string;
let log: FakeLog;
let open: Computer[];
let a: Computer;
let b: Computer;

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "counterparts-sync-a-"));
  open = [];
  log = new FakeLog(() => Math.max(NOON, ...open.map((c) => c.now)));
  a = await add("a");
  b = await add("b");
});
afterEach(() => {
  for (const c of open) c.server.counterpart.close();
  rmSync(root, { recursive: true, force: true });
});
async function add(name: string): Promise<Computer> {
  const c = await computer(root, name, log, NOON);
  c.store.syncStep((t) => t.setAddress(`/work/${name}`, "github.com/someone/kiln", NOON));
  open.push(c);
  return c;
}

/** One tool call, and the actions it left, by kind. */
async function call(c: Computer, tool: string, args: Record<string, unknown>): Promise<{ out: Record<string, unknown>; kinds: string[]; actions: AnyAction[] }> {
  c.now += 1_000;
  const had = new Set(queue(c).map((x) => x.id));
  const out = (await c.server.call(tool, args)).structuredContent;
  const actions = queue(c).filter((x) => !had.has(x.id));
  return { out, kinds: actions.map((x) => x.kind), actions };
}
const queue = (c: Computer): AnyAction[] => (c.store.syncRead((t) => t.unsent(10_000)) ?? []).map((q) => JSON.parse(q.action) as AnyAction);
const remember = (c: Computer, text: string, more: Record<string, unknown> = {}) => call(c, "remember", { text, ...more });
const idOf = (r: { out: Record<string, unknown> }): Ref => String(r.out["id"]);
async function meet(): Promise<void> {
  for (const c of [a, b]) {
    await c.receive();
    await c.send();
  }
  for (const c of [a, b]) await c.receive();
}
const unlanded = (c: Computer): unknown[] => (c.store.syncRead((t) => [...t.aside(), ...t.waiting()]) ?? []).map((x) => [x.kind, x.state, x.reason]);
const trouble = (c: Computer): unknown[] => c.store.events().filter((e) => /untold|outside-a-door/.test(e.name)).map((e) => [e.name, e.data]);
async function same(): Promise<void> {
  await meet();
  expect(unlanded(b)).toEqual([]);
  expect(trouble(a)).toEqual([]);
  expect(a.store.syncRead((t) => t.get("gap-since"))).toBeUndefined();
  expect(picture(b)).toEqual(picture(a));
}

describe("remember", () => {
  test("a memory, its feelings, nudges and mark", async () => {
    const r = await remember(a, "The glaze kiln needs a new flue; the landlord said yes in writing.", {
      title: "The kiln and the landlord", tags: ["pottery"], about: "owner",
      feelings: [{ whose: "self", core: "happy", emotion: "relieved", strength: 0.6, carried_by: "a yes after three weeks" }],
    });
    expect(r.kinds).toEqual(["save", "mark.feelings", "mark.about"]);
    await same();
  });

  test("a correction of one, and its undo", async () => {
    const old = idOf(await remember(a, "The boat is moored at the north pier.", { title: "Boat" }));
    await same();
    const r = await remember(a, "The boat is moored at the south pier.", { title: "Boat", updates: old, how: "corrected" });
    expect(r.kinds).toEqual(["save", "settle"]);
    await same();
    expect(b.store.row(old)!.archived).toBe(1);
  });

  test("a person named in it has a card on both", async () => {
    const r = await remember(a, "Ottoline brought the spare kiln shelves round on Saturday.", { people: ["Ottoline"] });
    console.log(r.kinds, r.out);
    await same();
  });

  test("a reminder, moved, then done", async () => {
    const one = idOf(await remember(a, "Call the harbour office about the winter berth.", { title: "Harbour office", event_date: "2026-12-05", remind: "plain" }));
    const two = await remember(a, "Call the harbour office about the winter berth, now the week after.", { title: "Harbour office", event_date: "2026-12-12", remind: "plain", updates: one, how: "changed" });
    console.log(two.kinds, two.actions.map((x) => x.payload));
    await same();
    const three = await remember(a, "Called the harbour office: the berth is ours until March.", { title: "Harbour office", updates: idOf(two), how: "changed", status: "done" });
    console.log(three.kinds);
    await same();
  });
});

describe("the other tools", () => {
  test("chapters, a handoff, the page", async () => {
    const c1 = await call(a, "chapter", { text: "We spent the morning on the flue, and I liked how patient the work was.", title: "The flue", summary: "A patient morning fitting the kiln's flue." });
    const c2 = await call(a, "chapter", { text: "Later the draught was wrong and we took it apart again." });
    console.log(c1.kinds, c1.out, c2.kinds, c2.out);
    const h = await call(a, "session_end", { handoff: "Next: refit the flue collar, then test the draught." });
    const h2 = await call(a, "session_end", { handoff: "Next: test the draught; the collar is on." });
    console.log(h.kinds, h.out, h2.kinds);
    const p = await call(a, "self_page", { action: "write", body: "## Core\n\nI like slow work with good people.", reason: "first page" });
    console.log(p.kinds, p.out, p.actions.map((x) => x.payload));
    await meet();
    console.log(unlanded(b), trouble(a));
  });
});
void DAY; void asWritten;
