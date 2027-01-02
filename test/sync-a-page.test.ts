/**
 * MY PAGE, AND A SENTENCE THAT RESTS ON A MEMORY THAT STAYS HERE
 * (`core/sync/page-cut.ts`): the copy goes without it, this computer's page
 * never loses it. Through `self_page` and the night's own write, the real
 * settings file and real rounds. Invented text; "zanzibar" and "quokka" are
 * what must never leave their computers.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { openServer } from "../src/adapters/mcp/index.js";
import type { McpServer } from "../src/adapters/mcp/index.js";
import { runOnce } from "../src/adapters/claude-code/bin/runner.js";
import { foldersFenced, foldersFencedSince } from "../src/adapters/scopes.js";
import { syncRound, turnOn } from "../src/adapters/sync/round.js";
import { claimKey, pageClaims, storedTraceOf } from "../src/core/self/page.js";
import { FakeLog } from "../src/core/sync/fake-log.js";
import { finishDeletes } from "../src/core/sync/deletes.js";
import { weave, withoutHeld } from "../src/core/sync/page-cut.js";
import { syncNotes, syncState } from "../src/adapters/sync/state.js";
import { pagesApart, pagesToJoin } from "../src/core/sync/page.js";
import type { AnyAction } from "../src/core/sync/types.js";
import { computer } from "./sync-d-fixture.js";
import type { Computer } from "./sync-d-fixture.js";

const HOUR = 3_600_000;
let root: string;
let log: FakeLog;
let clock: number;
let all: Computer[];
let other: McpServer[];
let a: Computer;
let b: Computer;
beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "counterparts-sync-page-cut-"));
  clock = Date.UTC(2026, 11, 1, 12);
  log = new FakeLog(() => clock);
  [all, other] = [[], []];
  [a, b] = [await add("a"), await add("b")];
});
afterEach(() => {
  for (const s of other) s.counterpart.close();
  for (const c of all) c.server.counterpart.close();
  rmSync(root, { recursive: true, force: true });
});
/** Each keeps the memories of its own folder, `/work/<name>`, and sends those of `/work/open`. */
async function add(name: string): Promise<Computer> {
  const c = await computer(root, name, log, clock);
  folder(c, "off");
  c.store.fenceWith(foldersFenced(join(root, `${name}.json`)), foldersFencedSince(join(root, `${name}.json`)));
  for (const d of ["2026-11-30", "2026-12-01"]) c.store.advanceClock(d);
  all.push(c);
  return c;
}
const nameOf = (c: Computer): string => c.dir.split("/").at(-1) as string;
const folder = (c: Computer, mode: "on" | "off" | "broken", since = "2026-12-01T00:00:00.000Z"): void =>
  writeFileSync(join(root, `${nameOf(c)}.json`), mode === "broken" ? "{ no" : JSON.stringify({ version: 1, scopes: { [`/work/${nameOf(c)}`]: { mode, since } } }));
function pass(ms = HOUR): void {
  clock += ms;
  for (const c of all) c.now = clock;
}
const save = async (c: Computer, text: string): Promise<string> => String((await c.remember({ text }))["id"]);
async function saveOpen(c: Computer, text: string): Promise<string> {
  const s = openServer({ dir: c.dir, session: `s_open_${String(other.length)}`, scope: "/work/open", storeNow: () => c.now, timeZone: "UTC", scopesFile: join(root, `${nameOf(c)}.json`) });
  other.push(s);
  return String((await s.call("remember", { text })).structuredContent["id"]);
}
type Claim = { text: string; cites: string[] };
async function page(c: Computer, body: string, claims: Claim[] = [], reason = "kept up"): Promise<void> {
  pass();
  await c.server.call("self_page", {});
  const r = (await c.server.call("self_page", { body, reason, ...(claims.length === 0 ? {} : { claims }) })).structuredContent;
  if (r["stored"] !== true) throw new Error(JSON.stringify(r));
}
/** As the night's writer leaves it. */
function night(c: Computer, body: string, claims: Claim[] = [], more: Record<string, unknown> = {}): void {
  pass();
  const r = c.server.counterpart.revisePage(body, { by: "writer", reason: "the day", session: "s_night", trace: { cites: [], claims }, ...more });
  if (!r.written) throw new Error(r.reason);
}
async function rounds(...cs: Computer[]): Promise<void> {
  pass(1_000);
  for (let i = 0; i < 2; i += 1) for (const c of cs) expect((await syncRound(c.store, () => log)).stopped).toBeNull();
}
const body = (c: Computer): string => c.server.counterpart.self.page()?.body ?? "";
async function logged(): Promise<AnyAction[]> {
  const got = await log.read((await log.identity()).log, 0, 5_000);
  if (!got.ok) throw new Error(got.reason);
  return got.entries.map((e) => e.action as AnyAction);
}
const pages = async (): Promise<string[]> => (await logged()).flatMap((x) => (x.kind === "page.write" ? [(x.payload as { body: string }).body] : []));
const sent = async (): Promise<string> => JSON.stringify(await logged());
/** Nothing waits, and nothing moves any more. */
async function quiet(): Promise<void> {
  await rounds(a, b);
  const n = (await logged()).length;
  await rounds(a, b);
  expect((await logged()).length).toBe(n);
  for (const c of [a, b]) expect(c.store.syncRead((t) => t.allUnsent().length)).toBe(0);
}
const SHED = "The shed roof is mended.";
const KILN = "The zanzibar kiln cools for two hours.";
const GATE = "The quokka gate sticks when it rains.";

