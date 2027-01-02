/**
 * WHAT IS NEW ABOUT A MEMORY WAITS (`core/sync/waiting.ts`) while its folder's
 * setting can't be read, and when the folder was turned off after it was shared.
 * Two computers and a control that nothing was ever wrong with, through the
 * memory server's tools, the real settings file and real rounds. Invented text.
 * The commands' own side is in hosted/test/sync-d-command.test.ts.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { openServer } from "../src/adapters/mcp/index.js";
import type { McpServer } from "../src/adapters/mcp/index.js";
import { foldersFenced } from "../src/adapters/scopes.js";
import { syncRound, turnOn } from "../src/adapters/sync/round.js";
import { syncNotes, syncState } from "../src/adapters/sync/state.js";
import { notSameKey } from "../src/core/schemas/tags.js";
import { Store } from "../src/core/store/index.js";
import { FakeLog } from "../src/core/sync/fake-log.js";
import type { AnyAction } from "../src/core/sync/types.js";
import { computer, picture } from "./sync-d-fixture.js";
import type { Computer } from "./sync-d-fixture.js";

const NOON = Date.UTC(2026, 11, 1, 12);
let root: string;
let log: FakeLog;
let a: Computer;
let b: Computer;
/** A session on `a`'s memory in another folder, which always sends. */
let open: McpServer;
let scopes: string;
let clock: number;
beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "counterparts-sync-waiting-"));
  clock = NOON;
  log = new FakeLog(() => clock);
  scopes = join(root, "scopes.json");
  [a, b] = [await computer(root, "a", log, NOON), await computer(root, "b", log, NOON)];
  for (const c of [a, b]) for (const d of ["2026-11-29", "2026-11-30", "2026-12-01"]) c.store.advanceClock(d);
  open = openServer({ dir: a.dir, session: "sess_open", scope: "/work/open", storeNow: () => a.now, timeZone: "UTC", scopesFile: scopes });
  a.store.fenceWith(foldersFenced(scopes));
});
afterEach(() => {
  open.counterpart.close();
  for (const c of [a, b]) c.server.counterpart.close();
  rmSync(root, { recursive: true, force: true });
});

const set = (mode: "on" | "off"): void => writeFileSync(scopes, JSON.stringify({ version: 1, scopes: { "/work/a": { mode, since: "2026-12-01T00:00:00.000Z" } } }));
const broken = (): void => writeFileSync(scopes, "{ not json");
/** Only this folder's entry is mistyped: the others read. */
const mistyped = (): void => writeFileSync(scopes, JSON.stringify({ version: 1, scopes: { "/work/a": { mode: "offf", since: "2026-12-01T00:00:00.000Z" } } }));
const stops = { unread: mistyped, off: (): void => set("off") } as const;
const save = async (text: string, more: Record<string, unknown> = {}): Promise<string> => String((await a.remember({ text, ...more }))["id"]);
const round = async (c: Computer): Promise<void> => expect((await syncRound(c.store, () => log)).stopped).toBeNull();
async function logged(): Promise<AnyAction[]> {
  const page = await log.read((await log.identity()).log, 0, 5_000);
  if (!page.ok) throw new Error(page.reason);
  return page.entries.map((e) => e.action as AnyAction);
}
const sent = async (): Promise<string> => JSON.stringify(await logged());
const waiting = (): string[] => (a.store.syncRead((t) => t.allUnsent()) ?? []).map((q) => q.kind);
const counts = (): number[] => [a.store.heldForFolders(), a.store.heldForOffFolders()];
/** What the two hold is the same, what is out of recall included. */
const same = (): void => expect(picture(b)).toEqual(picture(a));
const add = (id: string, word: string): void => {
  a.did(() => a.store.revise(id, { body: `The ${word} kiln needs three hours to cool.`, reason: "correction" }));
  a.did(() => a.store.addFeelings(id, [{ whose: "self", core: "calm", emotion: "calm", strength: 0.5, carriedBy: `${word} morning` }]));
  a.did(() => a.store.tagMemory(id, [`${word}tag`], "write"));
  a.server.counterpart.markAbout({ id, mark: "work", by: "owner", why: `${word} said so` });
};

