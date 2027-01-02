/**
 * WHAT HANGS ON A REFLECTION'S ENTRY GOES WITH ITS WORDS (2027-01-02). A dream can record a feeling on an entry, and the
 * nightly tagging gives it tags. When the entry loses what quotes a deleted memory, those of them that say it go too:
 * out of sight as soon as it is deleted, back with an undo, gone with the erase. Through the real doors: `remember`, a
 * dream, a reflection, the nightly tagging, `remove`. Invented words; one temp directory per test, removed after.
 */
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { sweepHeldRemovals } from "../src/adapters/cli/removal.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import { NIGHT_CHILD_ENV } from "../src/adapters/spawn.js";
import { CUT_MARK } from "../src/core/cut-night.js";
import { Counterpart } from "../src/core/counterpart.js";
import { stillSaid } from "../src/core/other-words.js";
import { holdForRemoval, releaseHold } from "../src/core/removal-hold.js";
import { quotedByReason } from "../src/core/store/night-words.js";

const SAID = "Zebulon sold the quagga saddle to pay the vet.";
const KETTLE = "The kettle sang while the boats went out past the wall.";
const DAY = 86_400_000;

let dir: string;
let now: number;
let c: Counterpart;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "counterparts-entry-beside-"));
  now = Date.UTC(2026, 11, 1, 12);
  c = Counterpart.open({ dir, now: () => now, timeZone: "UTC" });
});
afterEach(() => {
  c.close();
  rmSync(dir, { recursive: true, force: true });
});

let sessions = 0;
async function call(name: string, args: Record<string, unknown>, env: Record<string, string> = {}): Promise<Record<string, unknown>> {
  const r = await server(env).call(name as Parameters<McpServer["call"]>[0], args);
  expect([name, r.isError === true ? r.structuredContent : false]).toEqual([name, false]);
  return r.structuredContent;
}
let servers = new Map<string, McpServer>();
beforeEach(() => void (servers = new Map()));
/** One for the chat and one for the nightly tagging's own child. */
function server(env: Record<string, string>): McpServer {
  const key = JSON.stringify(env);
  const had = servers.get(key);
  if (had !== undefined) return had;
  sessions += 1;
  const made = new McpServer({ counterpart: c, session: `s${String(sessions)}`, scope: dir, registryDir: dir, env });
  servers.set(key, made);
  return made;
}
const save = async (text: string): Promise<string> => String((await call("remember", { text }))["id"]);

/** A reflection that says it, tagged by the night, with two feelings a later dream recorded on it. `cited`: it rests on the memory. */
async function night(cited: boolean): Promise<{ id: string; entry: string }> {
  const other = await save("The ferry leaves at seven on Fridays.");
  const before = cited ? await save(SAID) : null;
  const dream = String((await call("dream", { phase: "begin" }))["dream"]);
  await call("dream", { phase: "journal", dream, title: "A yard", text: "Lamps over a yard." });
  const reflection = String((await call("reflect", { phase: "begin", dream }))["reflection"]);
  await call("reflect", { phase: "finish", reflection, title: "Early", entry: `I like the harbour early. ${SAID} ${KETTLE}`, cites: [before ?? other] });
  const entry = c.store.reflection(reflection)!.entry_id!;
  const tagger = { [NIGHT_CHILD_ENV]: "tags" };
  expect(JSON.stringify(await call("dream", { phase: "tags" }, tagger))).toContain(entry);
  expect(await call("dream", { phase: "tags", tagged: [{ id: entry, tags: ["harbour", "quagga saddle", "zebulon"] }], merges: [], kinds: [] }, tagger)).toMatchObject({ tagged: 1, tags: 3 });
  now += 2 * DAY;
  await save("The bakery opens at six now.");
  const d = c.dreams.begin({ session: "later" });
  if (!d.ok) throw new Error(d.reason);
  const feel = (emotion: string, carried_by: string): Record<string, unknown> => ({ action: "feeling-now", id: entry, core: "calm", emotion, strength: 0.2, carried_by });
  const out = c.dreams.propose({ dream: d.bundle.dream, session: "later", changes: [feel("relieved", SAID), feel("calm", "the kettle, and nobody up yet")] } as unknown as Parameters<typeof c.dreams.propose>[0]);
  expect(out.ok && out.results.every((r) => r.ok)).toBe(true);
  c.dreams.journal({ dream: d.bundle.dream, session: "later", text: "Boats, far out." });
  now += 60_000;
  return { id: before ?? (await save(SAID)), entry };
}
const remove = async (id: string): Promise<string> => {
  await call("recall", { ids: [id] });
  const r = (await call("remember", { remove: { id } }))["remove"] as Record<string, unknown>;
  expect(r["ok"]).toBe(true);
  return String(r["note"]);
};
/** The tables that still hold a word of it, of all there are. */
const everywhere = (): string[] =>
  c.store["ops"].all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'").flatMap(({ name }) => (/quagga|zebulon/i.test(JSON.stringify(c.store["ops"].all(`SELECT * FROM "${name}"`))) ? [name] : []));