describe("rounds", () => {
  test("the sentence, its ids and the reason stay; the page here keeps it through edits made on the other", async () => {
    const id = await save(a, KILN);
    await page(a, `## Core\n\n${SHED} ${KILN}\n\n## Lately\n\nOdile came by.`, [{ text: KILN, cites: [id] }], "the zanzibar kiln went in");
    await quiet();
    expect(body(b)).toBe(`## Core\n\n${SHED}\n\n## Lately\n\nOdile came by.`);
    await page(b, `## Core\n\n${SHED} It is green now.\n\n## Lately\n\nOdile left again.`);
    await quiet();
    expect(body(a)).toBe(`## Core\n\n${SHED} ${KILN} It is green now.\n\n## Lately\n\nOdile left again.`);
    const now = a.store.readProse(a.server.counterpart.self.page()!.id);
    expect(storedTraceOf(now.meta, now.body)?.claims).toEqual([{ of: claimKey(KILN), cites: [id] }]);
    // The next one written here follows what stands there, and goes without it too.
    await page(a, `${body(a)} She waved.`);
    await quiet();
    expect(body(b)).toBe(`## Core\n\n${SHED} It is green now.\n\n## Lately\n\nOdile left again. She waved.`);
    for (const c of [a, b]) expect(pagesApart(c.store)).toEqual([]);
    expect(await sent()).not.toMatch(/zanzibar/i);
    expect(await sent()).not.toContain(id);
  });

  test("each of two keeps one of its own: both stay where they are, whoever writes, and neither is asked about", async () => {
    const [x, y] = [await save(a, KILN), await save(b, GATE)];
    await page(a, `${SHED}\n\n${KILN}`, [{ text: KILN, cites: [x] }]);
    await quiet();
    await page(b, `${body(b)}\n\n${GATE}`, [{ text: GATE, cites: [y] }]);
    await quiet();
    await page(a, `${body(a)}\n\nOdile came by.`);
    await quiet();
    await page(b, body(b).replace("mended", "mended again"));
    await quiet();
    for (const [c, mine] of [[a, KILN], [b, GATE]] as const) {
      expect(pageClaims(body(c)).sort()).toEqual(["Odile came by.", "The shed roof is mended again.", mine].sort());
      expect([pagesApart(c.store), pagesToJoin(c.store, "writer", true)]).toEqual([[], []]);
    }
    expect(await sent()).not.toMatch(/zanzibar|quokka/i);
  });

  test("written on both apart: the later stands on both with this computer's own sentence in it, and the night is asked only for what went", async () => {
    const id = await save(a, KILN);
    await page(a, SHED);
    await quiet();
    await page(a, `${SHED} ${KILN} Ines taught me to prune.`, [{ text: KILN, cites: [id] }]);
    await page(b, `${SHED} Odile likes them short.`);
    await quiet();
    expect(body(b)).toBe(`${SHED} Odile likes them short.`);
    expect(pageClaims(body(a)).sort()).toEqual([SHED, KILN, "Odile likes them short."].sort());
    for (const c of [a, b]) expect(pagesToJoin(c.store, "writer", true).filter((l) => l.startsWith("- "))).toEqual(["- Ines taught me to prune."]);
    expect(await sent()).not.toMatch(/zanzibar/i);
  });

  test("only such a sentence changed: nothing is sent; and a page that is nothing else stays whole, and keeps it beside the one that comes", async () => {
    const id = await save(a, KILN);
    await page(a, `## Kiln\n\n${KILN}`, [{ text: KILN, cites: [id] }]);
    await quiet();
    expect(await pages()).toEqual([]);
    await page(b, `## Core\n\n${SHED}`);
    await quiet();
    expect(body(a)).toBe(`## Core\n\n${SHED}\n\n## Kiln\n\n${KILN}`);
    const n = (await pages()).length;
    await page(a, body(a).replace("two hours", "three hours"), [{ text: "The zanzibar kiln cools for three hours.", cites: [id] }], "zanzibar");
    await quiet();
    expect((await pages()).length).toBe(n);
    expect(await sent()).not.toMatch(/zanzibar/i);
    await page(b, `## Core\n\n${SHED} Twice.`);
    await quiet();
    expect(body(a)).toContain("three hours");
  });

  test("the person clears it on the other computer: clear here too", async () => {
    const id = await save(a, KILN);
    await page(a, `${SHED} ${KILN}`, [{ text: KILN, cites: [id] }]);
    await quiet();
    pass();
    b.server.counterpart.self.clearPage({ reason: "start over" });
    await quiet();
    for (const c of [a, b]) expect(c.server.counterpart.self.page()).toBeNull();
    await page(b, "Odile came by in the rain.");
    await quiet();
    expect(body(a)).toBe("Odile came by in the rain.");
  });
});

