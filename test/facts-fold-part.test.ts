/**
 * THE FOLDED MEMORY THAT MATCHED, UNDER ITS SUMMARY, IN FACTS MODE
 * (2026-12-22, `adapters/mcp/facts-part.ts`). Through the doors: saves, changes
 * and deletes by `remember`, folds by the dream tool, questions by the recall
 * tool. No model is called. Hermetic: a temp dir made and removed here;
 * everything in it invented.
 */
import { afterEach, beforeEach, describe, expect, setSystemTime, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { openAdapter } from "../src/adapters/claude-code/index.js";
import { ownerRemoval } from "../src/adapters/cli/removal.js";
import { FACTS_PARTS_ROOM, FACTS_PARTS_SHARE } from "../src/adapters/mcp/facts.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import { readScopes, scopesPath, setScope, writeScopes } from "../src/adapters/scopes.js";
import { flag, settle, supersede } from "../src/core/reconsolidation.js";
import { PRUNE_ARCHIVE_REASON } from "../src/core/sleep/index.js";
import { FOLD_SOURCE } from "../src/core/types.js";
import { findable } from "./store-fixture.js";

const WRITER = "a7a7a7a7-0000-4000-8000-000000000003";
const ASKER = "c9c9c9c9-0000-4000-8000-000000000001";
const NIGHT = "b8b8b8b8-0000-4000-8000-0000000000ab";
const NIGHT_ENV = { COUNTERPARTS_NIGHT_CHILD: "dream", COUNTERPARTS_NIGHT_RUN: "1" };

let root: string;
let HERE: string;
let lastDream = "";
const closers: { close(): void }[] = [];

/** Noon on a day; 2026-10-30 is a Friday. */
const on = (day: string): void => {
  setSystemTime(new Date(`${day}T12:00:00.000Z`));
};

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(existsSync("/tmp") ? "/tmp" : tmpdir(), "cp-fold-part-")));
  writeFileSync(join(root, "config.json"), "{}\n");
  HERE = folder("greenhouse");
  on("2026-10-30");
});

afterEach(() => {
  setSystemTime();
  for (const c of closers.splice(0)) {
    try {
      c.close();
    } catch {
      /* already closed */
    }
  }
  rmSync(root, { recursive: true, force: true });
});

type Adapter = ReturnType<typeof openAdapter>;

function folder(name: string): string {
  const dir = join(root, name);
  mkdirSync(dir, { recursive: true });
  return dir;
}

function adapter(): Adapter {
  const a = openAdapter(
    { dataDir: join(root, "store"), injectionBudgetBytes: 9_000, timeZone: "UTC" },
    { command: "/bin/true", args: ["runner"], spawner: () => ({ pid: 1 }), embedder: null, configPath: join(root, "config.json") },
  );
  closers.push(a.counterpart);
  const store = findable(a.counterpart.store);
  for (let i = 0; i < 60; i++) store.put({ type: "memory", kind: "fact", body: `Unrelated record ${String(i)} about item${String(i)} and widget${String(i)}.` });
  return a;
}

function server(a: Adapter, session = WRITER, opts: { env?: Record<string, string>; scope?: string; ceiling?: number } = {}): McpServer {
  return new McpServer({
    counterpart: a.counterpart,
    session,
    scope: opts.scope ?? HERE,
    registryDir: root,
    scopesFile: scopesPath(join(root, "config.json")),
    env: opts.env ?? {},
    ...(opts.ceiling === undefined ? {} : { resultCeilingChars: opts.ceiling }),
  });
}

async function save(a: Adapter, title: string, text: string, extra: Record<string, unknown> = {}, scope = HERE): Promise<string> {
  const r = await server(a, WRITER, { scope }).call("remember", { title, text, salience: 0.7, ...extra });
  expect(r.isError === true ? r.structuredContent : null).toBeNull();
  const id = r.structuredContent["id"] as string;
  if ((r.structuredContent["settled"] as { held?: boolean } | undefined)?.held === true) {
    const done = await server(a).call("remember", { settle: { holds: id, over: extra["updates"], how: extra["how"], why: "it moved" } });
    expect(done.isError).not.toBe(true);
  }
  return id;
}