for (const [why, stop] of Object.entries(stops)) {
  describe(why === "off" ? "a folder turned off after it shared a memory" : "a folder whose setting can't be read", () => {
    test("what is new about the memory waits and is counted; a mark without words, a delete and its undo go; turned on again, all of it arrives", async () => {
      set("on");
      const id = await save("The kiln needs two hours to cool.");
      const other = await save("The awning sticks when it rains.");
      await round(a);
      await round(b);
      stop();
      a.store.reinforce(id, a.store.livedDay() + 1, "referenced", { session: "x" });
      await round(a);
      expect((await logged()).at(-1)!.kind).toBe("use");
      add(id, "zanzibar");
      // Behind one that waits, so it waits as well: the others never have the later change alone.
      a.did(() => a.store.archive(id, "corrected"));
      await a.server.call("recall", { ids: [other] });
      expect((await a.server.call("remember", { remove: { id: other } })).isError).not.toBe(true);
      await round(a);
      await a.server.call("remember", { remove: { id: other, undo: true } });
      for (let i = 0; i < 2; i += 1) await round(a);
      await round(b);
      expect(await sent()).not.toMatch(/zanzibar/i);
      expect((await logged()).slice(-2).map((x) => x.kind)).toEqual(["hold", "release"]);
      expect(waiting()).toContain("archive");
      // The one taken back counts too: it is told of afresh, in case another computer let it go meanwhile.
      expect(counts()).toEqual(why === "off" ? [0, 2] : [2, 0]);
      expect([b.store.row(id)!.body, b.store.row(id)!.archived]).toEqual(["The kiln needs two hours to cool.", 0]);
      expect(syncNotes(syncState(a.store), a.store).join(" ")).toContain(why === "off" ? "2 memories that your account already has were changed here, in a folder that is off or read only now" : "2 memories wait on this computer: the folder settings");
      // Who opens the store with no settings of its own, as doctor does, hears the same.
      const doctor = Store.open({ dir: a.dir, observer: true });
      expect([doctor.heldForFolders(), doctor.heldForOffFolders()]).toEqual(counts());
      doctor.close();

      set("on");
      await round(a);
      await round(b);
      expect([waiting(), counts()]).toEqual([[], [0, 0]]);
      expect(b.store.row(id)!.body).toContain("zanzibar");
      same();
    });

    test("a night's text that has words of one of its own and doesn't name it waits, and goes with it", async () => {
      set("on");
      const id = await save("Bettina hid the lighthouse keys under the third flowerpot.");
      const walk = String((await open.call("remember", { text: "Bettina walks the harbour wall at low tide." })).structuredContent["id"]);
      await round(a);
      await round(b);
      stop();
      const [took, plain] = ["Bettina's walks end at a flowerpot with lighthouse keys.", "Bettina goes where the water has just been."].map((body) => a.did(() => a.store.put({ type: "memory", kind: "fact", body, meta: { dream: "drm_1", sources: [walk] }, origin: { scope: "/work/open" } }))) as [string, string];
      await round(a);
      await round(b);
      expect(await sent()).not.toMatch(/flowerpot with/);
      expect([took, plain].map((x) => b.store.has(x))).toEqual([false, true]);
      expect(a.store.heldForFolders() + a.store.heldForOffFolders()).toBeGreaterThan(0);
      set("on");
      await round(a);
      await round(b);
      expect([id, took].map((x) => b.store.has(x))).toEqual([true, true]);
      same();
    });

    test("a memory made from one of its own waits too, whatever folder it was made in; another folder's goes meanwhile", async () => {
      set("on");
      const id = await save("The kiln needs two hours to cool.");
      const tide = String((await open.call("remember", { text: "The tide table hangs by the back door." })).structuredContent["id"]);
      await round(a);
      await round(b);
      stop();
      const gist = a.did(() => a.store.put({ type: "memory", kind: "fact", body: "Zanzibar: what is hot has its hour.", meta: { sources: [id, tide] }, origin: { scope: "/work/open" } }));
      const then = a.did(() => a.store.put({ type: "memory", kind: "fact", body: "Zanzibar again.", meta: { mergedFrom: [gist, tide] }, origin: { scope: "/work/open" } }));
      const up = String((await open.call("remember", { text: "The zanzibar kiln cools in three hours now.", updates: id, how: "changed" })).structuredContent["id"]);
      const goes = String((await open.call("remember", { text: "The ferry leaves at seven on weekdays." })).structuredContent["id"]);
      await round(a);
      await round(b);
      expect(await sent()).not.toMatch(/zanzibar/i);
      expect([gist, then, up, goes].map((x) => b.store.has(x))).toEqual([false, false, false, true]);
      set("on");
      await round(a);
      await round(b);
      expect([gist, then, up].map((x) => b.store.has(x))).toEqual([true, true, true]);
      same();
    });

    test("another name on a card, a pair of tags: said only there, they wait", async () => {
      set("on");
      await open.call("remember", { text: "Ottoline has a boat at the north pier.", people: ["Ottoline"] });
      await save("Ottoline, whom we call Zanzi, fixed the flue.", { people: ["Ottoline"], tags: ["zanzikiln", "zanzikilns", "zanziboat"] });
      await round(a);
      await round(b);
      stop();
      const card = a.store.list({ type: "schema" }).find((id) => a.store.row(id)!.meta.includes('"name":"Ottoline"'))!;
      a.did(() => a.server.counterpart.schemas.addAliases(card, ["Zanzi"], "Ottoline, whom we call Zanzi, fixed the flue.", a.store.livedDay()));
      a.did(() => void a.store.recordTagMerge("zanzikilns", "zanzikiln", "night"));
      a.did(() => a.store.setMeta(notSameKey("zanziboat", "zanzikiln"), "1"));
      const before = (await logged()).length;
      await round(a);
      expect([(await logged()).length, waiting()]).toEqual([before, ["card.revise", "tag.merge", "setting"]]);
      set("on");
      await round(a);
      await round(b);
      expect([waiting(), b.store.getMeta(notSameKey("zanziboat", "zanzikiln"))]).toEqual([[], "1"]);
      expect(b.store.row(card)!.meta).toContain("Zanzi");
      same();
    });
  });
}