describe("what a sentence rests on", () => {
  test("made from a memory that stays, at any remove; of the day's memory in another folder, it goes", async () => {
    const [id, tide] = [await save(a, KILN), await saveOpen(a, "The tide table hangs by the door.")];
    const gist = a.did(() => a.store.put({ type: "memory", kind: "fact", body: "Zanzibar: what is hot has its hour.", meta: { sources: [id, tide] }, origin: { scope: "/work/open" } }));
    await page(a, `What is hot has its zanzibar hour. The tide table hangs by the door.`, [{ text: "What is hot has its zanzibar hour.", cites: [gist] }, { text: "The tide table hangs by the door.", cites: [tide] }]);
    await quiet();
    expect(body(b)).toBe("The tide table hangs by the door.");
    const meta = b.store.readProse(b.server.counterpart.self.page()!.id);
    expect(storedTraceOf(meta.meta, meta.body)?.cites).toEqual([tide]);
  });

  test("a night's with nothing said of it stays while that night had such a memory before it, and goes on staying when it is kept; one said in a session goes", async () => {
    await save(a, KILN);
    night(a, `${SHED} Zanzibar was warm today.`);
    await page(a, `${SHED} Zanzibar was warm today. Odile came by.`);
    await quiet();
    expect(await pages()).toEqual(["Odile came by."]);
    expect(await sent()).not.toMatch(/zanzibar|the day/i);
    expect(body(a)).toBe(`${SHED} Zanzibar was warm today. Odile came by.`);
  });

  test("a night's goes when nothing it had stays here; and one that cites says so for itself", async () => {
    const tide = await saveOpen(a, "The tide table hangs by the door.");
    night(a, `${SHED} The tides matter to me.`, [{ text: "The tides matter to me.", cites: [tide] }]);
    await quiet();
    expect(body(b)).toBe(`${SHED} The tides matter to me.`);
  });

  test("a line the night sets down off the page, and a practice it moves to a skill, stay with what they rested on", async () => {
    const id = await save(a, KILN);
    await page(a, `${SHED} ${KILN}`, [{ text: KILN, cites: [id] }]);
    await quiet();
    night(a, SHED, [], { setDown: [{ line: KILN, why: "zanzibar is over", skill: "Let a zanzibar kiln cool first." }] });
    await quiet();
    const made = a.store.list().map((x) => a.store.row(x)!).filter((r) => r.origin_ref === a.server.counterpart.self.page()!.id);
    expect(made.map((r) => r.kind).sort()).toEqual(["self", "skill"]);
    expect(await sent()).not.toMatch(/zanzibar/i);
  });
});

