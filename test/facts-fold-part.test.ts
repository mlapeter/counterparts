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
import { FACTS_PARTS_SHARE } from "../src/adapters/mcp/facts.js";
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
    test(`two that match alike: the newer is the line (gathered ${newerFirst ? "first" : "last"})`, async () => {
      const a = adapter();
      on("2026-10-26");
      const broken = await save(a, "Boiler is broken", "The boiler is broken now, says the whole of the glasshouse crew.");
      on("2026-10-29");
      const mended = await save(a, "Boiler is mended", "The boiler is mended now, says the whole of the glasshouse crew.");
      await foldAgain(a, newerFirst ? [mended, broken] : [broken, mended], "The boiler, end of October", "The crew has seen to it, and that was that.");
      const line = linesOf(await ask(a, "how do things stand with the boiler?"))[0] as string;
      expect(line).toContain('the memory above is later: "The boiler is mended now');
      expect(line).not.toContain("; later:");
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
    expect(cut.length).toBeLessThan(1_650);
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
    const x = await valve(a);
    const f = await fold(a, [x, await pump(a)]);
    on("2026-11-05");
    const g = await foldAgain(a, [f]);
    const t = await ask(a, "boiler valve brass");
    expect(t).toContain(`· ${g} ·`);
    expect(linesOf(t)).toEqual([`earlier (learned 10-30), folded into the memory above on 11-05; the memory above is later: Boiler valve by the door: "${VALVE}." · ${x}`]);
  });
});