test("sync off and on again while a folder keeps its memories: the rows of what it shared are no news, and what was changed meanwhile is read once the folder sends", async () => {
  set("on");
  const id = await save("The kiln needs two hours to cool.", { tags: ["kiln", "kilns"] });
  a.did(() => void a.store.recordTagMerge("kilns", "kiln", "night"));
  await round(a);
  await round(b);
  a.store.syncStep((t) => t.turnOff());
  a.store.revise(id, { body: "The zanzibar kiln needs three hours to cool.", reason: "correction" });
  set("off");
  turnOn(a.store, (await log.identity()).log);
  for (let i = 0; i < 2; i += 1) await round(a);
  expect([waiting(), counts()]).toEqual([[], [0, 0]]);
  mistyped();
  for (let i = 0; i < 2; i += 1) await round(a);
  expect([waiting(), counts()]).toEqual([[], [0, 0]]);
  expect(await sent()).not.toMatch(/zanzibar/i);
  set("on");
  await round(a);
  await round(b);
  expect(b.store.row(id)!.body).toContain("zanzibar");
  same();
});

test("a round on a memory nobody gave folder settings: what it has of a folder waits and is counted, also for who only reads", async () => {
  await save("The zanzibar kiln needs two hours to cool.");
  a.server.counterpart.close();
  const bare = Store.open({ dir: a.dir, now: () => a.now, timeZone: "UTC" });
  expect((await syncRound(bare, () => log)).stopped).toBeNull();
  expect([await sent(), bare.heldForFolders()]).toEqual(["[]", 1]);
  bare.close();
});

