/**
 * A FORGOTTEN MEMORY SAID AGAIN WHERE IT CAME BY SYNC (builder A, 2027-01-02): the one that is there comes back, under
 * its own id, as for words first said on that computer (#1254), so that what anybody does to it later reaches it. Before,
 * a second one was made there, and a correction from elsewhere left the old wording in recall. Through `remember`, with
 * real stores and rounds; invented text; hermetic.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { sweepHeldRemovals } from "../src/adapters/cli/removal.js";
import { CODEX_HOST } from "../src/adapters/hosts.js";
import { openServer } from "../src/adapters/mcp/index.js";
import { syncRound } from "../src/adapters/sync/round.js";
import { whyNotBroughtBack } from "../src/core/bring-back.js";
import { FakeLog } from "../src/core/sync/fake-log.js";
import { computer } from "./sync-d-fixture.js";
import type { AnyAction, Ref } from "../src/core/sync/types.js";
import type { Computer } from "./sync-d-fixture.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const OLD = "The herring nets are mended in the long shed.";
const NEW = "The herring nets are mended by the harbour wall.";
let root: string;
let log: FakeLog;
let open: Computer[];
let clock: number;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "counterparts-sync-a-again-"));
  clock = Date.UTC(2026, 11, 1, 12);
  log = new FakeLog(() => clock);
  open = [];
});
afterEach(() => {
  for (const c of open) c.server.counterpart.close();
  rmSync(root, { recursive: true, force: true });
});
async function add(name: string): Promise<Computer> {
  const c = await computer(root, name, log, clock);
  open.push(c);
  return c;
}
function pass(ms: number): void {
  clock += ms;
  for (const c of open) c.now = clock;
}
async function rounds(...cs: Computer[]): Promise<void> {
  for (let i = 0; i < 3; i += 1) for (const c of cs) expect((await syncRound(c.store, () => log, { between: () => void sweepHeldRemovals(c.store) })).stopped).toBeNull();
}
type Out = Record<string, unknown>;
const say = async (c: Computer, args: Out): Promise<Out> => (await c.server.call("remember", args)).structuredContent;
const save = async (c: Computer, text: string): Promise<Ref> => String((await c.remember({ text }))["id"]);
const forget = (c: Computer, id: Ref): void => void c.did(() => c.store.archive(id, "pruned"));
const correct = async (c: Computer, over: Ref): Promise<Ref> => String((await c.remember({ text: NEW, updates: over, how: "corrected" }))["id"]);
async function remove(c: Computer, id: Ref): Promise<void> {
  await c.server.call("recall", { ids: [id] });
  await c.server.call("remember", { remove: { id } });
}
/** In recall with just these words, by id. */
const standing = (c: Computer, text: string): Ref[] => c.store.list({ type: "memory", archived: false }).filter((x) => c.store.row(x)?.body.toLowerCase() === text.toLowerCase() && c.store.holdState(x) === null);
const all = (text: string, ...cs: Computer[]): unknown => cs.map((c) => standing(c, text));
/** Every file of a store, for words that must be in none. */
const says = (dir: string, text: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const at = join(dir, f);
    return statSync(at).isDirectory() ? says(at, text) : readFileSync(at).includes(text) ? [at] : [];
  });
const sent = async (): Promise<AnyAction[]> => {
  const page = await log.read((await log.identity()).log, 0, 1_000);
  if (!page.ok) throw new Error(page.reason);
  return page.entries.map((e) => e.action as AnyAction);
};

/** Saved on the laptop, heard by the desk and the attic, and forgotten on those of `by`. */
async function heard(by: (cs: [Computer, Computer, Computer]) => Computer[]): Promise<{ cs: [Computer, Computer, Computer]; id: Ref }> {
  const cs: [Computer, Computer, Computer] = [await add("laptop"), await add("desk"), await add("attic")];
  const id = await save(cs[0], OLD);
  await rounds(...cs);
  pass(HOUR);
  for (const c of by(cs)) forget(c, id);
  await rounds(...cs);
  pass(DAY);
  return { cs, id };
}