const stored = (): string => JSON.stringify(["feelings", "traits", "memory_tags"].map((t) => c.store["ops"].all(`SELECT * FROM ${t} ORDER BY rowid`)));
/** The lists made of tags, as shown, and with the store's own answer once nothing is held. */
const lists = (): unknown => {
  const s = c.store.asShown();
  return [s.tagCounts(), s.tagCounts({ limit: 2 }), ...[["harbour"], ["zebulon"], ["Quagga Saddle", "harbour"], ["ferry"]].flatMap((t) => [s.tagNeighbours(t), s.tagNeighbours(t, { limit: 1 })]), s.memoriesTagged("harbour"), s.memoriesTagged("zebulon")];
};
/** Every read of them there is. */
function read(entry: string): { tags: string[]; words: string[]; all: string } {
  const s = c.store.asShown();
  const all = [s.feelingsFor(entry), s.feelingsLive(), s.feelingsSince(0), [...s.feelingsOn([entry])], s.traitsFor(entry), s.tagsOf(entry), s.tagUses().filter((t) => t.memoryId === entry), s.tagCounts(), s.memoriesTagged("quagga saddle"), s.memoriesTagged("zebulon", { limit: 5 })];
  return { tags: s.tagsOf(entry).map((t) => t.tag), words: s.feelingsFor(entry).map((f) => f.carried_by), all: JSON.stringify(all) };
}

test("an entry that loses a sentence: the feeling and the tags that say it go, the others stay; an undo brings them back", async () => {
  const { id, entry } = await night(false);
  c.store.tagMemory(await save("The harbour wall was painted."), ["harbour", "ferry", "zzz"], "night");
  const was = read(entry);
  expect(was.tags).toEqual(["harbour", "quagga saddle", "zebulon"]);
  const rows = stored();
  const note = await remove(id);
  // They go with it, so nobody is asked about them.
  expect(note).not.toContain(entry);
  const check = (): void => {
    expect(c.store.asShown().row(entry)!.body).toContain(CUT_MARK);
    const now = read(entry);
    expect(now.tags).toEqual(["harbour"]);
    expect(now.words[0]).toBe("");
    expect(now.words[1]).toContain("the kettle, and nobody up yet");
    expect(now.all).not.toMatch(/quagga|zebulon/i);
    expect(c.store.feelingsFor(entry).map((f) => [f.core, f.strength])).toEqual([["calm", 0.2], ["calm", 0.2]]);
  };
  check();
  expect(releaseHold(c.store, id).ok).toBe(true);
  expect(read(entry)).toEqual(was);
  expect(stored()).toBe(rows);

  await remove(id);
  now += DAY + 60_000;
  const held = lists();
  sweepHeldRemovals(c.store, { now });
  check();
  expect(everywhere()).toEqual([]);
  // What was shown in those hours is what the erase left.
  expect(held).toEqual(lists());
});