/** One night's fold of `sources`; the summary's id. */
async function fold(a: Adapter, sources: readonly string[], title = "The boiler, that week", text = "The boiler was looked over and left running."): Promise<string> {
  const s = server(a, NIGHT, { env: NIGHT_ENV });
  const dream = String((await s.call("dream", { phase: "begin", session: NIGHT })).structuredContent["dream"]);
  const out = (await s.call("dream", { phase: "propose", session: NIGHT, dream, changes: [{ action: "gist", fold: true, sources, title, text }] })).structuredContent;
  expect(out["refused"] ?? []).toEqual([]);
  await s.call("dream", { phase: "close", session: NIGHT, dream, title: "A quiet night", journal: "Folded a few things." });
  const ref = String(a.counterpart.store.dreamChanges(dream).at(-1)?.ref);
  for (const id of sources) expect(a.counterpart.store.contradictionBetween(ref, id)?.source).toBe("fold");
  lastDream = dream;
  return ref;
}

/** A summary of summaries, at the settle door the night uses: a night keeps a dream's own words out of its folds. */
async function foldAgain(a: Adapter, over: readonly string[], title = "The boiler, that month", text = "A month of upkeep on the boiler.", extra: Record<string, unknown> = {}): Promise<string> {
  const g = await save(a, title, text, extra);
  const store = a.counterpart.store;
  for (const x of over) expect(supersede(store, { holds: g, over: x, how: "changed", source: FOLD_SOURCE, actor: "dream", actorId: lastDream, why: "folded", day: store.livedDay(), closeFlags: false }).ok).toBe(true);
  return g;
}

interface Asked {
  readonly scope?: string;
  readonly page?: number;
  readonly night?: boolean;
}

const LINE = /^   earlier(?: \([^\n]*?\))?, folded into the memory above on [^\n]*\n?/gm;
/** The page with the new lines taken out. */
const without = (t: string): string => t.replace(LINE, "").trimEnd();
const linesOf = (t: string): string[] => (t.match(LINE) ?? []).map((l) => l.trim());

async function raw(a: Adapter, question: string, opts: Asked = {}): Promise<Record<string, unknown>> {
  const s = server(a, opts.night === true ? NIGHT : ASKER, { ...(opts.night === true ? { env: NIGHT_ENV } : {}), ...(opts.scope === undefined ? {} : { scope: opts.scope }) });
  const r = await s.call("recall", { question, mode: "facts", ...(opts.page === undefined ? {} : { page: opts.page }) });
  expect(r.isError).not.toBe(true);
  return r.structuredContent;
}

const setSwitch = (a: Adapter, value: boolean): void => {
  (a.counterpart.recall.tunables as { FACTS_FOLD_PART: boolean }).FACTS_FOLD_PART = value;
};

/** The answer; every one asked here equals the page with the switch off, but for the new lines. */
async function ask(a: Adapter, question: string, opts: Asked = {}): Promise<string> {
  const lit = await raw(a, question, opts);
  setSwitch(a, false);
  const off = await raw(a, question, opts);
  setSwitch(a, true);
  const text = String(lit["answer"]);
  expect(linesOf(String(off["answer"]))).toEqual([]);
  expect(without(text)).toBe(String(off["answer"]));
  expect({ ...lit, answer: "", chars: 0 }).toEqual({ ...off, answer: "", chars: 0 });
  return text;
}

/** The words that tell sit past the first 60 characters: a `part:` line, as ever, shows a title only. */
const VALVE = "The boiler valve is a brass quarter-turn, left of the door";
const PUMP = "The boiler pump hums when its filter clogs";
const valve = (a: Adapter, scope = HERE): Promise<string> => save(a, "Boiler valve by the door", `${VALVE}.`, {}, scope);
const pump = (a: Adapter, scope = HERE): Promise<string> => save(a, "Boiler pump and its filter", `${PUMP}.`, {}, scope);
const shows = (t: string, words: string): boolean => linesOf(t).some((l) => l.includes(words));