describe("the folder settings change", () => {
  for (const how of ["off", "broken"] as const) {
    test(`${how === "off" ? "turned off" : "unreadable"} after a sentence went: it stays on both, a new one waits here, and goes when the folder sends again`, async () => {
      folder(a, "on");
      const id = await save(a, "The kiln is new since June.");
      await page(a, `${SHED} The kiln is new since June.`, [{ text: "The kiln is new since June.", cites: [id] }]);
      await quiet();
      folder(a, how);
      await page(a, `${SHED} The kiln is new since June. ${KILN}`, [{ text: KILN, cites: [id] }]);
      await rounds(a, b);
      expect(body(b)).toBe(`${SHED} The kiln is new since June.`);
      expect(await sent()).not.toMatch(/zanzibar/i);
      folder(a, "on");
      await quiet();
      expect(body(b)).toBe(`${SHED} The kiln is new since June. ${KILN}`);
      expect(body(a)).toBe(body(b));
      await page(b, `${body(b)} Odile came by.`);
      await quiet();
      expect(body(a)).toBe(`${SHED} The kiln is new since June. ${KILN} Odile came by.`);
      for (const c of [a, b]) expect(pagesApart(c.store)).toEqual([]);
    });
  }

  test("turned off while the page waits to go: it goes without the sentence, its earlier version too", async () => {
    folder(a, "on");
    const id = await save(a, KILN);
    await page(a, `${SHED} ${KILN}`, [{ text: KILN, cites: [id] }]);
    await page(a, `${SHED} ${KILN} Odile came by.`, [{ text: KILN, cites: [id] }]);
    folder(a, "off");
    await quiet();
    expect(await sent()).not.toMatch(/zanzibar/i);
    expect(body(b)).toBe(`${SHED} Odile came by.`);
    expect(body(a)).toContain(KILN);
  });
});

test("a memory deleted for good, which earlier pages said: nothing of it is left to send, and the pages go on meeting", async () => {
  const SAID = "Odile keeps the spare greenhouse key under the blue watering can.";
  const [id, open] = [await save(a, KILN), await saveOpen(a, SAID)];
  await page(a, `${SHED} ${KILN} ${SAID}`, [{ text: KILN, cites: [id] }, { text: SAID, cites: [open] }]);
  await quiet();
  expect(body(b)).toBe(`${SHED} ${SAID}`);
  await page(a, `${SHED} ${KILN}`, [{ text: KILN, cites: [id] }]);
  await quiet();
  await a.server.call("recall", { ids: [open] });
  expect((await a.server.call("remember", { remove: { id: open } })).structuredContent["remove"]).toBeDefined();
  for (let i = 0; i < 3; i += 1) {
    await rounds(a, b);
    pass(13 * HOUR);
    for (const c of [a, b]) await runOnce({ config: { dataDir: c.dir, injectionBudgetBytes: 9000, snapshots: { daily: false } }, embedder: null, build: null, now: () => c.now } as Parameters<typeof runOnce>[0]);
    await rounds(a, b);
    for (const c of [a, b]) await finishDeletes(c.store, log);
  }
  await quiet();
  for (const c of [a, b]) expect(c.store.isErased(open)).toBe(true);
  // The log's own copies are the online memory's to search (`quoted.ts`); what this computer keeps of them is gone.
  expect(await sent()).not.toMatch(/zanzibar/i);
  for (const c of [a, b]) expect(JSON.stringify(c.store.syncRead((t) => t.db.all("SELECT action FROM sync_queue")))).not.toContain("blue watering can");
  await page(b, `${SHED} Odile came by.`);
  await quiet();
  expect(pageClaims(body(a)).sort()).toEqual([SHED, KILN, "Odile came by."].sort());
  expect(pagesApart(a.store)).toEqual([]);
});