test("two deleted memories in one entry: what is shown is what both erases leave, in either order", async () => {
  for (const first of ["saddle", "kettle"]) {
    const { id, entry } = await night(false);
    const other = await save(KETTLE);
    c.store.tagMemory(entry, ["kettle", "kettle sang"], "night");
    for (const x of first === "saddle" ? [id, other] : [other, id]) {
      expect(holdForRemoval(c.store, x).ok).toBe(true);
      now += 60_000;
    }
    const shown = [read(entry), lists(), c.store.asShown().row(entry)!.body];
    expect(JSON.stringify(shown)).not.toMatch(/quagga|zebulon/i);
    now += DAY;
    sweepHeldRemovals(c.store, { now });
    expect([id, other].map((x) => c.store.isHeld(x) || (c.store.row(x)?.body ?? "") !== "")).toEqual([false, false]);
    expect([read(entry), lists(), c.store.row(entry)!.body]).toEqual(shown as never);
    c.close();
    rmSync(dir, { recursive: true, force: true });
    dir = mkdtempSync(join(tmpdir(), "counterparts-entry-beside-"));
    c = Counterpart.open({ dir, now: () => now, timeZone: "UTC" });
    servers.clear();
  }
});

test("an entry that goes whole takes every tag, and the words of every feeling, with it", async () => {
  const { id, entry } = await night(true);
  await remove(id);
  const check = (): void => {
    expect(c.store.asShown().row(entry)!.body).toStartWith("[This reflection was redacted");
    expect(read(entry)).toMatchObject({ tags: [], words: ["", ""] });
  };
  check();
  now += DAY + 60_000;
  sweepHeldRemovals(c.store, { now });
  check();
  expect(c.store.tagsOf(entry)).toEqual([]);
  expect(c.store.feelingsFor(entry).map((f) => f.carried_by)).toEqual(["", ""]);
});

test("an erase cut off between the entry and its tags leaves both as they were, and the next clean-up does both", async () => {
  const { id, entry } = await night(false);
  await remove(id);
  const body = c.store.row(entry)!.body;
  const rows = stored();
  const db = c.store["ops"];
  const run = db.run.bind(db);
  let cut = 0;
  Object.assign(db, { run: (sql: string, ...a: never[]) => {
    if (sql.startsWith("DELETE FROM memory_tags WHERE memory_id = ? AND tag")) {
      // The entry and its feeling are written by now.
      expect([c.store.row(entry)!.body.includes("quagga"), c.store.feelingsFor(entry)[0]!.carried_by]).toEqual([false, ""]);
      cut += 1;
      throw new Error("the computer stopped");
    }
    return run(sql, ...a);
  } });
  now += DAY + 60_000;
  try {
    sweepHeldRemovals(c.store, { now });
  } catch {
    /* as a stop would be */
  }
  expect(cut).toBeGreaterThan(0);
  expect([c.store.row(entry)!.body, stored()]).toEqual([body, rows]);
  expect(read(entry).all).not.toMatch(/quagga|zebulon/i);
  Object.assign(db, { run });
  now += 2 * 3_600_000;
  sweepHeldRemovals(c.store, { now });
  expect(c.store.row(entry)!.body).toContain(CUT_MARK);
  expect(stored()).not.toMatch(/quagga|zebulon/i);
});

test("the terminal's plan doesn't name such an entry for its feeling; an update made in those hours copies no such words", async () => {
  const { id, entry } = await night(false);
  expect(stillSaid(c.store, id, []).named.map((x) => x.id)).not.toContain(entry);
  await remove(id);
  await call("recall", { ids: [entry] });
  const next = String((await call("remember", { text: "I like the harbour early, and the evenings too by now.", kind: "self", updates: entry, how: "changed" }))["id"]);
  expect(c.store.feelingsFor(next).length + c.store.tagsOf(next).length).toBeGreaterThan(0);
  expect(JSON.stringify([c.store.tagsOf(next), c.store.feelingsFor(next)])).not.toMatch(/quagga|zebulon/i);
});