test("the log was reset while the folder keeps its memories, and another computer has one and tells the new log: turned on again, what is new about it goes", async () => {
  set("on");
  const id = await save("The kiln needs two hours to cool.");
  await round(a);
  await round(b);
  set("off");
  await log.reset("asked");
  for (const c of [a, b, a]) await round(c);
  set("on");
  a.did(() => a.store.revise(id, { body: "The zanzibar kiln needs three hours to cool.", reason: "correction" }));
  for (const c of [a, b]) await round(c);
  expect(b.store.row(id)?.body).toContain("zanzibar");
});

test("the log was reset while a folder keeps its memories: the new one never had them, so they stay", async () => {
  set("on");
  const id = await save("The zanzibar kiln needs two hours to cool.");
  const goes = String((await open.call("remember", { text: "The ferry leaves at seven on weekdays." })).structuredContent["id"]);
  await round(a);
  set("off");
  await log.reset("asked");
  for (let i = 0; i < 2; i += 1) await round(a);
  await round(b);
  expect([b.store.has(id), b.store.has(goes)]).toEqual([false, true]);
  expect(await sent()).not.toMatch(/zanzibar/i);
  expect([waiting(), counts()]).toEqual([[], [0, 0]]);
});

test("more than one batch waits, and what may go behind it still goes", async () => {
  set("on");
  for (let i = 0; i < 230; i += 1) a.did(() => a.store.put({ type: "memory", kind: "fact", body: `Zanzibar note ${String(i)}.`, origin: { scope: "/work/a" } }));
  const goes = String((await open.call("remember", { text: "The ferry leaves at seven on weekdays." })).structuredContent["id"]);
  broken();
  await round(a);
  expect([waiting().length, counts()]).toEqual([231, [231, 0]]);
  mistyped();
  await round(a);
  expect((await logged()).map((x) => (x.payload as { memory: { id: string } }).memory.id)).toEqual([goes]);
  expect([waiting().length, counts()]).toEqual([230, [230, 0]]);
  set("on");
  await round(a);
  await round(b);
  expect(waiting()).toEqual([]);
  same();
});

test("never shared, and its folder turns out to keep its own: it leaves the queue, and so do the tags and the other name only it says", async () => {
  set("on");
  await open.call("remember", { text: "Ottoline has a boat at the north pier.", people: ["Ottoline"] });
  await round(a);
  await save("Ottoline, whom we call Zanzi, fixed the flue.", { people: ["Ottoline"], tags: ["zanzikiln", "zanzikilns"] });
  const card = a.store.list({ type: "schema" }).find((id) => a.store.row(id)!.meta.includes('"name":"Ottoline"'))!;
  a.did(() => a.server.counterpart.schemas.addAliases(card, ["Zanzi"], "Ottoline, whom we call Zanzi, fixed the flue.", a.store.livedDay()));
  a.did(() => void a.store.recordTagMerge("zanzikilns", "zanzikiln", "night"));
  broken();
  await round(a);
  expect(waiting()).toEqual(expect.arrayContaining(["save", "card.revise", "tag.merge"]));
  set("off");
  for (let i = 0; i < 2; i += 1) await round(a);
  expect([waiting(), counts()]).toEqual([[], [0, 0]]);
  expect(await sent()).not.toMatch(/zanzi/i);
});