async function hold(a: Adapter, id: string): Promise<void> {
  const s = server(a);
  await s.call("recall", { ids: [id] });
  await s.call("remember", { remove: { id } });
  expect(a.counterpart.store.holdState(id)).not.toBeNull();
}

describe("the folded memory that matched", () => {
  test("its words are under the summary, dated, said to be earlier", async () => {
    const a = adapter();
    const [x, y] = [await valve(a), await pump(a)];
    on("2026-10-31");
    await fold(a, [x, y]);
    const t = await ask(a, "boiler valve");
    expect(linesOf(t)).toEqual([`earlier (learned 10-30), folded into the memory above on 10-31; the memory above is later: "${VALVE}."`]);
    // Under the summary's own words.
    const lines = t.split("\n");
    const at = lines.findIndex((l) => l.includes("the memory above is later"));
    expect(lines[at - 1]).toContain("looked over and left running");
  });

  test("one line, and it is the best match", async () => {
    const a = adapter();
    await fold(a, [await valve(a), await pump(a)]);
    expect(linesOf(await ask(a, "boiler pump filter"))[0]).toContain(PUMP);
    const both = linesOf(await ask(a, "boiler valve brass"));
    expect(both).toHaveLength(1);
    expect(both[0]).toContain(VALVE);
  });

  test("a job changed, folded in one night: the newer summary leads, the older part is marked earlier", async () => {
    const a = adapter();
    on("2026-10-26");
    const old = await save(a, "Robin's job", "Robin works at the harbour bakery on the early shift.");
    on("2026-10-29");
    const now = await save(a, "Robin's new job", "Robin began at the town library this week.", { occurredOn: "2026-10-28" });
    on("2026-10-31");
    const f = await fold(a, [old, now], "Robin's work", "Robin left baking for books and is at the town library now.");
    const t = await ask(a, "does Robin work at the harbour bakery?");
    expect(t.indexOf(f)).toBeLessThan(t.indexOf("harbour bakery on the early shift"));
    expect(t.slice(0, t.indexOf("\n   earlier (")).includes("at the town library now")).toBe(true);
    expect(linesOf(t)).toEqual(['earlier (learned 10-26), folded into the memory above on 10-31; the memory above is later: "Robin works at the harbour bakery on the early shift."']);
    // The event date, as other results show it.
    expect(linesOf(await ask(a, "when did Robin begin?"))[0]).toStartWith("earlier (happened Wed 10-28 · learned 10-29), folded into");
  });

  for (const newerFirst of [false, true]) {
    test(`two that match alike: the newer (gathered ${newerFirst ? "first" : "last"})`, async () => {
      const a = adapter();
      on("2026-10-26");
      const broken = await save(a, "Boiler is broken", "The boiler is broken now, says the whole of the glasshouse crew.");
      on("2026-10-29");
      const mended = await save(a, "Boiler is mended", "The boiler is mended now, says the whole of the glasshouse crew.");
      await foldAgain(a, newerFirst ? [mended, broken] : [broken, mended], "The boiler, end of October", "The crew has seen to it, and that was that.");
      expect(linesOf(await ask(a, "how do things stand with the boiler?"))[0]).toContain("is mended now");
    });
  }

  test("no part matched: no line", async () => {
    const a = adapter();
    await fold(a, [await valve(a), await pump(a)], "That week", "Somebody swept the chimney flue.");
    const t = await ask(a, "chimney flue");
    expect(t).toContain("swept the chimney flue");
    expect(linesOf(t)).toEqual([]);
  });

  test("a part that matched only weakly, by the page's own bar: no line", async () => {
    const a = adapter();
    // "door" is in many memories, so it weighs little beside the rest of the question.
    for (let i = 0; i < 45; i++) a.counterpart.store.put({ type: "memory", kind: "fact", body: `Note ${String(i)} about a door numbered ${String(i)}.` });
    const x = await save(a, "Painted", "The door was painted green in spring.");
    await fold(a, [x, await pump(a)], "Chimney flue and brush", "Chimney flue swept with the long brush, ladder and lantern.");
    const t = await ask(a, "chimney flue brush ladder lantern swept door");
    expect(t).toContain("long brush");
    expect(shows(t, "painted green")).toBe(false);
    expect(shows(await ask(a, "painted green"), "painted green")).toBe(true);
  });

  test("the summary already says it: no line", async () => {
    const a = adapter();
    await fold(a, [await valve(a), await pump(a)], "The boiler, that week", `Looked over: the boiler valve is a brass quarter-turn, left of the door; all well.`);
    expect(linesOf(await ask(a, "boiler valve"))).toEqual([]);
  });

  test("whole up to 1,200 characters; a longer one is cut at a sentence end, and says how to open it", async () => {
    const a = adapter();
    const long = (n: number): string => Array.from({ length: n }, (_, i) => `Boiler step ${String(i)} is to turn the grey wheel ${String(i)} times and wait.`).join(" ");
    const x = await save(a, "Boiler steps", long(19));
    expect(long(19).length).toBeGreaterThan(1_000);
    expect(long(19).length).toBeLessThan(1_200);
    await fold(a, [x, await pump(a)]);
    expect(linesOf(await ask(a, "boiler grey wheel"))[0]).toEndWith(`"${long(19)}"`);
    const y = await save(a, "Kiln steps", long(40).replaceAll("Boiler", "Kiln"));
    await fold(a, [y, await save(a, "Kiln cone six", "The kiln fires to cone six.")], "The kiln", "The kiln was fired.");
    const cut = linesOf(await ask(a, "kiln grey wheel"))[0] as string;
    expect(cut).toMatch(new RegExp(`and wait\\." \\[\\d+ more characters: recall ${y}\\]$`));
    expect(cut.length).toBeLessThan(FACTS_PARTS_ROOM);
  });

  test("a question with only a time: as it was", async () => {
    const a = adapter();
    on("2026-10-31");
    await fold(a, [await valve(a), await pump(a)]);
    const t = await ask(a, "what happened on 2026-10-31?");
    expect(t).toContain("looked over and left running");
    expect(linesOf(t)).toEqual([]);
    expect(shows(await ask(a, "what happened with the boiler valve on 2026-10-31?"), VALVE)).toBe(true);
  });

  test("a fold of a fold: the part is under the summary on the page", async () => {
    const a = adapter();
    const f = await fold(a, [await valve(a), await pump(a)]);
    on("2026-11-05");
    const g = await foldAgain(a, [f]);
    const t = await ask(a, "boiler valve brass");
    expect(t).toContain(`· ${g} ·`);
    expect(linesOf(t)).toEqual([`earlier (learned 10-30), folded into the memory above on 11-05; the memory above is later: Boiler valve by the door: "${VALVE}."`]);
  });
});

