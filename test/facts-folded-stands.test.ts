/**
 * A FOLDED MEMORY ANSWERS FOR ITSELF IN FACTS MODE (2026-12-22,
 * `adapters/mcp/facts.ts#standsIn`). A night's fold used to take the place of
 * the memory that matched, and show the summary's opening words instead.
 *
 * Through the doors: saves, changes and deletes by `remember`, folds by the
 * dream tool, questions by the recall tool. EVERY TEST HOLDS A MEMORY THAT
 * STANDS, so every one fails without the change, those about what must not
 * stand included. No model is called. Hermetic: a temp dir made and removed
 * here; everything in it invented.
 */
import { afterEach, beforeEach, describe, expect, setSystemTime, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { openAdapter } from "../src/adapters/claude-code/index.js";
import { ownerRemoval } from "../src/adapters/cli/removal.js";
import { FACTS_SAME_SUMMARY } from "../src/adapters/mcp/facts.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import { readScopes, scopesPath, setScope, writeScopes } from "../src/adapters/scopes.js";
import { settle, supersede, undo } from "../src/core/reconsolidation.js";
import { PRUNE_ARCHIVE_REASON } from "../src/core/sleep/index.js";
import { FOLD_SOURCE } from "../src/core/types.js";
import { findable } from "./store-fixture.js";

const ZONE = "UTC";
const WRITER = "a7a7a7a7-0000-4000-8000-000000000003";
const ASKER = "c9c9c9c9-0000-4000-8000-000000000001";
const NIGHT = "b8b8b8b8-0000-4000-8000-0000000000ab";

let root: string;
let HERE: string;
const closers: { close(): void }[] = [];

/** Noon on a day; 2026-10-30 is a Friday. */
const on = (day: string): void => {
  setSystemTime(new Date(`${day}T12:00:00.000Z`));
};

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(existsSync("/tmp") ? "/tmp" : tmpdir(), "cp-fold-stands-")));
  writeFileSync(join(root, "config.json"), "{}\n");
  HERE = join(root, "greenhouse");
  mkdirSync(HERE, { recursive: true });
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

function adapter(): Adapter {
  const a = openAdapter(
    { dataDir: join(root, "store"), injectionBudgetBytes: 9_000, timeZone: ZONE },
    { command: "/bin/true", args: ["runner"], spawner: () => ({ pid: 1 }), embedder: null, configPath: join(root, "config.json") },
  );
  closers.push(a.counterpart);
  const store = findable(a.counterpart.store);
  for (let i = 0; i < 60; i++) store.put({ type: "memory", kind: "fact", body: `Unrelated record ${String(i)} about item${String(i)} and widget${String(i)}.` });
  return a;
}