test("deleted while its first save waits, and taken back: the other computer has it once it may go; left deleted, it never has", async () => {
  set("on");
  const back = await save("The kiln needs two hours to cool.");
  const gone = await save("The zanzibar awning sticks when it rains.");
  mistyped();
  for (const id of [back, gone]) {
    await a.server.call("recall", { ids: [id] });
    expect((await a.server.call("remember", { remove: { id } })).isError).not.toBe(true);
  }
  await round(a);
  await round(b);
  await a.server.call("remember", { remove: { id: back, undo: true } });
  await round(a);
  await round(b);
  expect([back, gone].map((id) => b.store.has(id))).toEqual([false, false]);
  set("on");
  for (const c of [a, b, a, b]) await round(c);
  expect(b.store.row(back)!.body).toBe("The kiln needs two hours to cool.");
  expect(a.store.holdState(gone)).not.toBeNull();
  expect(b.store.has(gone) && b.store.holdState(gone) === null).toBe(false);
});

describe("a night", () => {
  const dream = async (args: Record<string, unknown>): Promise<Record<string, unknown>> => (await a.server.call("dream", args)).structuredContent;
  async function dreamt(merge: readonly string[], tide: readonly string[]): Promise<string> {
    await dream({ phase: "begin" });
    await round(a);
    const d = String((await dream({ phase: "begin" }))["dream"]);
    const did = await dream({ phase: "propose", dream: d, changes: [
      { action: "merge", ids: merge, text: "The zanzibar kiln cools for two hours before anyone opens it." },
      { action: "gist", sources: tide, text: "What comes and goes by the sea has a table for it." },
    ] });
    expect(JSON.stringify(did)).not.toContain('"ok":false');
    await dream({ phase: "journal", dream: d, title: "The kiln", text: "I walked through a cooling kiln." });
    return d;
  }
  const other = async (text: string): Promise<string> => String((await open.call("remember", { text })).structuredContent["id"]);

  test("waits whole for settings that can't be read, and then goes whole", async () => {
    set("on");
    const kiln = [await save("The kiln must cool two hours before anyone opens it."), await save("Nobody opens the kiln until it has cooled for two hours.")];
    const sea = [await other("The tide table hangs by the back door."), await other("The ferry times are beside the tide table.")];
    await round(a);
    await round(b);
    const d = await dreamt(kiln, sea);
    mistyped();
    for (let i = 0; i < 2; i += 1) await round(a);
    expect((await logged()).filter((x) => x.night !== undefined)).toEqual([]);
    expect(waiting().length).toBeGreaterThan(3);
    set("on");
    await round(a);
    await round(b);
    expect(waiting()).toEqual([]);
    expect(b.store.dream(d)?.title).toBe("The kiln");
    same();
  });

  test("whose folder was turned off: the rest of it goes, the next one isn't held up, and what it made in that folder is that folder's, and stays", async () => {
    set("on");
    const kiln = [await save("The kiln must cool two hours before anyone opens it."), await save("Nobody opens the kiln until it has cooled for two hours.")];
    const sea = [await other("The tide table hangs by the back door."), await other("The ferry times are beside the tide table.")];
    await round(a);
    await round(b);
    const d = await dreamt(kiln, sea);
    set("off");
    for (let i = 0; i < 2; i += 1) await round(a);
    await round(b);
    expect(await sent()).not.toMatch(/zanzibar/i);
    expect(await sent()).toContain("has a table for it");
    expect(a.store.syncRead((t) => t.get("night.mine"))).toBeUndefined();
    // Its journal was written over those memories too: it waits with them, and nothing there waits for it.
    expect([b.store.dream(d), b.store.syncRead((t) => [...t.aside(), ...t.waiting()].length)]).toEqual([undefined, 0]);
    expect(b.store.list().map((id) => b.store.row(id)!.body).join()).toContain("has a table for it");
    const made = a.store.list({ type: "memory" }).find((id) => a.store.row(id)!.body.includes("zanzibar"))!;
    expect(a.store.syncRead((t) => t.whyHere(made))).toBe("fenced");
    // The two it was made of stay in use there.
    expect(kiln.map((id) => (b.store.contradictionsOf([id]).get(id) ?? []).length)).toEqual([0, 0]);
    set("on");
    await round(a);
    await round(b);
    expect(waiting()).toEqual([]);
    expect(b.store.has(made)).toBe(false);
    expect(b.store.dream(d)?.title).toBe("The kiln");
  });

  test("dreamed on a memory that had not gone yet, and then its folder is turned off: neither it nor what the night made of it goes", async () => {
    set("on");
    const sea = [await other("The tide table hangs by the back door."), await other("The ferry times are beside the tide table.")];
    await round(a);
    await dream({ phase: "begin" });
    await round(a);
    const d = String((await dream({ phase: "begin" }))["dream"]);
    const kiln = await save("The zanzibar kiln must cool two hours before anyone opens it.");
    a.did(() => a.store.put({ type: "memory", kind: "fact", body: "Zanzibar: what is hot has its hour.", meta: { sources: [kiln] }, origin: { scope: "/work/open" } }));
    // As the night's own steps leave them (`night-door.ts#dreamStep`).
    a.store.syncStep((t) => t.db.run("UPDATE sync_queue SET action = json_set(action, '$.night', '2026-12-01') WHERE state = 'queued' AND action LIKE '%what is hot%'"));
    await dream({ phase: "propose", dream: d, changes: [{ action: "gist", sources: sea, text: "What comes and goes by the sea has a table for it." }] });
    await dream({ phase: "journal", dream: d, title: "The sea", text: "I read the tides." });
    set("off");
    for (let i = 0; i < 2; i += 1) await round(a);
    expect(await sent()).not.toMatch(/zanzibar/i);
    expect(await sent()).toContain("has a table for it");
    expect(waiting()).toEqual([]);
  });
});