describe("the rest of the page", () => {
  test("many questions, full pages, page 2, and pages short of room: the same but for the new lines", async () => {
    const a = adapter();
    const things = ["anvil", "bucket", "chisel", "dibber", "easel", "funnel", "gimlet", "hacksaw", "jigsaw", "kettle", "ladder", "mallet", "nailer", "oilcan"];
    for (const [i, t] of things.entries()) {
      on(`2026-10-${String(10 + i)}`);
      const filler = Array.from({ length: 14 }, (_, n) => `Mark ${String(n * i + n)} on the ${t} was seen from the ${["door", "window", "bench", "sink"][(n + i) % 4] as string} side.`).join(" ");
      const x = await save(a, `The ${t} is kept in the shed`, `The ${t} hangs on hook ${String(i)} of the shed wall, handle down.`);
      const y = await save(a, `The ${t} was cleaned`, `The ${t} was cleaned with soda and dried in the shed.`);
      await foldAgain(a, [x, y], `Shed: the ${t}`, `The shed had its ${t} put in order. ${filler}`);
      await save(a, `Spare ${t}`, `A spare ${t} is in the shed loft. ${filler}`);
    }
    let lit = 0;
    let longest = 0;
    let several = 0;
    for (const q of ["shed", "shed hook wall", "which hook is the anvil on?", "cleaned with soda", "kettle handle", "shed last week", "shed after 2026-10-15", "shed before 2026-10-16", "shed lately", "handle down in the shed", "spare ladder"]) {
      for (const page of [1, 2]) {
        const t = await ask(a, q, { page });
        lit += linesOf(t).length;
        longest = Math.max(longest, without(t).length);
        // Their room, and their share of the page; a first line always has its place.
        const added = t.length - without(t).length;
        expect(added).toBeLessThanOrEqual(FACTS_PARTS_ROOM);
        if (linesOf(t).length > 1) {
          expect(added).toBeLessThanOrEqual(without(t).length * FACTS_PARTS_SHARE);
          several += 1;
        }
      }
    }
    expect(lit).toBeGreaterThan(40);
    expect(several).toBeGreaterThan(5);
    // Some of them stepped their excerpts back for room: the new lines had no say in that.
    expect(longest).toBeGreaterThan(9_000);
  });

  test("the lines stop at their own room", async () => {
    const a = adapter();
    for (const [i, t] of ["anvil", "bucket", "chisel", "dibber", "easel", "funnel"].entries()) {
      const x = await save(a, `Log of the ${t}`, Array.from({ length: 13 }, (_, n) => `By lamplight the ${t} was ${t}${String(n)} marked, ${t}s${String(n)} counted and dialled${String(i * 50 + n)}.`).join(" "));
      await foldAgain(a, [x, await save(a, `Hose for the ${t}`, `The ${t} has a hose coiled by the tap.`)], `Stretch of the ${t}`, `Upkeep went to the ${t}, and the ${t} is fine.`);
    }
    const t = await ask(a, "lamplight");
    expect(t).toStartWith("6 match");
    expect(linesOf(t)).toHaveLength(1);
    expect(t.length - without(t).length).toBeLessThanOrEqual(FACTS_PARTS_ROOM);
  });

  test("a short page: a first line always, and no more than its share after that", async () => {
    const a = adapter();
    for (const t of ["anvil", "bucket", "chisel", "dibber"]) {
      const x = await save(a, `Log of the ${t}`, `By lamplight the ${t} was oiled, its ${t} stand scrubbed, and the ${t} shelf dusted before anybody came in to ask after it that morning.`);
      await foldAgain(a, [x, await save(a, `Hose for the ${t}`, `The ${t} has a hose coiled by the tap.`)], `Stretch of the ${t}`, `Upkeep went to the ${t}, and the ${t} is fine.`);
    }
    const t = await ask(a, "lamplight");
    const added = t.length - without(t).length;
    expect(t).toStartWith("4 match");
    expect(linesOf(t).length).toBeGreaterThan(0);
    expect(linesOf(t).length).toBeLessThan(4);
    if (linesOf(t).length > 1) expect(added).toBeLessThanOrEqual(without(t).length * FACTS_PARTS_SHARE);
  });

  test("a guessed window that filtered nothing: a part from outside it is under its summary too", async () => {
    const a = adapter();
    await save(a, "The greenhouse move", "The whole greenhouse moved across the yard.", { occurredOn: "2026-09-01" });
    for (let i = 0; i < 12; i++) await save(a, `Boiler round ${String(i)}`, `Boiler round${String(i)} by hand${String(i)} at the lamp${String(i)}.`);
    const x = await valve(a);
    const f = await foldAgain(a, [x], "The boiler then", "The boiler was carried over.", { occurredOn: "2026-09-01" });
    const t = await ask(a, "boiler valve around the greenhouse move");
    expect(t).toContain("so nothing was filtered by date");
    expect(t).toContain(`· ${f} ·`);
    expect(shows(t, VALVE)).toBe(true);
  });

  test("the block from before a window: under its summaries, only what is from before it", async () => {
    const a = adapter();
    const early = await save(a, "Boiler pump and its filter", `${PUMP}.`, { occurredOn: "2026-10-20" });
    const late = await save(a, "Boiler valve by the door", `${VALVE}.`, { occurredOn: "2026-10-29" });
    const f = await foldAgain(a, [early, late], "The boiler, that week", "The boiler was looked over.", { occurredOn: "2026-10-20" });
    const t = await ask(a, "boiler valve brass pump on 2026-10-25");
    expect(t).toMatch(new RegExp(`from before it[^]*\\n- [^\\n]*${f}`));
    expect(shows(t, VALVE)).toBe(false);
    expect(shows(t, PUMP)).toBe(true);
  });

  test("a result with no room for them ships the page without them, uncut", async () => {
    const a = adapter();
    await fold(a, [await valve(a), await pump(a)]);
    const lit = await raw(a, "boiler valve");
    const size = JSON.stringify(lit).length;
    const small = await server(a, ASKER, { ceiling: size - 20 }).call("recall", { question: "boiler valve", mode: "facts" });
    expect(small.structuredContent["cut"]).toBeUndefined();
    expect(String(small.structuredContent["answer"])).toBe(without(String(lit["answer"])));
  });
});