describe("a page of thirty sentences, one of them cited", () => {
  const CITED = "The zanzibar kiln cools slowly.";
  const thirty = [CITED, ...Array.from({ length: 29 }, (_, i) => `Plain sentence number ${String(i + 1)} stands.`)];
  const more = ["A new plain thing.", "A second plain thing.", "A third plain thing."];
  const went = (): number => pageClaims(body(b)).length;
  const held = (): number => syncState(a.store).pageHeld;
  const nextDay = (): void => {
    pass(24 * HOUR);
    for (const c of all) c.store.advanceClock(new Date(clock).toISOString().slice(0, 10));
  };
  const turnOff = (): void => folder(a, "off", new Date((a.now = clock)).toISOString());
  /** The memory, and then the night that writes the page, the folder turned off before or after it. */
  async function written(off: "before" | "after" | "after it went"): Promise<string> {
    folder(a, "on");
    const id = await save(a, "What the zanzibar kiln needs is time.");
    pass();
    if (off === "before") turnOff();
    nextDay();
    night(a, thirty.join(" "), [{ text: CITED, cites: [id] }]);
    if (off === "after it went") await quiet();
    pass();
    if (off !== "before") turnOff();
    await quiet();
    return id;
  }

  test("off before the night: 29 go, and the status says one didn't", async () => {
    await written("before");
    expect([went(), held()]).toEqual([29, 1]);
    expect(syncNotes({ ...syncState(a.store), signedIn: true }, a.store).filter((l) => l.startsWith("1 sentence of"))).toHaveLength(1);
    expect(await sent()).not.toMatch(/zanzibar/i);
    // The next night reads a page with that one in it, which it may have put in other words.
    nextDay();
    night(a, [...thirty, ...more].join(" "));
    await quiet();
    expect([went(), held()]).toEqual([29, 4]);
  });

  test("off after the night, before anything went: none goes", async () => {
    await written("after");
    expect([went(), held()]).toEqual([0, 30]);
  });

  test("off after the night went: all thirty stay shared, and the next night's new ones go; one that cites it stays here", async () => {
    const id = await written("after it went");
    expect([went(), held()]).toEqual([30, 0]);
    nextDay();
    night(a, [...thirty, ...more, KILN].join(" "), [{ text: KILN, cites: [id] }]);
    await quiet();
    expect([went(), held()]).toEqual([33, 1]);
  });

  test("off after a night whose page stood before the memory did: only what that night added stays", async () => {
    folder(a, "on");
    for (const c of [a, b]) c.store.syncStep((t) => t.turnOff());
    night(a, thirty.slice(1).join(" "));
    nextDay();
    nextDay();
    const id = await save(a, "What the zanzibar kiln needs is time.");
    night(a, [...thirty, ...more].join(" "), [{ text: CITED, cites: [id] }]);
    turnOff();
    for (const c of [a, b]) turnOn(c.store, (await log.identity()).log);
    await quiet();
    expect([went(), held()]).toEqual([29, 4]);
  });

  test("a memory saved after the date the setting gives: the date is wrong, and the night may have had it", async () => {
    folder(a, "on");
    await save(a, "What the zanzibar kiln needs is time.");
    nextDay();
    night(a, thirty.join(" "));
    folder(a, "off", "2026-11-20T00:00:00.000Z");
    await quiet();
    expect([went(), held()]).toEqual([0, 30]);
  });
});

test("the first merge: no version of the page, no trace and no reason has it; afterwards this computer's page still does, and a second reading says nothing new", async () => {
  for (const c of [a, b]) c.store.syncStep((t) => t.turnOff());
  const id = await save(a, KILN);
  await page(a, `${SHED} ${KILN}`, [{ text: KILN, cites: [id] }], "zanzibar");
  night(a, `${SHED} ${KILN} It is a zanzibar winter.`, [{ text: KILN, cites: [id] }]);
  await page(a, `${SHED} ${KILN} Odile came by.`, [{ text: KILN, cites: [id] }], "no more zanzibar winter");
  await page(b, GATE.replace("quokka ", ""));
  for (const c of [a, b]) turnOn(c.store, (await log.identity()).log);
  await quiet();
  expect(await sent()).not.toMatch(/zanzibar/i);
  expect(await sent()).not.toContain(id);
  expect(body(b)).toBe("The gate sticks when it rains.");
  expect(pageClaims(body(a)).sort()).toEqual(["The gate sticks when it rains.", KILN].sort());
  expect(pagesApart(b.store).map((p) => p.body)).toEqual([`${SHED} Odile came by.`]);
  const n = (await logged()).length;
  a.store.syncStep((t) => t.set("gapSince", "1"));
  await quiet();
  expect((await logged()).slice(n).filter((x) => x.kind === "page.write" && !x.id.startsWith("mrg"))).toEqual([]);
  expect(pagesApart(b.store)).toHaveLength(1);
  await page(b, `${body(b)} ${SHED}`);
  await quiet();
  expect(body(a)).toContain(KILN);
});