for (const when of ["before", "after"] as const) test(`somebody first named in a folder that is off, ${when} sync was turned on, is known on the other computer once an open memory names them, and linked there`, async () => {
  const early = when === "after" ? a : await computer(root, "early", log, NOON, { keep: true });
  if (when === "before") for (const d of ["2026-11-29", "2026-11-30", "2026-12-01"]) early.store.advanceClock(d);
  const shut = openServer({ dir: early.dir, session: "sess_shut", scope: "/work/a", storeNow: () => early.now, timeZone: "UTC" });
  const plain = openServer({ dir: early.dir, session: "sess_plain", scope: "/work/open", storeNow: () => early.now, timeZone: "UTC" });
  set("off");
  for (const s of [early.store, shut.counterpart.store, plain.counterpart.store]) s.fenceWith(foldersFenced(scopes));
  const say = async (s: McpServer, text: string): Promise<string> => {
    early.now += 1_000;
    const r = (await s.call("remember", { text, people: ["Quillfeather"] })).structuredContent;
    expect(r["stored"]).toBe(true);
    return String(r["id"]);
  };
  const kept = await say(shut, "Dinner with Quillfeather at the zanzibar harbour went well.");
  if (when === "before") turnOn(early.store, (await log.identity()).log);
  await round(early);
  await round(b);
  const people = (c: { readonly store: Store }): string[] => c.store.list({ type: "schema" }).filter((id) => c.store.row(id)!.meta.includes('"name":"Quillfeather"'));
  expect([(await sent()).includes("Quillfeather"), people(b)]).toEqual([false, []]);

  const first = await say(plain, "Quillfeather sent a lovely postcard from the coast.");
  const second = await say(plain, "Quillfeather rang about the summer and the boat.");
  for (const c of [early, b, early, b]) await round(c);
  expect(people(b)).toHaveLength(1);
  expect(people(b)).toEqual(people(early));
  expect([kept, first, second].map((id) => b.store.has(id))).toEqual([false, true, true]);
  for (const id of [first, second]) expect(b.store.subjectsOf(id)).toEqual(people(b));
  expect(await sent()).not.toMatch(/zanzibar/i);
  for (const s of [shut, plain]) s.counterpart.close();
  if (when === "before") early.server.counterpart.close();
});