describe("never shown: something other than a fold was settled over it", () => {
  for (const how of ["changed", "corrected"] as const) {
    test(`the part, ${how} before the fold`, async () => {
      const a = adapter();
      const x = await valve(a);
      const now = await save(a, "Boiler valve, as it is", "The boiler valve is a steel gate now.", { updates: x, how });
      await fold(a, [now, await pump(a)]);
      const t = await ask(a, "boiler valve brass quarter");
      expect(t).not.toContain("quarter-turn");
      expect(shows(t, "steel gate")).toBe(true);
    });

    test(`a summary up its chain, ${how}`, async () => {
      const a = adapter();
      const f = await fold(a, [await valve(a), await pump(a)]);
      expect(shows(await ask(a, "boiler valve"), VALVE)).toBe(true);
      const n = await save(a, "The boiler is gone", "The boiler was taken out.", { updates: f, how });
      await foldAgain(a, [n]);
      expect(shows(await ask(a, "boiler valve brass"), VALVE)).toBe(false);
    });
  }

  test("settled over the part by hand, beside the fold", async () => {
    const a = adapter();
    const x = await valve(a);
    const f = await fold(a, [x, await pump(a)]);
    const n = await save(a, "Heating", "A heat pump warms the glasshouse.");
    expect(settle(a.counterpart.store, { holds: n, over: x, how: "changed", actor: "owner", why: "moved on" }).ok).toBe(true);
    await foldAgain(a, [n, f]);
    expect(shows(await ask(a, "boiler valve brass"), VALVE)).toBe(false);
  });

  test("the summary on the page was itself changed, by a memory this asker can't see", async () => {
    const a = adapter();
    const f = await fold(a, [await valve(a), await pump(a)]);
    const n = await save(a, "The boiler is gone", "A digger came and it was taken out for good.", { updates: f, how: "changed" });
    await hold(a, n);
    const t = await ask(a, "boiler valve");
    expect(t).toContain(`· ${f} ·`);
    expect(linesOf(t)).toEqual([]);
  });

  test("a second summary it went into was changed", async () => {
    const a = adapter();
    const x = await valve(a);
    const f = await fold(a, [x, await pump(a)]);
    const other = await foldAgain(a, [x], "The other room", "Another account of the boiler.");
    const n = await save(a, "The other room, now", "It is empty and swept, with nothing in it.", { updates: other, how: "changed" });
    await hold(a, n);
    const t = await ask(a, "boiler valve brass");
    expect(t.includes(f) || t.includes(other)).toBe(true);
    expect(shows(t, VALVE)).toBe(false);
  });

  test("in doubt: the older of a pair nobody has settled", async () => {
    const a = adapter();
    const x = await valve(a);
    await fold(a, [x, await pump(a)]);
    const n = await save(a, "Glasshouse fittings", "Fittings were counted.");
    expect(shows(await ask(a, "boiler valve"), VALVE)).toBe(true);
    flag(a.counterpart.store, { x, y: n, source: "test", day: a.counterpart.store.livedDay() });
    expect(a.counterpart.store.contradictionBetween(x, n)?.state).toBe("unsettled");
    expect(shows(await ask(a, "boiler valve"), VALVE)).toBe(false);
  });

  test("in doubt: it disagrees with another", async () => {
    const a = adapter();
    const x = await valve(a);
    await fold(a, [x, await pump(a)]);
    const n = await save(a, "Glasshouse fittings", "The fittings by the door were counted.");
    expect(shows(await ask(a, "boiler valve"), VALVE)).toBe(true);
    expect(settle(a.counterpart.store, { holds: n, over: x, how: "open", actor: "owner", why: "both may be so" }).ok).toBe(true);
    expect(shows(await ask(a, "boiler valve"), VALVE)).toBe(false);
  });

  test("a second summary it went into was replaced, with no pair to say so", async () => {
    const a = adapter();
    const x = await valve(a);
    await fold(a, [x, await pump(a)]);
    const other = await foldAgain(a, [x], "The other room", "Another account of things.");
    expect(shows(await ask(a, "boiler valve"), VALVE)).toBe(true);
    a.counterpart.store.supersede(other, { type: "memory", kind: "fact", body: "The other room was emptied." } as never);
    expect(shows(await ask(a, "boiler valve"), VALVE)).toBe(false);
  });

  test("rewritten in place since: the summary is not the later word", async () => {
    const a = adapter();
    const x = await valve(a);
    await fold(a, [x, await pump(a)]);
    on("2026-11-03");
    a.counterpart.store.revise(x, { body: `${VALVE}, and it was moved in November.`, reason: "test" } as never);
    expect(shows(await ask(a, "boiler valve"), VALVE)).toBe(false);
  });

  test("the summary between them only forgotten: still shown", async () => {
    const a = adapter();
    const x = await valve(a);
    const f = await fold(a, [x, await pump(a)]);
    const other = await foldAgain(a, [f]);
    a.counterpart.store.archive(other, PRUNE_ARCHIVE_REASON);
    expect(shows(await ask(a, "boiler valve"), VALVE)).toBe(true);
  });
});