describe("the newer one beside it", () => {
  /** An old and a new state under a summary that says nothing of the change. */
  async function silent(a: Adapter, newer: readonly [string, string, Record<string, unknown>?], newerScope = HERE): Promise<{ old: string; now: string }> {
    on("2026-10-26");
    const old = await save(a, "Robin's job", "Robin works at the harbour bakery on the early shift.");
    on("2026-10-29");
    const now = await save(a, newer[0], newer[1], newer[2] ?? {}, newerScope);
    on("2026-10-31");
    await fold(a, [old, now], "That stretch", "Robin was busy, and slept well.");
    return { old, now };
  }
  const LIBRARY = "Robin began at the town library this week.";
  const CLOSED = "The town library is shut for good, and its staff let go.";
  const ASK = "where does Robin work?";
  const OLD = "harbour bakery on the early shift";

  test("the summary is silent on a change: the newer state is in the same line, by its opening when the title says little", async () => {
    const a = adapter();
    await silent(a, ["Robin's new job", LIBRARY]);
    const [line, ...more] = linesOf(await ask(a, ASK));
    expect(more).toEqual([]);
    expect(line).toContain(OLD);
    expect(line).toEndWith(`; later: "${LIBRARY}" (learned 10-29)`);
  });

  test("by its title, when that says it", async () => {
    const a = adapter();
    on("2026-10-25");
    const first = await save(a, "Robin's mill job", "Robin swept floors at the paper mill for a while.");
    on("2026-10-26");
    const old = await save(a, "Robin's job", "Robin works at the harbour bakery on the early shift.");
    on("2026-10-29");
    const now = await save(a, "Robin began at the town library", `${LIBRARY} It was raining.`);
    on("2026-10-31");
    await fold(a, [first, old, now], "That stretch", "Robin was busy, and slept well.");
    const line = linesOf(await ask(a, ASK))[0] as string;
    expect(line).toContain(OLD);
    expect(line).toMatch(/; later: "Robin began at the town library"(?: · mem_[a-f0-9]+)? \(learned/);
    expect(line).not.toContain("mill");
    // The newest matches best: nothing is later than it.
    expect(linesOf(await ask(a, "is Robin at the town library in the raining week?"))[0]).not.toContain("; later:");
  });

  test("a newer one the question doesn't reach is not added", async () => {
    const a = adapter();
    await silent(a, ["Hoses", "The hoses are coiled by the tap, all of them."]);
    const line = linesOf(await ask(a, ASK))[0] as string;
    expect(line).toContain(OLD);
    expect(line).not.toContain("; later:");
  });

  test("held for deletion, or closed by its folder: not named as the later one, and no hint of it; corrected: what holds now", async () => {
    for (const how of ["held", "corrected", "closed"] as const) {
      const a = adapter();
      const shut = folder("office");
      const { now } = await silent(a, ["Robin's new job", LIBRARY, { about: "owner" }], how === "closed" ? shut : HERE);
      expect(linesOf(await ask(a, ASK))[0]).toContain("town library");
      if (how === "held") await hold(a, now);
      else if (how === "corrected") await save(a, "Robin's new job, put right", "Robin never went to any library; it was a visit.", { updates: now, how: "corrected" });
      else {
        const file = scopesPath(join(root, "config.json"));
        writeScopes(file, setScope(readScopes(file).registry, shut, "off", { at: new Date().toISOString() }));
      }
      const t = await ask(a, ASK);
      expect(shows(t, OLD)).toBe(true);
      expect(shows(t, "new job, put right")).toBe(how === "corrected");
      expect(shows(t, "town library")).toBe(false);
      expect(shows(t, "matched")).toBe(false);
      a.counterpart.close();
      rmSync(join(root, "store"), { recursive: true, force: true });
      writeFileSync(join(root, "config.json"), "{}\n");
    }
  });

  for (const silently of [false, true]) {
    test(`no room for both: ${silently ? "with nothing newer, the line fits" : "the whole line is left out, never the older one alone"}`, async () => {
      const a = adapter();
      for (const [i, t] of ["anvil", "bucket", "chisel", "dibber", "easel", "funnel", "gimlet"].entries())
        await save(a, `The lantern and the ${t}`, Array.from({ length: 7 }, (_, n) => `Lantern oil and boiler ${t}${String(n)} was hung ${t}s${String(i * 9 + n)} high over the ${t} rack.`).join(" "));
      const x = await valve(a);
      await foldAgain(a, [x], "The lantern lantern boiler", "Lantern boiler valve brass: all in hand, says the crew.");
      on("2026-10-26");
      const old = await save(a, "Lantern oil", `The lantern oil quarter is kept in the ${Array.from({ length: 85 }, (_, n) => `crate${String(n)}`).join(" ")} corner.`);
      on("2026-10-29");
      const now = await save(a, "Later on", silently ? "The hoses are coiled by the tap, all of them, and dry." : `The lantern oil went to the ${Array.from({ length: 7 }, (_, n) => `attic${String(n)}`).join(" ")} instead.`);
      on("2026-10-31");
      await foldAgain(a, [old, now], "That stretch", "The lantern was in use.");
      const t = await ask(a, "lantern oil boiler valve brass quarter");
      expect(shows(t, VALVE)).toBe(true);
      expect(shows(t, "crate84")).toBe(silently);
      expect(shows(t, "attic6")).toBe(false);
    });
  }

  test("of several newer ones, the best match is named, and the rest counted: only those this asker may see", async () => {
    const a = adapter();
    const shut = folder("office");
    on("2026-10-26");
    const old = await save(a, "Robin's job", "Robin works at the harbour bakery on the early shift.");
    on("2026-10-27");
    const now = await save(a, "Robin's new job", "Robin has work at the town library these days, over by the tram stop.");
    on("2026-10-28");
    const parcel = await save(a, "Robin's parcel", "Robin got a parcel of seeds in the post, from a cousin over the hills, with a long letter.");
    on("2026-10-29");
    const third = await save(a, "Robin's hat", "Robin lost a hat on the ferry, the grey one with a ribbon, and was sorry for a week.", { about: "owner" }, shut);
    on("2026-10-31");
    await fold(a, [old, now, parcel, third], "That stretch", "Robin was busy, and slept well.");
    const question = ASK;
    const line = linesOf(await ask(a, question))[0] as string;
    expect(line).toContain(OLD);
    expect(line).toEndWith('; later: "Robin has work at the town library these days, over by the tram stop." (learned 10-27); 2 more newer ones in it matched');
    const file = scopesPath(join(root, "config.json"));
    writeScopes(file, setScope(readScopes(file).registry, shut, "off", { at: new Date().toISOString() }));
    expect(linesOf(await ask(a, question))[0]).toEndWith("; 1 more newer one in it matched");
  });

  for (const [when, extra, named] of [
    ["an event years before the first one was learned", { occurredOn: "2019" }, false],
    ["an event in the first one's own month", { occurredOn: "2026-10" }, true],
  ] as const) {
    test(`saved later, about ${when}: ${named ? "named" : "not later, not counted"}`, async () => {
      const a = adapter();
      await silent(a, ["Robin's other job", LIBRARY, extra]);
      const line = linesOf(await ask(a, ASK))[0] as string;
      expect(line).toContain(OLD);
      expect(line.includes("; later:")).toBe(named);
      expect(line).not.toContain("matched");
    });
  }

  for (const [what, first, then, question] of [
    ["a trip to come, cancelled", ["Robin's trip", "Robin sails to the islands on the early ferry.", "2027-03-10"], ["Robin's plans", "Robin called the trip off.", "2026-10-29"], "when is Robin on the ferry to the islands?"],
    ["an appointment, moved earlier", ["Robin's dentist", "Robin sees the dentist by the mill at noon.", "2026-12-15"], ["Robin's plans", "Robin goes to them sooner, at nine.", "2026-12-01"], "when does Robin see the dentist?"],
    ["a move told late, from before the first was learned", ["Robin's home", "Robin lives in the flat over the mill.", undefined], ["Robin's things", "Robin moved to a house by the quay.", "2026-10-24"], "is Robin in the flat over the mill?"],
  ] as const) {
    test(`${what}: named as later`, async () => {
      const a = adapter();
      on("2026-10-26");
      const old = await save(a, first[0], first[1], first[2] === undefined ? {} : { occurredOn: first[2] });
      on("2026-10-29");
      const now = await save(a, then[0], then[1], { occurredOn: then[2] });
      on("2026-10-31");
      await fold(a, [old, now], "That stretch", "Robin was busy, and slept well.");
      const line = linesOf(await ask(a, question))[0] as string;
      expect(line).toContain(`the memory above is later: "${first[1]}"`);
      expect(line).toContain(`; later: "${then[1]}"`);
    });
  }

  for (const how of ["what holds now is held", "what holds now is another project's", "what holds now is of a time long before", "unsettled, the older side", "unsettled, the newer side", "open"]) {
    test(`the newer one is itself in doubt, or changed since to what may not be named (${how}): no line`, async () => {
      const a = adapter();
      on("2026-10-25");
      const before = await save(a, "Glasshouse fittings", "Fittings were counted.");
      const { now } = await silent(a, ["Robin's new job", LIBRARY]);
      expect(linesOf(await ask(a, ASK))[0]).toContain("town library");
      on("2026-11-02");
      const store = a.counterpart.store;
      if (how.startsWith("what holds now")) {
        const project = how.endsWith("project's");
        const n = await save(a, "The library closed", CLOSED, { updates: now, how: "changed", ...(project ? { about: "work" } : {}), ...(how.endsWith("before") ? { occurredOn: "2019" } : {}) }, project ? folder("elsewhere") : HERE);
        if (how.endsWith("held")) await hold(a, n);
      }
      else {
        const other = how.endsWith("newer side") ? before : await save(a, "Glasshouse shelves", "Shelves were painted.");
        if (how === "open") expect(settle(store, { holds: other, over: now, how: "open", actor: "owner", why: "both may be so" }).ok).toBe(true);
        else flag(store, { x: now, y: other, source: "test", day: store.livedDay() });
      }
      const t = await ask(a, ASK);
      expect(t).toContain("slept well");
      expect(shows(t, OLD)).toBe(false);
      expect(shows(t, "let go")).toBe(false);
      if (how.endsWith("held")) expect(t).not.toContain("let go");
    });
  }

  for (const how of ["changed", "changed twice", "corrected", "rewritten in place"]) {
    test(`the newer one was ${how} since: what holds now is named instead`, async () => {
      const a = adapter();
      const { now } = await silent(a, ["Robin's new job", LIBRARY, { about: "owner" }]);
      on("2026-11-02");
      if (how === "rewritten in place") a.counterpart.store.revise(now, { body: CLOSED, reason: "test" } as never);
      else {
        const first = how === "changed twice" ? "They moved Robin to the archive, down the hall." : CLOSED;
        const n = await save(a, "The library closed", first, { updates: now, how: how === "corrected" ? "corrected" : "changed", about: "owner" });
        if (how === "changed twice") await save(a, "The library closed after all", CLOSED, { updates: n, how: "changed", about: "owner" });
      }
      const line = linesOf(await ask(a, ASK))[0] as string;
      expect(line).toContain(OLD);
      expect(line).toContain("; later: ");
      expect(line).toContain("shut for good");
      expect(line).not.toContain("began at");
      expect(line).not.toContain("down the hall");
    });
  }

  test("what holds now takes the score of the match it replaced, and is named once", async () => {
    const a = adapter();
    on("2026-10-26");
    const old = await save(a, "Robin's job", "Robin works at the harbour bakery on the early shift.");
    on("2026-10-27");
    const near = await save(a, "Robin's new job", "Robin has work at the town library.");
    on("2026-10-28");
    const parcel = await save(a, "Robin's parcel", "Robin got a parcel of seeds in the post, from a cousin over the hills, with a long letter.");
    on("2026-10-31");
    await fold(a, [old, near, parcel], "That stretch", "Robin was busy, and slept well.");
    on("2026-11-02");
    await save(a, "The library closed", CLOSED, { updates: near, how: "changed" });
    const line = linesOf(await ask(a, ASK))[0] as string;
    expect(line).toContain('; later: "The town library is shut');
    expect(line).toEndWith("; 1 more newer one in it matched");
  });

  for (const oldestFirst of [false, true]) {
    test(`updated twice: the one settled last is named (pairs read ${oldestFirst ? "oldest" : "newest"} first)`, async () => {
      const a = adapter();
      const { now } = await silent(a, ["Robin's new job", LIBRARY]);
      const store = a.counterpart.store;
      on("2026-11-01");
      const clerk = await save(a, "Robin the clerk", "Robin is a clerk at the town hall.");
      const school = await save(a, "Robin at school", "Robin teaches at the village school.");
      const settled = (holds: string): void => expect(settle(store, { holds, over: now, how: "changed", actor: "owner", why: "it moved" }).ok).toBe(true);
      on("2026-11-02");
      settled(clerk);
      on("2026-11-05");
      settled(school);
      const read = store.contradictions.bind(store);
      if (oldestFirst) store.contradictions = (filter) => read(filter).reverse();
      const order = store.contradictions({}).map((p) => p.holds);
      expect(order.indexOf(school) > order.indexOf(clerk)).toBe(oldestFirst);
      const line = linesOf(await ask(a, ASK))[0] as string;
      expect(line).toContain(OLD);
      expect(line).toContain('; later: "Robin teaches at the village school."');
      expect(line).not.toContain("clerk");
    });
  }

  test("the replacement was folded afterwards, with other things: it is named itself, not its summary", async () => {
    const a = adapter();
    const { now } = await silent(a, ["Robin's new job", LIBRARY]);
    on("2026-11-02");
    const n = await save(a, "The library closed", CLOSED, { updates: now, how: "changed" });
    const rain = await save(a, "Rain", "It rained on the glasshouse for most of the week.");
    on("2026-11-04");
    await fold(a, [n, rain], "Early November", "Rain most days, and the gutters held.");
    const line = linesOf(await ask(a, ASK)).find((l) => l.includes(OLD)) as string;
    expect(line).toContain("shut for good");
    expect(line).not.toContain("Rain most days");
  });

  for (const [what, entry] of [
    ["a chapter's memory", { type: "memory", kind: "self", source: "episode" }],
    ["a dream's entry", { type: "memory", kind: "fact", source: "dreamed" }],
    ["a reflection's entry", { type: "memory", kind: "self", source: "reflection" }],
    ["a chapter's memory, by its mark", { type: "memory", kind: "self", meta: { episodeId: "epi_000000000000" } }],
  ] as const) {
    test(`what holds now is ${what}: no line`, async () => {
      const a = adapter();
      const { now } = await silent(a, ["Robin's new job", LIBRARY]);
      on("2026-11-02");
      const store = findable(a.counterpart.store);
      const n = store.put({ title: "The library closed", body: CLOSED, ...entry } as never);
      expect(supersede(a.counterpart.store, { holds: n, over: now, how: "changed", source: "settle", actor: "owner", actorId: null, why: "it moved", day: a.counterpart.store.livedDay(), closeFlags: false }).ok).toBe(true);
      const t = await ask(a, ASK);
      expect(t).toContain("slept well");
      expect(shows(t, OLD)).toBe(false);
    });
  }

  test("the replacement went into the same summary: it is named itself", async () => {
    const a = adapter();
    const { old, now } = await silent(a, ["Robin's new job", LIBRARY]);
    expect(old).not.toBe(now);
    on("2026-11-01");
    const n = await save(a, "The library closed", CLOSED, { updates: now, how: "changed" });
    const t = await ask(a, ASK);
    const f = /1\. That stretch · (mem_[a-f0-9]+)/.exec(t)?.[1] as string;
    expect(supersede(a.counterpart.store, { holds: f, over: n, how: "changed", source: FOLD_SOURCE, actor: "dream", actorId: lastDream, why: "folded", day: a.counterpart.store.livedDay(), closeFlags: false }).ok).toBe(true);
    const line = linesOf(await ask(a, ASK))[0] as string;
    expect(line).toContain(OLD);
    expect(line).toContain("shut for good");
    expect(line).not.toContain("began at");
  });

  test("one the question doesn't reach was changed since: the line stays", async () => {
    const a = adapter();
    const { now } = await silent(a, ["Hoses", "The hoses are coiled by the tap, all of them."]);
    await save(a, "Hoses, moved", "They hang on the wall instead, in two loops.", { updates: now, how: "changed" });
    expect(shows(await ask(a, ASK), OLD)).toBe(true);
  });

  test("a closed folder's one was changed since: no hint, the line stays", async () => {
    const a = adapter();
    const shut = folder("office");
    const { now } = await silent(a, ["Robin's new job", LIBRARY, { about: "owner" }], shut);
    await save(a, "The library closed", "The town library is shut for good, and its staff let go.", { updates: now, how: "changed", about: "owner" }, shut);
    expect(shows(await ask(a, ASK), "shut for good")).toBe(true);
    const file = scopesPath(join(root, "config.json"));
    writeScopes(file, setScope(readScopes(file).registry, shut, "off", { at: new Date().toISOString() }));
    const t = await ask(a, ASK);
    expect(shows(t, OLD)).toBe(true);
    expect(shows(t, "library")).toBe(false);
  });

  test("only one of the two known: the other isn't mentioned", async () => {
    const a = adapter();
    await silent(a, ["Robin's new job", LIBRARY, { saidBy: "inferred" }]);
    expect(linesOf(await ask(a, ASK))[0]).toEndWith("(inferred · learned 10-29)");
  });

  test("who said it, and that it was only proposed, as a result says it", async () => {
    const a = adapter();
    on("2026-10-26");
    const old = await save(a, "Robin's plan", "Robin moves to the harbour bakery on the early shift.", { saidBy: "inferred", status: "proposed" });
    on("2026-10-29");
    const now = await save(a, "Robin's new job", LIBRARY, { saidBy: "owner", status: "done" });
    on("2026-10-31");
    await fold(a, [old, now], "That stretch", "Robin was busy, and slept well.");
    const line = linesOf(await ask(a, "where does Robin move?"))[0] as string;
    expect(line).toStartWith("earlier (inferred · proposed · learned 10-26), folded into");
    expect(line).toEndWith("(you said · done · learned 10-29)");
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
        // Their share of the page; a first line always has its place.
        const added = t.length - without(t).length;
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

  test("long lines stop at their own room", async () => {
    const a = adapter();
    for (const [i, t] of ["anvil", "bucket", "chisel", "dibber", "easel", "funnel"].entries()) {
      const x = await save(a, `Log of the ${t}`, Array.from({ length: 13 }, (_, n) => `By lamplight the ${t} was ${t}${String(n)} marked, ${t}s${String(n)} counted and dialled${String(i * 50 + n)}.`).join(" "));
      await foldAgain(a, [x, await save(a, `Hose for the ${t}`, `The ${t} has a hose coiled by the tap.`)], `Stretch of the ${t}`, `Upkeep went to the ${t}, and the ${t} is fine.`);
    }
    const t = await ask(a, "lamplight");
    expect(t).toStartWith("6 match");
    expect(linesOf(t)).toHaveLength(1);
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

  test("the block from after a window: under its summaries, nothing from before the day asked", async () => {
    const a = adapter();
    const early = await save(a, "Boiler pump and its filter", `${PUMP}.`, { occurredOn: "2026-10-20" });
    const late = await save(a, "Boiler valve by the door", `${VALVE}.`, { occurredOn: "2026-10-28" });
    await foldAgain(a, [early, late], "The boiler, that week", "The boiler was looked over.", { occurredOn: "2026-10-29" });
    // The pump matches better.
    const t = await ask(a, "boiler pump filter hums clogs valve on 2026-10-25");
    expect(t).toContain("from after it instead");
    expect(shows(t, PUMP)).toBe(false);
    expect(shows(t, VALVE)).toBe(true);
  });

  describe("weak or not, by the bar its summary met", () => {
    const CHIMNEY = "Chimney flue swept with the long brush, ladder and lantern.";
    const ASKED = "chimney flue brush ladder lantern swept door";
    /** "door" is in many memories, so it weighs little beside the rest of the question. */
    const painted = async (a: Adapter, day: string): Promise<string> => {
      for (let i = 0; i < 45; i++) a.counterpart.store.put({ type: "memory", kind: "fact", body: `Note ${String(i)} about a door numbered ${String(i)}.` });
      return save(a, "Painted", "The door was painted green in spring.", { occurredOn: day });
    };

    test("inside a window: a stronger match outside it doesn't count", async () => {
      const a = adapter();
      await foldAgain(a, [await painted(a, "2026-10-28")], "The door", "The door was seen to.", { occurredOn: "2026-10-28" });
      await save(a, "Chimney flue and brush", CHIMNEY, { occurredOn: "2026-09-01" });
      expect(shows(await ask(a, `${ASKED} on 2026-10-28`), "painted green")).toBe(true);
    });

    test("in the block from before a window: by the best of all", async () => {
      const a = adapter();
      const f = await foldAgain(a, [await painted(a, "2026-10-20")], "Chimney flue and brush", CHIMNEY, { occurredOn: "2026-10-20" });
      const t = await ask(a, `${ASKED} on 2026-10-25`);
      expect(t).toMatch(new RegExp(`from before it[^]*\\n- [^\\n]*${f}`));
      expect(shows(t, "painted green")).toBe(false);
    });

    test("a guessed window that filtered nothing: by the best of all", async () => {
      const a = adapter();
      await save(a, "The greenhouse move", "The whole greenhouse moved across the yard.", { occurredOn: "2026-09-01" });
      const f = await foldAgain(a, [await painted(a, "2026-09-01")], "The door", "The door was seen to.", { occurredOn: "2026-09-01" });
      for (let i = 0; i < 12; i++) await save(a, `Chimney flue and brush ${String(i)}`, `${CHIMNEY} Round${String(i)} by hand${String(i)}, at bay${String(i)}.`);
      const t = await ask(a, `${ASKED} around the greenhouse move`);
      expect(t).toContain("so nothing was filtered by date");
      expect(t).toContain(f);
      expect(shows(t, "painted green")).toBe(false);
    });
  });

  test("a window still to come: nothing due after it under what was told before it", async () => {
    const a = adapter();
    const due = await save(a, "Boiler valve by the door", `${VALVE}.`, { eventDate: "2026-12-05" });
    const told = await save(a, "Boiler pump and its filter", `${PUMP}.`, { occurredOn: "2026-10-28" });
    const f = await foldAgain(a, [due, told], "The boiler, that week", "The boiler was looked over.", { occurredOn: "2026-10-29" });
    const t = await ask(a, "boiler valve brass pump on 2026-11-20");
    expect(t).toContain("told before it");
    expect(t).toContain(f);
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

  for (const how of ["changed", "corrected"]) {
    test(`a second summary it went into was ${how}`, async () => {
      const a = adapter();
      const x = await valve(a);
      const f = await fold(a, [x, await pump(a)]);
      const other = await foldAgain(a, [x], "The other room", "Another account of the boiler.");
      const n = await save(a, "The other room, now", "It is empty and swept, with nothing in it.", { updates: other, how });
      await hold(a, n);
      const t = await ask(a, "boiler valve brass");
      expect(t.includes(f) || t.includes(other)).toBe(true);
      expect(shows(t, VALVE)).toBe(false);
    });
  }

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

  for (const key of ["mergedFrom", "sources", "cites"]) {
    test(`made by a night (${key}) from one held for deletion, two steps back; or from one no longer there`, async () => {
      const a = adapter();
      const store = findable(a.counterpart.store);
      const gone = await save(a, "A private thing", "Something told in the yard, and nowhere else.");
      const made = (from: string, title: string, body: string): string =>
        store.put({ type: "memory", kind: "fact", title, body, source: "dreamed", meta: { [key]: [from] } } as never);
      const x = made(made(gone, "The yard, retold", "What was told in the yard."), "Boiler valve by the door", `${VALVE}.`);
      const y = made("mem_000000000000", "Kiln shelf", "The kiln shelf has a hairline crack along the back.");
      await foldAgain(a, [x, await pump(a)]);
      await foldAgain(a, [y], "The kiln", "The kiln was looked at, and that was that.");
      expect(shows(await ask(a, "boiler valve"), VALVE)).toBe(true);
      expect(shows(await ask(a, "kiln shelf"), "hairline crack")).toBe(false);
      await hold(a, gone);
      expect(shows(await ask(a, "boiler valve"), VALVE)).toBe(false);
    });
  }

  test("what it was made from, cited as a chapter's part (id#2): shown, until that is held", async () => {
    const a = adapter();
    const gone = await save(a, "A private thing", "Something told in the yard, and nowhere else.");
    const x = findable(a.counterpart.store).put({ type: "memory", kind: "fact", title: "Boiler valve by the door", body: `${VALVE}.`, source: "dreamed", meta: { cites: [`${gone}#2`] } } as never);
    await foldAgain(a, [x, await pump(a)]);
    expect(shows(await ask(a, "boiler valve"), VALVE)).toBe(true);
    await hold(a, gone);
    expect(shows(await ask(a, "boiler valve"), VALVE)).toBe(false);
  });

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