describe("one the desk had from the laptop, and forgot", () => {
  test("by the desk's own nights: back under its id, and the laptop's correction takes it", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const id = await save(a, OLD);
    await rounds(a, b);
    for (let i = 0; i < 400 && b.store.row(id)?.archived === 0; i += 1) {
      const date = new Date(clock).toISOString().slice(0, 10);
      await b.server.counterpart.sessionEnd({ date, at: date });
      pass(DAY);
    }
    expect([b.store.row(id)?.archived_reason, a.store.row(id)?.archived]).toEqual(["pruned", 0]);
    expect(await say(b, { text: OLD })).toMatchObject({ stored: true, reason: "brought-back", id });
    await rounds(b, a);
    expect(all(OLD, a, b)).toEqual([[id], [id]]);
    // Live there all along: nothing of a second saving was sent.
    expect((await sent()).filter((x) => x.kind === "save")).toHaveLength(1);
    pass(HOUR);
    const now = await correct(a, id);
    await rounds(a, b);
    expect([all(OLD, a, b), all(NEW, a, b)]).toEqual([[[], []], [[now], [now]]]);
  });

  for (const who of ["laptop", "desk"] as const)
    test(`deleted later on the ${who}: gone everywhere, files too, and the same words are then a new memory`, async () => {
      const { cs, id } = await heard(([, desk]) => [desk]);
      const [a, b] = cs;
      expect(await say(b, { text: OLD })).toMatchObject({ reason: "brought-back", id });
      await rounds(...cs);
      pass(HOUR);
      await remove(who === "laptop" ? a : b, id);
      await rounds(...cs);
      expect(all(OLD, ...cs)).toEqual([[], [], []]);
      for (let i = 0; i < 3; i += 1) {
        pass(25 * HOUR);
        await rounds(...cs);
      }
      for (const c of cs) expect([c.name, c.store.isErased(id)]).toEqual([c.name, true]);
      expect(says(join(b.dir, "spans"), OLD)).toEqual([]);
      const again = await say(b, { text: OLD });
      expect(again).toMatchObject({ stored: true, reason: "minted" });
      await rounds(b, ...cs);
      expect(all(OLD, ...cs)).toEqual(cs.map(() => [again["id"]]));
    });

  test("a repeat while it is back, and back once more when it is forgotten again", async () => {
    const { cs, id } = await heard(([, desk]) => [desk]);
    const b = cs[1];
    for (let i = 0; i < 3; i += 1) {
      expect(await say(b, { text: OLD })).toMatchObject({ stored: true, reason: "brought-back", id });
      expect(await say(b, { text: OLD })).toMatchObject({ stored: false, reason: "duplicate-content" });
      await rounds(...cs);
      pass(DAY);
      forget(b, id);
    }
  });

  test("one that no proposal made goes by its own id: back twice, and new after its delete", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const id = a.did(() => a.store.put({ type: "memory", kind: "fact", body: OLD }));
    await rounds(a, b);
    expect(b.store.row(id)?.origin_ref ?? null).toBeNull();
    for (let i = 0; i < 2; i += 1) {
      forget(b, id);
      pass(DAY);
      expect(await say(b, { text: OLD })).toMatchObject({ reason: "brought-back", id });
    }
    expect(await say(b, { text: OLD })).toMatchObject({ stored: false });
    await remove(b, id);
    pass(HOUR);
    const again = await say(b, { text: OLD });
    expect(again).toMatchObject({ reason: "minted" });
    await rounds(b, a);
    expect(all(OLD, a, b)).toEqual([[again["id"]], [again["id"]]]);
  });

  test("with another capital it is the same thing said, as for a repeat", async () => {
    const { cs, id } = await heard(([, desk]) => [desk]);
    expect(await say(cs[1], { text: OLD.toUpperCase() })).toMatchObject({ reason: "brought-back", id });
    await rounds(...cs);
    await correct(cs[0], id);
    await rounds(...cs);
    expect(all(OLD, ...cs)).toEqual([[], [], []]);
  });
});

describe("all of them forgot it", () => {
  test("said on two while apart, with a title each: one everywhere, and what follows reaches it", async () => {
    const { cs, id } = await heard((x) => x);
    const [a, b, c] = cs;
    expect(all(OLD, ...cs)).toEqual([[], [], []]);
    expect(await say(b, { text: OLD, title: "Mending" })).toMatchObject({ reason: "brought-back", id });
    pass(HOUR);
    expect(await say(c, { text: OLD, title: "Nets" })).toMatchObject({ reason: "brought-back", id });
    await rounds(b, c, a);
    expect(all(OLD, ...cs)).toEqual([[id], [id], [id]]);
    expect(cs.map((x) => x.store.row(id)?.title)).toEqual(["Nets", "Nets", "Nets"]);
    expect((await sent()).filter((x) => x.kind === "save")).toHaveLength(1);
    pass(HOUR);
    await correct(a, id);
    await rounds(...cs);
    expect(all(OLD, ...cs)).toEqual([[], [], []]);
  });

  test("how much it was said to matter goes along: the highest of them, in any order", async () => {
    const { cs, id } = await heard((x) => x);
    const [a, b, c] = cs;
    await say(b, { text: OLD, relevance: 0.9, predictive: 0.2 });
    await say(c, { text: OLD, relevance: 0.3, predictive: 0.7 });
    await rounds(c, b, a);
    const of = (x: Computer): unknown => [x.store.row(id)?.relevance, x.store.row(id)?.predictive];
    expect([of(b), of(c)]).toEqual([of(a), of(a)]);
    expect(of(a)).toEqual([0.9, 0.7]);
  });
});