describe("never shown: gone, closed, or not this asker's", () => {
  /** Nothing of the valve is on the page: not its words, its title or its id. */
  const nothingOf = (t: string, id: string): void => {
    expect(t).not.toContain(id);
    expect(t).not.toContain("quarter-turn");
    expect(t).not.toContain("Boiler valve by the door");
  };

  const erase = (a: Adapter, id: string): void => void ownerRemoval(a.counterpart.store, { targetId: id, actor: "owner", reason: "asked", requestedAt: 0 });

  for (const [how, take] of [["held for deletion", hold], ["erased", erase]] as const) {
    test(`the part ${how}`, async () => {
      const a = adapter();
      const x = await valve(a);
      await fold(a, [x, await pump(a)]);
      expect(shows(await ask(a, "boiler valve"), VALVE)).toBe(true);
      await take(a, x);
      nothingOf(await ask(a, "boiler valve brass"), x);
    });

    test(`in a fold of a fold: the part ${how}, and the summary made from it; its neighbour still shows`, async () => {
      const a = adapter();
      const x = await valve(a);
      const f = await fold(a, [x, await pump(a)], "The boiler, that week", "The boiler valve is brass, and the boiler ran.");
      const g = await foldAgain(a, [f]);
      // The summary in the middle is itself a part, and matches.
      expect(shows(await ask(a, "boiler ran week"), "valve is brass")).toBe(true);
      await take(a, x);
      const t = await ask(a, "boiler ran week");
      expect(t).toContain(g);
      nothingOf(t, x);
      expect(shows(t, "valve is brass")).toBe(false);
      expect(shows(await ask(a, "boiler pump filter hums"), PUMP)).toBe(true);
    });

    test(`the chapter the part was written from ${how}`, async () => {
      const a = adapter();
      const store = findable(a.counterpart.store);
      const chapter = store.put({ type: "episode", kind: "event", title: "A day", body: "A day of small repairs." } as never);
      const x = store.put({ type: "memory", kind: "fact", title: "Boiler valve by the door", body: `${VALVE}.`, origin: { ref: chapter } } as never);
      expect(store.row(x)?.origin_ref).toBe(chapter);
      await fold(a, [x, await pump(a)]);
      expect(shows(await ask(a, "boiler valve"), VALVE)).toBe(true);
      if (how === "erased") erase(a, chapter);
      else store.appendRemovalRecord({ memoryId: chapter, stage: "held", actor: "self", reason: "test" });
      expect(store.deniedIds()).toContain(chapter);
      expect(shows(await ask(a, "boiler valve"), VALVE)).toBe(false);
    });
  }

  const off = (dir: string): void => {
    const file = scopesPath(join(root, "config.json"));
    writeScopes(file, setScope(readScopes(file).registry, dir, "off", { at: new Date().toISOString() }));
  };

  test("closed by its folder's setting", async () => {
    const a = adapter();
    const shut = folder("office");
    const x = await save(a, "Boiler valve by the door", `${VALVE}.`, { about: "owner" }, shut);
    await fold(a, [x, await pump(a)]);
    expect(shows(await ask(a, "boiler valve"), VALVE)).toBe(true);
    off(shut);
    const t = await ask(a, "boiler valve brass");
    expect(t).not.toContain("quarter-turn");
    // To a night's own question it is as removed, id and title too.
    nothingOf(await ask(a, "boiler valve brass", { night: true }), x);
  });

  test("one fold of parts from two folders, one off: only the open folder's, from either folder, and through a fold of the fold", async () => {
    const a = adapter();
    const shut = folder("office");
    const x = await save(a, "Boiler valve by the door", `${VALVE}.`, { about: "owner" }, shut);
    const f = await fold(a, [x, await pump(a)], "The boiler, that week", "The boiler valve is brass, and the boiler ran.");
    off(shut);
    for (const again of [false, true]) {
      if (again) await foldAgain(a, [f]);
      const t = await ask(a, "boiler valve brass pump");
      expect(t).not.toContain("quarter-turn");
      expect(shows(t, PUMP)).toBe(true);
    }
    // The summary itself rests on the closed one, so under the next it isn't shown either.
    expect(shows(await ask(a, "boiler ran week"), "valve is brass")).toBe(false);
  });

  test("another project's work: only from its own folder", async () => {
    const a = adapter();
    const there = folder("elsewhere");
    await fold(a, [await save(a, "Boiler valve by the door", `${VALVE}.`, { about: "work" }, there), await save(a, "Hoses", "The hoses are coiled.", { about: "work" }, there)]);
    expect(shows(await ask(a, "boiler valve", { scope: there }), VALVE)).toBe(true);
    expect(shows(await ask(a, "boiler valve"), VALVE)).toBe(false);
  });

  for (const cue of ["as of 2026-10-28", "before 2026-10-28", "until 2026-10-28"]) {
    test(`after the day asked: ${cue}`, async () => {
      const a = adapter();
      on("2026-10-26");
      const y = await pump(a);
      on("2026-10-30");
      const x = await valve(a);
      // The summary's own event date is inside the window; one of its parts isn't.
      const f = await fold(a, [y, x]);
      a.counterpart.store.revise(f, { occurredOn: "2026-10-26" } as never);
      expect(a.counterpart.store.row(f)?.occurred_on).toBe("2026-10-26");
      const t = await ask(a, `boiler valve brass pump ${cue}`);
      expect(t).toContain(`· ${f} ·`);
      expect(shows(t, VALVE)).toBe(false);
      expect(shows(t, PUMP)).toBe(true);
    });
  }
});