test("a feeling on a cut entry that the cut leaves is still named, never neither", async () => {
  const { id, entry } = await night(false);
  for (const words of ["the vet was paid", "quagga saddle, sold to pay the vet", "Zebulon", "paid the vet for the quagga", "sold the saddle to pay the vet", "the harbour"]) {
    c.store["ops"].run("UPDATE feelings SET carried_by = ? WHERE memory_id = ?", words, entry);
    const named = stillSaid(c.store, id, []).named.some((x) => x.id === entry);
    expect(holdForRemoval(c.store, id).ok).toBe(true);
    const gone = c.store.asShown().feelingsFor(entry).every((f) => f.carried_by === "");
    expect([words, named && gone]).toEqual([words, false]);
    if (!gone) expect([words, quotedByReason(c.store, c.store["ops"], c.store.row(id)!, [id])(words) && !named]).toEqual([words, false]);
    expect(releaseHold(c.store, id).ok).toBe(true);
  }
});

test("a reflection named for a feeling on it is named as it is shown: not by a title that quotes another memory deleted today", async () => {
  const { id, entry } = await night(false);
  const KILN = "Ottoline fires the kiln on Fridays, whatever the weather.";
  const kiln = await save(KILN);
  c.store.revise(entry, { title: `Reflected: ${SAID}`, reason: "test" });
  c.store["ops"].run("UPDATE feelings SET carried_by = ? WHERE memory_id = ?", KILN, entry);
  expect(stillSaid(c.store, kiln, []).named.find((x) => x.id === entry)?.title).toContain("quagga");
  await remove(id);
  await call("recall", { ids: [kiln] });
  const said = JSON.stringify(await call("remember", { remove: { id: kiln } }));
  expect(said).toContain(entry);
  expect(said).not.toMatch(/quagga|zebulon/i);
});

test("a reflection's automatic title isn't carried into what replaces it, which gets one from its own text; a given title is", async () => {
  for (const title of [undefined, "Early"]) {
    const other = await save(`The ferry leaves at seven, ${title ?? "they say"}.`);
    const dream = String((await call("dream", { phase: "begin" }))["dream"]);
    await call("dream", { phase: "journal", dream, title: "A yard", text: "Lamps over a yard." });
    const reflection = String((await call("reflect", { phase: "begin", dream }))["reflection"]);
    await call("reflect", { phase: "finish", reflection, entry: `I like the harbour early. Then: ${SAID} The kettle sang.`, cites: [other], ...(title === undefined ? {} : { title }) });
    const entry = c.store.reflection(reflection)!.entry_id!;
    now += 2 * DAY;
    await call("recall", { ids: [entry] });
    const text = `I like the harbour early, and the evenings too by now.\nThe kettle sang${title === undefined ? "" : ", twice"}.`;
    const said = await call("remember", { text, kind: "self", updates: entry, how: "changed" });
    expect(c.store.row(String(said["id"]))!.title).toBe(title === undefined ? "I like the harbour early, and the evenings too by now." : "Reflected: Early");
    expect([said["titleCarried"] === undefined, said["titleAsked"]]).toEqual([title === undefined, undefined]);
    now += DAY;
  }
});

test("a title carried over before, that quotes the memory: the delete names it", async () => {
  const id = await save(SAID);
  const later = c.store.put({ type: "memory", kind: "self", title: `Reflected: I like the harbour early. Then: ${SAID}`, body: "I like the harbour early, and the evenings too by now." });
  expect(stillSaid(c.store, id, []).named.map((x) => x.id)).toEqual([later]);
});