function server(a: Adapter, session = WRITER, opts: { env?: Record<string, string>; scope?: string } = {}): McpServer {
  const night = opts.env === undefined ? {} : { env: opts.env, scopesFile: scopesPath(join(root, "config.json")) };
  return new McpServer({ counterpart: a.counterpart, session, scope: opts.scope ?? HERE, registryDir: root, ...night });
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

const NIGHT_ENV = { COUNTERPARTS_NIGHT_CHILD: "dream", COUNTERPARTS_NIGHT_RUN: "1" };

/** One night's fold of `sources`; the summary's id. Its words share nothing with the questions here. */
async function fold(a: Adapter, sources: readonly string[], title = "What that stretch came to", text = "Everything ran as it should."): Promise<string> {
  const s = server(a, NIGHT, { env: NIGHT_ENV });
  const dream = String((await s.call("dream", { phase: "begin", session: NIGHT })).structuredContent["dream"]);
  const change = { action: "gist", fold: true, sources, title, text };
  const out = (await s.call("dream", { phase: "propose", session: NIGHT, dream, changes: [change] })).structuredContent;
  expect(out["refused"] ?? []).toEqual([]);
  await s.call("dream", { phase: "close", session: NIGHT, dream, title: "A quiet night", journal: "Folded a few things." });
  const ref = String(a.counterpart.store.dreamChanges(dream).at(-1)?.ref);
  for (const id of sources) expect(a.counterpart.store.contradictionBetween(ref, id)?.source).toBe("fold");
  lastDream = dream;
  return ref;
}
let lastDream = "";

interface Answer {
  readonly text: string;
  /** The ids shown as results, in order. */
  readonly ids: string[];
  /** A result's own lines, or "" when it is not one. */
  of(id: string): string;
}

async function ask(a: Adapter, question: string, night = false): Promise<Answer> {
  const s = night ? server(a, NIGHT, { env: NIGHT_ENV }) : server(a, ASKER);
  const r = await s.call("recall", { question, mode: "facts" });
  expect(r.isError).not.toBe(true);
  const text = String(r.structuredContent["answer"]);
  const blocks = text.split(/\n(?=\d+\. |- |\n)/).map((b) => b.replace(/^\n+/, ""));
  const headed = blocks.filter((b) => /^(\d+\.|-) /.test(b) && b.includes("\n   "));
  const idOf = (b: string): string => /· (mem_[a-f0-9]+)/.exec(b.split("\n")[0] ?? "")?.[1] ?? "";
  return { text, ids: headed.map(idOf), of: (id) => headed.find((b) => idOf(b) === id) ?? "" };
}

const said = (into: string): string => `folded into ${into} (a later summary; newer where they differ)`;

/** `id` is a result of its own under `into`: its words shown, and never as current. */
function stands(r: Answer, id: string, into: string, words: string): void {
  const own = r.of(id);
  if (r.ids.includes(into)) expect(own).toContain(said(into));
  else {
    // Its summary is not on this page: the line says so, and its opening was given once.
    expect(own.split("\n")[2]).toMatch(new RegExp(`folded into ${into}( ".*")? \\(a later summary, not shown here; (open it before relying on this|its opening is above)\\)`));
  }
  expect(own).toContain(words);
  expect(own).not.toContain("CURRENT");
  expect(own).not.toContain("earlier — ");
}

const VALVE = "The boiler valve is a brass quarter-turn, left of the door";
const PUMP = "The boiler pump hums when its filter clogs";
const ASK = "boiler valve and boiler pump";
const valve = (a: Adapter): Promise<string> => save(a, "Boiler valve by the door", `${VALVE}.`);
const pump = (a: Adapter): Promise<string> => save(a, "Boiler pump and its filter", `${PUMP}.`);

describe("folded, and nothing else since", () => {
  test("the memory that matched shows its own words, and says which summary it went into", async () => {
    const a = adapter();
    const [x, y] = [await valve(a), await pump(a)];
    const f = await fold(a, [x, y]);
    const r = await ask(a, ASK);
    stands(r, x, f, VALVE);
    stands(r, y, f, PUMP);
    // It took no one's place: the summary shares no word with the question, so it is not a result.
    expect(r.ids.sort()).toEqual([x, y].sort());
  });

  test("a summary that matched too is a result beside its part, current, the matched part named first", async () => {
    const a = adapter();
    const [x, y] = [await valve(a), await pump(a)];
    const f = await fold(a, [y, x], "The boiler, that week", "The boiler was looked over and left running.");
    const r = await ask(a, "boiler valve");
    stands(r, x, f, VALVE);
    expect(r.of(f)).toContain("CURRENT");
    expect(r.of(f).split("\n").find((l) => l.trimStart().startsWith("part:"))).toContain(x);
  });

  test("a fold of a fold: each part names the summary that gathered it, not the one on top", async () => {
    const a = adapter();
    const [x, y] = [await valve(a), await pump(a)];
    const f = await fold(a, [x, y], "The boiler, that week", "The boiler was looked over.");
    const z = await save(a, "Benches scrubbed", "The potting benches were scrubbed with soda.");
    on("2026-10-31");
    // A night keeps a dream's own words out of its folds, so this one is made at the door it would use.
    const g = await save(a, "The month so far", "A month of upkeep, with nothing left undone at the end.");
    const store = a.counterpart.store;
    for (const over of [f, z]) {
      expect(supersede(store, { holds: g, over, how: "changed", source: FOLD_SOURCE, actor: "dream", actorId: lastDream, why: "folded", day: store.livedDay(), closeFlags: false }).ok).toBe(true);
    }
    const r = await ask(a, ASK);
    stands(r, x, f, VALVE);
    stands(r, f, g, "looked over");
    // The top one changed: it may be about any of them, so none stands, and what holds now leads.
    const n = await save(a, "The boiler was taken out", "The boiler is gone; a heat pump does its work.", { updates: g, how: "changed" });
    const after = await ask(a, ASK);
    expect(after.of(n)).toContain("CURRENT");
    for (const id of [x, y, f]) expect(after.of(id)).toBe("");
  });

  test("three or more of a page's results out of one summary: said once, at the top", async () => {
    const a = adapter();
    const ids: string[] = [];
    for (const what of ["Valve painted red", "Flue swept clear", "Gauge reads low", "Lagging replaced"]) ids.push(await save(a, `${what} on the boiler`, `${what}, on the boiler, by the greenhouse crew.`));
    const f = await fold(a, ids);
    const r = await ask(a, "boiler");
    expect(r.ids.length).toBeGreaterThanOrEqual(FACTS_SAME_SUMMARY);
    expect(r.text).toContain(`${String(ids.length)} of the ${String(ids.length)} shown went into one summary, ${f}`);
    expect((await ask(a, "boiler flue")).text.split("went into one summary").length).toBe(2);
  });
});

describe("changed, corrected or taken away: the newer one leads as before, and only its neighbour stands", () => {
  test("changed before the fold: the old one stays under the new, which stands", async () => {
    const a = adapter();
    const x = await valve(a);
    const now = await save(a, "Boiler valve replaced", "The boiler valve is a steel gate valve now.", { updates: x, how: "changed" });
    const f = await fold(a, [now, await pump(a)]);
    const r = await ask(a, ASK);
    stands(r, now, f, "steel gate valve");
    expect(r.of(x)).toBe("");
    expect(r.of(now)).toContain("earlier: \"Boiler valve by the door\"");
  });

  test("corrected before the fold: the wrong one is named as wrong, under the right one", async () => {
    const a = adapter();
    const x = await valve(a);
    const now = await save(a, "Boiler valve is right of the door", "The boiler valve sits right of the door.", { updates: x, how: "corrected" });
    const f = await fold(a, [now, await pump(a)]);
    const r = await ask(a, ASK);
    stands(r, now, f, "right of the door");
    expect(r.of(x)).toBe("");
    expect(r.text).not.toContain(VALVE);
  });

  for (const how of ["changed", "corrected"] as const) {
    test(`${how} after the fold: what holds now leads`, async () => {
      const a = adapter();
      const [x, y] = [await valve(a), await pump(a)];
      const f = await fold(a, [x, y]);
      const now = await save(a, "Boiler valve, as it is", "The boiler valve is a steel gate valve now.", { updates: x, how });
      const r = await ask(a, ASK);
      expect(r.of(now)).toContain("CURRENT");
      expect(r.of(x)).toBe("");
      expect(r.text).not.toContain(VALVE);
      stands(r, y, f, PUMP);
    });
  }

  test("held for deletion: gone from every line", async () => {
    const a = adapter();
    const [x, y] = [await valve(a), await pump(a)];
    const f = await fold(a, [x, y]);
    const s = server(a);
    await s.call("recall", { ids: [x] });
    await s.call("remember", { remove: { id: x } });
    expect(a.counterpart.store.holdState(x)).not.toBeNull();
    const r = await ask(a, ASK);
    expect(r.text).not.toContain(x);
    expect(r.text).not.toContain("quarter-turn");
    stands(r, y, f, PUMP);
  });

  test("removed by the owner: gone from every line", async () => {
    const a = adapter();
    const [x, y] = [await valve(a), await pump(a)];
    const f = await fold(a, [x, y]);
    ownerRemoval(a.counterpart.store, { targetId: x, actor: "owner", reason: "asked", requestedAt: 0 });
    const r = await ask(a, ASK);
    expect(r.text).not.toContain(x);
    expect(r.text).not.toContain("quarter-turn");
    stands(r, y, f, PUMP);
  });

  test("closed by the folder setting (a night's own question): not shown, nor the summary that read it; the other part is alone, folded into one it may not name", async () => {
    const a = adapter();
    const shut = join(root, "office");
    mkdirSync(shut, { recursive: true });
    const x = await save(a, "Boiler valve by the door", `${VALVE}.`, {}, shut);
    const y = await pump(a);
    const f = await fold(a, [x, y]);
    stands(await ask(a, ASK, true), x, f, VALVE);
    const file = scopesPath(join(root, "config.json"));
    writeScopes(file, setScope(readScopes(file).registry, shut, "off", { at: new Date().toISOString() }));
    const r = await ask(a, ASK, true);
    expect(r.ids).toEqual([y]);
    expect(r.text).not.toContain("quarter-turn");
    expect(r.text).not.toContain(f);
    expect(r.of(y)).toContain("folded into a later version\n");
  });

  test("the summary replaced by a real change: it may be about any part, so the new one leads and none stands", async () => {
    const a = adapter();
    const [x, y] = [await valve(a), await pump(a)];
    const f = await fold(a, [x, y]);
    stands(await ask(a, ASK), x, f, VALVE);
    const n = await save(a, "The boiler was taken out", "A heat pump does its work.", { updates: f, how: "changed" });
    const r = await ask(a, ASK);
    expect(r.ids).toEqual([n]);
    expect(r.of(n)).toContain("CURRENT");
  });

  test("the summary corrected, or forgotten: the parts read as they did before this change, on their own, with no label", async () => {
    const a = adapter();
    const [x, y] = [await valve(a), await pump(a)];
    const f = await fold(a, [x, y]);
    stands(await ask(a, ASK), x, f, VALVE);
    await save(a, "Not everything ran", "One bench heater failed.", { updates: f, how: "corrected" });
    expect((await ask(a, ASK)).of(x)).toContain("CURRENT");
    const [p, q] = [await save(a, "Kiln shelf cracked", "The kiln shelf has a hairline crack."), await save(a, "Kiln cone six", "The kiln fires to cone six.")];
    const g = await fold(a, [p, q], "The other room");
    stands(await ask(a, "kiln shelf"), p, g, "hairline crack");
    a.counterpart.store.archive(g, PRUNE_ARCHIVE_REASON);
    expect((await ask(a, "kiln shelf")).of(p)).toContain("CURRENT");
  });
});

describe("a person's or a session's own settle", () => {
  test("over a part, by a memory outside the fold: that one leads", async () => {
    const a = adapter();
    const [x, y] = [await valve(a), await pump(a)];
    const f = await fold(a, [x, y]);
    const n = await save(a, "Heating, from November", "A heat pump warms the glasshouse.");
    expect(settle(a.counterpart.store, { holds: n, over: x, how: "changed", actor: "owner", why: "moved on" }).ok).toBe(true);
    const r = await ask(a, ASK);
    expect(r.of(x)).toBe("");
    expect(r.of(n)).toContain("CURRENT");
    stands(r, y, f, PUMP);
  });

  test("on the fold's own pair, the same way round: the summary was ruled to replace it, so it leads", async () => {
    const a = adapter();
    const [x, y] = [await valve(a), await pump(a)];
    const f = await fold(a, [x, y]);
    const store = a.counterpart.store;
    expect(undo(store, { pair: store.contradictionBetween(f, x)?.id as string, actor: "owner", why: "look again" }).ok).toBe(true);
    expect(settle(store, { holds: f, over: x, how: "changed", actor: "owner", why: "it did replace it" }).ok).toBe(true);
    expect(store.contradictionBetween(f, x)?.source).not.toBe(FOLD_SOURCE);
    const r = await ask(a, ASK);
    expect(r.of(x)).toBe("");
    expect(r.of(f)).not.toBe("");
    stands(r, y, f, PUMP);
  });

  test("on the fold's own pair, turned round: the part is current, and the summary does not stand under it", async () => {
    const a = adapter();
    const [x, y] = [await valve(a), await pump(a)];
    const f = await fold(a, [x, y], "The boiler, that week", "The boiler was looked over.");
    stands(await ask(a, ASK), y, f, PUMP);
    expect(settle(a.counterpart.store, { holds: x, over: f, how: "changed", actor: "owner", why: "this one holds" }).ok).toBe(true);
    const r = await ask(a, ASK);
    expect(r.of(x)).toContain("CURRENT");
    expect(r.of(f)).toBe("");
  });

  test("a fold undone: its parts are current again, with no label", async () => {
    const a = adapter();
    const [x, y] = [await valve(a), await pump(a)];
    const f = await fold(a, [x, y]);
    stands(await ask(a, ASK), x, f, VALVE);
    expect(a.counterpart.dreams.undo(lastDream)).toMatchObject({ ok: true, kept: 0 });
    const r = await ask(a, ASK);
    for (const id of [x, y]) expect(r.of(id)).toContain("CURRENT");
    expect(r.text).not.toContain("folded into");
    expect(r.text).not.toContain(f);
  });
});

describe("two states of one thing, a night between them", () => {
  /** Monday broken, Friday mended, folded Friday night; the summary is written Saturday 31 October. */
  async function week(a: Adapter): Promise<{ broken: string; mended: string; f: string }> {
    on("2026-10-26");
    const broken = await save(a, "Boiler is broken", "The boiler is broken and the glasshouse is cold.");
    on("2026-10-30");
    const mended = await save(a, "Boiler is mended", "The boiler is mended and holds eighteen degrees.");
    on("2026-10-31");
    const f = await fold(a, [broken, mended], "The boiler, end of October", "The boiler failed on Monday and was mended by Friday.");
    return { broken, mended, f };
  }

  test("how do things stand: neither old state reads as current, each is dated, and only the summary holds", async () => {
    const a = adapter();
    const { broken, mended, f } = await week(a);
    const r = await ask(a, "How do things stand with the boiler?");
    stands(r, broken, f, "glasshouse is cold");
    expect(r.of(broken)).toContain("learned 10-26");
    stands(r, mended, f, "eighteen degrees");
    expect(r.of(mended)).toContain("learned 10-30");
    expect(r.of(f)).toContain("CURRENT");
    expect(r.text.split("CURRENT").length).toBe(2);
  });

  test("a summary that shares no word with the question: the two states alone, the later first when they match alike, each pointing at it", async () => {
    const a = adapter();
    on("2026-10-26");
    const broken = await save(a, "Boiler is broken", "The boiler is broken now.");
    on("2026-10-30");
    const mended = await save(a, "Boiler is mended", "The boiler is mended now.");
    on("2026-10-31");
    const f = await fold(a, [broken, mended]);
    const r = await ask(a, "How do things stand with the boiler?");
    expect(r.ids).toEqual([mended, broken]);
    stands(r, mended, f, "is mended");
    stands(r, broken, f, "is broken");
    expect(r.text).not.toContain("CURRENT");
  });

  test("a part from before the window, its summary inside it: the summary answers for both, the part is not counted again outside", async () => {
    const a = adapter();
    on("2026-10-26");
    const broken = await save(a, "Boiler is broken", "The boiler is broken and the glasshouse is cold.");
    const damp = await save(a, "Boiler room is damp", "The boiler room is damp in the corner.");
    on("2026-10-31");
    const f = await fold(a, [broken, await save(a, "Hoses", "The hoses hang by the tap, coiled.")], "The boiler, end of October", "The boiler was mended by Friday.");
    on("2026-11-04");
    const r = await ask(a, "boiler on 2026-10-31");
    expect(r.ids).toEqual([f, damp]);
    expect(r.of(damp)).toStartWith("- ");
    expect(r.text).toContain("1 more match outside it");
  });

  test("a stated window that leaves the summary just outside: it still shows beside its part", async () => {
    const a = adapter();
    const { broken, mended, f } = await week(a);
    const r = await ask(a, "boiler on 2026-10-26");
    stands(r, broken, f, "glasshouse is cold");
    expect(r.of(f)).toContain("CURRENT");
    expect(r.of(mended)).toBe("");
  });

  test("last week: the parts, dated, with the summary", async () => {
    const a = adapter();
    const { broken, mended, f } = await week(a);
    on("2026-11-04");
    const r = await ask(a, "what happened with the boiler last week?");
    stands(r, broken, f, "glasshouse is cold");
    stands(r, mended, f, "eighteen degrees");
    expect(r.of(f)).toContain("CURRENT");
  });

  test("as of a day before the summary: what was known then, and no later state", async () => {
    const a = adapter();
    const { broken, mended, f } = await week(a);
    const r = await ask(a, "boiler as of 2026-10-28");
    expect(r.ids).toEqual([broken]);
    stands(r, broken, f, "glasshouse is cold");
    expect(r.of(mended)).toBe("");
    expect(r.of(broken)).toContain(`folded into ${f} (a later summary, not shown here; open it before relying on this)`);
    expect(r.text).not.toContain("mended by Friday");
  });

  test("a question that is only a time reads by its summaries, as before", async () => {
    const a = adapter();
    const { broken, mended, f } = await week(a);
    stands(await ask(a, "boiler broken"), broken, f, "glasshouse is cold");
    on("2026-11-01");
    const r = await ask(a, "what happened on 2026-10-31?");
    expect(r.of(broken)).toBe("");
    expect(r.of(mended)).toBe("");
    // The day one of them was told, its summary written later: still no result of its own beside it.
    const then = await ask(a, "what happened on 2026-10-26?");
    expect(then.ids).toEqual([f]);
  });
});

describe("the older state is never the last word", () => {
  /** Two states of one thing, told days apart and folded the night after. */
  async function pair(a: Adapter, older: readonly [string, string], newer: readonly [string, string], title: string, text: string): Promise<{ old: string; now: string; f: string }> {
    on("2026-10-26");
    const old = await save(a, ...older);
    on("2026-10-30");
    const now = await save(a, ...newer);
    on("2026-10-31");
    return { old, now, f: await fold(a, [old, now], title, text) };
  }
  const ROBIN = [
    ["Robin at the harbour bakery", "Robin works at the harbour bakery, early shift, baking rye bread."],
    ["Robin at the library", "Robin began at the town library on Monday."],
    "Robin's new trade",
    "Left the ovens; books are the new trade. The commute is shorter and the pay is much the same as it was before. The first week went to shelving, the second to the desk, and the third to the reading room upstairs. The bicycle was sold in the spring, and the bus stops at the corner.",
  ] as const;
  const EARLY = "does anyone work at the harbour bakery on the early shift?";

  test("the older one alone on the page: it says the summary is missing, names it, and gives its opening", async () => {
    const a = adapter();
    const { old, f } = await pair(a, ...ROBIN);
    const r = await ask(a, EARLY);
    expect(r.ids).toEqual([old]);
    const own = r.of(old);
    expect(own).toContain(`folded into ${f} "Robin's new trade" (a later summary, not shown here; open it before relying on this)`);
    expect(own).toMatch(/\n   that later summary begins: Left the ovens; books are the new trade\..*\[\d+ more characters: open it\]/);
  });

  test("two parts of a missing summary: its opening once, under the first; the other points up", async () => {
    const a = adapter();
    const [x, y] = [await valve(a), await pump(a)];
    const f = await fold(a, [x, y]);
    const r = await ask(a, ASK);
    expect(r.text.split("that later summary says: Everything ran as it should.").length).toBe(2);
    expect(r.of(r.ids[0] as string)).toContain("that later summary says");
    expect(r.of(r.ids[1] as string)).toContain(`folded into ${f} (a later summary, not shown here; its opening is above)`);
  });

  test("another project's summary: said to be missing, with none of its words", async () => {
    const a = adapter();
    const { old, f } = await pair(a, ...ROBIN);
    const there = join(root, "elsewhere");
    mkdirSync(there, { recursive: true });
    const res = await server(a, ASKER, { scope: there }).call("recall", { question: EARLY, mode: "facts" });
    const text = String(res.structuredContent["answer"]);
    expect(text).toContain(old);
    expect(text).toContain(`folded into ${f} (a later summary, not shown here; open it before relying on this)`);
    expect(text).not.toContain("new trade");
  });

  test("page 2 is its own page: a summary shown on page 1 is missing there, and said so", async () => {
    const a = adapter();
    const ids: string[] = [];
    const parts = ["Anvil", "Bucket", "Chisel", "Dibber", "Easel", "Funnel", "Gimlet", "Hacksaw", "Jigsaw", "Kettle", "Ladder", "Mallet"];
    for (const [i, what] of parts.entries()) ids.push(await save(a, `${what} kept in the shed`, `${what} number ${String(i)}, hung on hook ${what.toLowerCase()} by the ${["door", "window", "bench", "sink"][i % 4] as string}, in the shed.`));
    const f = await fold(a, ids, "Shed", "Shed, shed: all of it hung up.");
    const page = async (n: number): Promise<string> => String((await server(a, ASKER).call("recall", { question: "shed", mode: "facts", page: n })).structuredContent["answer"]);
    const [one, two] = [await page(1), await page(2)];
    const results = (t: string): string => t.split("\nnext ")[0] as string;
    expect(results(one)).toMatch(new RegExp(`\\n\\d+\\. Shed · ${f}`));
    expect(results(one)).not.toContain("not shown here");
    expect(results(two)).toContain(`folded into ${f} "Shed" (a later summary, not shown here`);
  });

  const TEA = "Robin takes the morning tea from the blue pot by the kitchen window with oat milk and a slice of lemon and";
  const OLDER = ["Robin's tea, sweet", `${TEA} sugar.`] as const;
  const NEWER = ["Robin's tea", `${TEA} never sugar.`] as const;

  test("alike but for the word that changed: the older ranks higher, and does not hide the newer", async () => {
    const a = adapter();
    const { old, now } = await pair(a, OLDER, NEWER, "That week", "Breakfast changed a little.");
    const r = await ask(a, "sweet tea with sugar for Robin");
    // The newer has the first of the two places they hold.
    expect(r.ids).toEqual([now, old]);
    expect(r.of(now)).toContain("never sugar");
  });

  test("nor does it hide a summary alike in all but that word", async () => {
    const a = adapter();
    const { old, f } = await pair(a, OLDER, ["Milk", "The milkman comes on Fridays now."], "Robin's tea", `${TEA} no sugar.`);
    const r = await ask(a, "sweet tea with sugar for Robin");
    expect(r.ids).toEqual([old, f]);
    expect(r.of(f)).toContain("CURRENT");
  });

  test("the newer part takes the first of their places; what is no part keeps its own", async () => {
    const a = adapter();
    const { old, now } = await pair(a, ["Boiler broken", "The boiler broken, boiler cold, boiler off."], ["Mended", "Somebody came and the boiler was mended after all, with a new valve and a clean filter fitted."], "End of October", "It is running again.");
    const other = await save(a, "Boiler manual", "The boiler manual, for a broken boiler, is in the drawer.");
    const r = await ask(a, "boiler broken");
    expect([...r.ids].sort()).toEqual([old, now, other].sort());
    expect(r.ids.indexOf(now)).toBeLessThan(r.ids.indexOf(old));
    expect(r.ids.indexOf(other)).not.toBe(2);
  });
});

describe("a folded memory never takes a live one's place", () => {
  const THINGS = ["gauge", "flue", "lagging", "thermostat", "burner", "casing", "ladder", "drain", "timer", "funnel", "hatch", "lamp"];
  /** `n` live memories that match "boiler" once, among other words, and five folded ones that match it better. */
  async function shelf(a: Adapter, n: number): Promise<{ live: string[]; parts: string[]; f: string }> {
    const live: string[] = [];
    for (const [i, t] of THINGS.slice(0, n).entries()) live.push(await save(a, `The ${t}, as found`, `On the ${t} of the boiler somebody wrote number ${String(i + 40)} in chalk, and it has been left there ever since the ${t} was put in.`));
    const parts: string[] = [];
    for (const [i, t] of ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"].entries()) {
      on(`2026-11-0${String(i + 2)}`);
      parts.push(await save(a, `Boiler on ${t}`, `Boiler ${t}: boiler ${["lit", "drained", "cleaned", "painted", "tested"][i] as string}.`));
    }
    on("2026-11-07");
    return { live, parts, f: await fold(a, parts) };
  }
  async function pageOf(a: Adapter, question: string, page: number): Promise<{ text: string; ids: string[] }> {
    const text = String((await server(a, ASKER).call("recall", { question, mode: "facts", page })).structuredContent["answer"]);
    return { text, ids: [...text.matchAll(/^\d+\. .*? · (mem_[a-f0-9]+) · (?:words|meaning|subject|time)/gm)].map((m) => m[1] as string) };
  }

  test("a full page: every live memory is there, one part has the summary's place, the others come after", async () => {
    const a = adapter();
    const { live, parts, f } = await shelf(a, 9);
    const one = await pageOf(a, "boiler", 1);
    expect(one.ids).toHaveLength(10);
    for (const id of live) expect(one.ids).toContain(id);
    expect(one.ids.filter((id) => parts.includes(id))).toHaveLength(1);
    // They matched best, so that place is the first.
    expect(parts).toContain(one.ids[0] as string);
    expect(one.text).toContain(`folded into ${f}`);
    // Page 2 has what is left, each once, and the count is the sum.
    const two = await pageOf(a, "boiler", 2);
    expect([...one.ids, ...two.ids].sort()).toEqual([...live, ...parts].sort());
    expect(one.text).toStartWith("14 match · showing 10 · 4 more → page 2");
    expect(two.text).toStartWith("14 match · page 2 · showing 11–14");
  });

  test("room for some: the live ones, the best part, then the newest of the others", async () => {
    const a = adapter();
    const { live, parts } = await shelf(a, 7);
    const one = await pageOf(a, "boiler", 1);
    for (const id of live) expect(one.ids).toContain(id);
    const there = one.ids.filter((id) => parts.includes(id));
    expect(there).toHaveLength(3);
    // Among the places they hold, newest first.
    expect(there).toEqual([...parts].reverse().filter((id) => there.includes(id)));
  });

  test("a summary that matches better than its parts keeps its place, and they wait", async () => {
    const a = adapter();
    const { live } = await shelf(a, 9);
    const [p, q] = [await save(a, "Kettle", "The kettle whistles; it stands on the boiler lid most mornings while the crew has breakfast and reads the paper."), await save(a, "Teapot", "The teapot has a chip in it.")];
    const g = await fold(a, [p, q], "Boiler boiler", "Boiler, boiler: boiler.");
    const one = await pageOf(a, "boiler", 1);
    expect(one.ids).toContain(g);
    expect(one.ids).not.toContain(p);
    expect(one.ids.filter((id) => live.includes(id))).toHaveLength(8);
    const two = await pageOf(a, "boiler", 2);
    expect(two.ids).toContain(p);
  });
});

describe("up the chain", () => {
  /** x and y into `f`, and `f` into `g`, at the settle door: a night keeps a dream's own words out of its folds. */
  async function chain(a: Adapter): Promise<{ x: string; y: string; f: string; g: string }> {
    const [x, y] = [await valve(a), await pump(a)];
    const f = await fold(a, [x, y], "The boiler, that week", "The boiler valve is brass and the boiler pump hums.");
    const g = await save(a, "The month so far", "A month of upkeep, with nothing left undone at the end.");
    const store = a.counterpart.store;
    expect(supersede(store, { holds: g, over: f, how: "changed", source: FOLD_SOURCE, actor: "dream", actorId: lastDream, why: "folded", day: store.livedDay(), closeFlags: false }).ok).toBe(true);
    return { x, y, f, g };
  }

  for (const how of ["held for deletion", "removed"] as const) {
    test(`a summary made from a memory ${how} does not stand: the one over it answers, and its words are not quoted`, async () => {
      const a = adapter();
      const { x, y, f, g } = await chain(a);
      expect((await ask(a, ASK)).of(f)).toContain(`folded into ${g}`);
      if (how === "removed") ownerRemoval(a.counterpart.store, { targetId: x, actor: "owner", reason: "asked", requestedAt: 0 });
      else {
        const s = server(a);
        await s.call("recall", { ids: [x] });
        await s.call("remember", { remove: { id: x } });
      }
      const r = await ask(a, ASK);
      expect(r.of(f)).toBe("");
      expect(r.of(g)).toContain("CURRENT");
      expect(r.text).not.toContain("valve is brass");
      expect(r.of(y)).toContain(`folded into ${f} (a later summary, not shown here; open it before relying on this)`);
    });
  }

  test("the one on top forgotten: the parts still stand; replaced: they don't", async () => {
    const a = adapter();
    const { x, f, g } = await chain(a);
    a.counterpart.store.archive(g, PRUNE_ARCHIVE_REASON);
    stands(await ask(a, ASK), x, f, VALVE);

    const b = await chain2(a);
    stands(await ask(a, "kiln shelf"), b.p, b.f, "hairline crack");
    b.replace();
    const r = await ask(a, "kiln shelf");
    expect(r.of(b.p)).toBe("");
  });

  /** A second chain whose top can be replaced in place (`superseded_by`), with no pair to say so. */
  async function chain2(a: Adapter): Promise<{ p: string; f: string; replace(): void }> {
    const store = a.counterpart.store;
    const p = await save(a, "Kiln shelf cracked", "The kiln shelf has a hairline crack.");
    const f = await fold(a, [p, await save(a, "Kiln cone six", "The kiln fires to cone six.")], "Kiln shelf, that week", "The kiln shelf was looked at.");
    const g = await save(a, "The other room so far", "The other room was kept in order all month.");
    expect(supersede(store, { holds: g, over: f, how: "changed", source: FOLD_SOURCE, actor: "dream", actorId: lastDream, why: "folded", day: store.livedDay(), closeFlags: false }).ok).toBe(true);
    return { p, f, replace: () => void store.supersede(g, { type: "memory", kind: "fact", body: "The other room was emptied." } as never) };
  }
});