test("any sentences held out of any page go back where they stood, and none of a changed page is lost", () => {
  let seed = 7;
  const rnd = (n: number): number => (seed = (seed * 48_271) % 2_147_483_647) % n;
  for (let round = 0; round < 400; round += 1) {
    const lines: string[] = [];
    let k = 0;
    const say = (): string => `Word${String(round)} number ${String((k += 1))} stands.`;
    for (let s = 0; s < 1 + rnd(4); s += 1) {
      if (s > 0 || rnd(2) === 0) lines.push(`${"#".repeat(1 + rnd(3))} Part ${String(s)}`, "");
      for (let p = 0; p < rnd(4); p += 1) {
        const run = Array.from({ length: 1 + rnd(3) }, say);
        if (rnd(3) === 0) lines.push(...run.map((x) => `- ${x}`), "");
        else lines.push(run.join(rnd(2) === 0 ? " " : "\n"), "");
      }
    }
    const full = lines.join("\n").trim();
    const claims = pageClaims(full);
    const held = claims.filter(() => rnd(3) === 0).map(claimKey);
    const copy = withoutHeld(full, held);
    expect(pageClaims(copy).map(claimKey)).toEqual(claims.map(claimKey).filter((x) => !held.includes(x)));
    expect(pageClaims(weave(full, held, copy))).toEqual(claims);
    // Changed there: some go, one is new.
    const changed = `${withoutHeld(copy, pageClaims(copy).filter(() => rnd(3) === 0).map(claimKey))}\n\nSomething new there.`;
    const back = pageClaims(weave(full, held, changed)).map(claimKey);
    expect(back.filter((x) => !held.includes(x))).toEqual(pageClaims(changed).map(claimKey));
    expect(held.filter((x) => !back.includes(x))).toEqual([]);
    expect(back).toHaveLength(new Set(back).size);
  }
});

describe("a sentence put back never runs into the one beside it", () => {
  const ENDS = ["cools for two hours", "cools for two hours…", "cools for two hours...", "cools for two hours:", "cools for two hours;", "cools for two hours 🙂", "belongs to Mr.", "cools at 5 p.m."];
  const HELD = [...ENDS.map((e) => `The zanzibar kiln ${e}`), "窯は二時間で冷える。"];
  const PAGES: readonly ((h: string) => string)[] = [
    (h) => `## Lately\n\nOdile came by. ${h}`,
    (h) => `## Lately\n\n${h}\n\nOdile came by.`,
    (h) => `## Lately\n\n- The gate is green.\n- Odile came by. ${h}\n- The shed roof is mended.`,
    (h) => `## Lately\n\n> Odile came by. ${h}`,
  ];
  for (const held of HELD)
    test(JSON.stringify(held), () => {
      for (const page of PAGES) for (const add of ["Then it rained.", "then it rained", "🌧 It rained."]) {
        const ours = page(held);
        const keys = pageClaims(ours).filter((c) => /zanzibar|窯/.test(c)).map(claimKey);
        expect(keys.length).toBeGreaterThan(0);
        const shown = withoutHeld(ours, keys);
        // What a night, or another computer, adds after the sentence it stood beside.
        const theirs = shown.includes("Odile came by.") ? shown.replace("Odile came by.", `Odile came by. ${add}`) : `${shown}\n\n${add}`;
        const back = weave(ours, keys, theirs);
        for (const k of [...pageClaims(theirs).map(claimKey), ...keys]) expect(pageClaims(back).map(claimKey).filter((x) => x === k)).toHaveLength(1);
      }
    });

  test("its own lines and marks are as they were, and of two headings with one name it goes under its own", () => {
    const ours = "## Days\n\nOdile came by.\n\n## Us\n\n> The gate is green. The zanzibar kiln cools.\n> The shed roof\n> is mended.\n\n## Days\n\nThe zanzibar clay is dry.";
    const keys = pageClaims(ours).filter((c) => c.includes("zanzibar")).map(claimKey);
    const theirs = "## Days\n\nOdile came by.\n\n## Us\n\n> The gate is green.\n> The shed roof\n> is mended.\n\n## Days\n\nIt rained.";
    expect(weave(ours, keys, theirs)).toBe("## Days\n\nOdile came by.\n\n## Us\n\n> The gate is green. The zanzibar kiln cools.\n> The shed roof\n> is mended.\n\n## Days\n\nThe zanzibar clay is dry.\n\nIt rained.");
  });
});