describe("not brought back", () => {
  test("corrected elsewhere, heard before or after it was forgotten: a repeat, named, while the correction stands; over it, a new memory", async () => {
    for (const before of [true, false]) {
      const cs = [await add(`laptop-${String(before)}`), await add(`desk-${String(before)}`)] as const;
      const [a, b] = cs;
      const text = `${OLD} ${before ? "Early." : "Late."}`;
      const id = await save(a, text);
      await rounds(...cs);
      pass(HOUR);
      if (!before) forget(b, id);
      const now = String((await a.remember({ text: `${NEW} ${before ? "Early." : "Late."}`, updates: id, how: "corrected" }))["id"]);
      await rounds(...cs);
      expect(whyNotBroughtBack(b.store, id)).not.toBeNull();
      const r = await say(b, { text });
      expect(r).toMatchObject({ stored: false, reason: "duplicate-content" });
      expect(JSON.stringify(r)).toContain(now);
      expect(await say(b, { text, updates: now, how: "changed" })).toMatchObject({ stored: true, reason: "minted" });
      await rounds(...cs);
      for (const c of cs) expect(standing(c, text)).toHaveLength(1);
    }
  });

  test("corrected or deleted elsewhere, unheard: it comes back here, and goes when that is heard", async () => {
    for (const how of ["corrected", "deleted"]) {
      const cs = [await add(`laptop-${how}`), await add(`desk-${how}`)] as const;
      const [a, b] = cs;
      const text = `${OLD} ${how}.`;
      const id = await save(a, text);
      await rounds(...cs);
      forget(b, id);
      pass(HOUR);
      if (how === "deleted") await remove(a, id);
      else await a.remember({ text: `${NEW} Since.`, updates: id, how });
      await rounds(a);
      pass(HOUR);
      expect(await say(b, { text, title: "Nets" })).toMatchObject({ reason: "brought-back", id });
      await rounds(b, a);
      expect(all(text, ...cs)).toEqual([[], []]);
      for (let i = 0; i < 3; i += 1) {
        pass(25 * HOUR);
        await rounds(...cs);
      }
      expect(all(text, ...cs)).toEqual([[], []]);
      expect(cs.map((c) => c.store.isErased(id))).toEqual(how === "deleted" ? [true, true] : [false, false]);
    }
  });

  test("on its 24 hours, or put away by a person: a new memory", async () => {
    for (const how of ["held", "put away"]) {
      const cs = [await add(`laptop-${how.slice(0, 3)}`), await add(`desk-${how.slice(0, 3)}`)] as const;
      const [a, b] = cs;
      const text = `${OLD} ${how}.`;
      const id = await save(a, text);
      await rounds(...cs);
      if (how === "held") await remove(b, id);
      else b.did(() => b.store.archive(id, "no longer wanted"));
      const r = await say(b, { text });
      expect(r).toMatchObject({ stored: true, reason: "minted" });
      expect(r["id"]).not.toBe(id);
    }
  });

  test("by a write-up, or by another host's model: a repeat, as on one computer", async () => {
    const { cs, id } = await heard(([, desk]) => [desk]);
    const b = cs[1];
    for (const late of [{ writeUp: { session: "sess_w", happenedOn: null } }, { night: true }]) {
      const up = await b.server.counterpart.submitSessionEnd({ content: OLD, kind: "fact" }, { session: "sess_w", scope: "/work/desk", ...late });
      expect(up).toMatchObject({ deposited: false, reason: "duplicate-content" });
    }
    const reader = openServer({ dir: b.dir, session: "sess_r", scope: "/work/desk", host: CODEX_HOST, storeNow: () => clock, timeZone: "UTC" });
    expect((await reader.call("remember", { text: OLD })).structuredContent).toMatchObject({ stored: false, reason: "duplicate-content" });
    reader.counterpart.close();
    expect(b.store.row(id)?.archived).toBe(1);
  });

  test("in another project: a memory of its own, and the forgotten one stays so", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    a.store.syncStep((t) => t.setAddress("/work/laptop", "example.org/nets", clock));
    b.store.syncStep((t) => t.setAddress("/work/desk", "example.org/boats", clock));
    const id = await save(a, OLD);
    await rounds(a, b);
    forget(b, id);
    pass(HOUR);
    expect(await say(b, { text: OLD })).toMatchObject({ stored: true, reason: "minted" });
    expect(b.store.row(id)?.archived).toBe(1);
  });
});
