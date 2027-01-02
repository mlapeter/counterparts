/**
 * A MEMORY LISTED BESIDE A SAVE SAYS WHO MAY BE TOLD (2027-01-02), before its title and words, as recall's lists say it
 * (`said-line.ts#conditionOf`, `#listedAs`). Through the real `remember`. Invented words; one temp directory per test, removed after.
 */
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { McpServer } from "../src/adapters/mcp/index.js";
import { setScope, writeScopes } from "../src/adapters/scopes.js";
import { Counterpart } from "../src/core/counterpart.js";
import { releaseHold } from "../src/core/removal-hold.js";
import { AWAY_LINE, CONDITION_LINE } from "../src/core/said-line.js";

const DAY = 86_400_000;
const NEWS = "Priya is leaving the bakery in the spring for the mill at Otter Ford, and she has signed the papers for it already.";
const MORE = "She will run the two big ovens there, and the night shift, and the boat that takes the loaves down the river on Saturdays. Ana is to have her old room above the shop, with the blue door and the window on the yard, from the first of May.";
const ASK = "Please don't tell Sam.";

let dir: string;
let now: number;
let c: Counterpart;
let s: McpServer;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "counterparts-neighbours-condition-"));
  now = Date.UTC(2026, 11, 1, 12);
  c = Counterpart.open({ dir, now: () => now, timeZone: "UTC" });
  s = new McpServer({ counterpart: c, session: "s", scope: dir, registryDir: dir, env: {} });
});
afterEach(() => {
  c.close();
  rmSync(dir, { recursive: true, force: true });
});

type Near = { id: string; condition?: string; title: string; excerpt: string };
const call = async (name: "remember" | "recall" | "session_end", args: Record<string, unknown>): Promise<Record<string, unknown>> => {
  const r = await s.call(name, args);
  expect([name, r.isError === true ? r.structuredContent : false]).toEqual([name, false]);
  return r.structuredContent;
};
const save = async (text: string, more: Record<string, unknown> = {}): Promise<string> => String((await call("remember", { text, ...more }))["id"]);
const near = (r: Record<string, unknown>, id: string): Near => (r["neighbours"] as Near[]).find((n) => n.id === id)!;
const LATER = `${NEWS} ${MORE} She told Ana as well.`;

test("told in confidence further down than the words shown: said first, and the answer says what it is", async () => {
  const id = await save(`${NEWS} ${MORE} ${ASK}`, { title: "Priya and the mill" });
  const r = await call("remember", { text: LATER });
  const n = near(r, id);
  expect(n.condition).toBe(ASK);
  expect(n.excerpt).not.toContain("Sam");
  expect(n.excerpt).toContain("Priya is leaving the bakery");
  expect(Object.keys(n).indexOf("condition")).toBeLessThan(Object.keys(n).indexOf("title"));
  expect(String(r["neighboursHint"])).toEndWith(" condition: what the memory says of who may be told.");
});

test("one with no condition has no mark, and the answer doesn't speak of any", async () => {
  const id = await save(`${NEWS} ${MORE}`, { title: "Priya and the mill" });
  const r = await call("remember", { text: LATER });
  expect(near(r, id)).not.toHaveProperty("condition");
  expect(String(r["neighboursHint"])).not.toContain("condition:");
});

test("asked only later, in what updates it: the earlier one says it too", async () => {
  const id = await save(`${NEWS} ${MORE}`, { title: "Priya and the mill" });
  now += DAY;
  await call("recall", { ids: [id] });
  const later = await save(`${NEWS} ${MORE} She rang again about it. ${ASK}`, { updates: id, how: "changed" });
  now += DAY;
  const r = await call("remember", { text: LATER });
  const listed = (r["neighbours"] as Near[]).filter((n) => n.id === id || n.id === later);
  expect(listed.length).toBeGreaterThan(0);
  for (const n of listed) expect(n.condition).toBe(ASK);
});

test("the newer one is being deleted: what it asks is not said, at a save or in a list, and is said again after an undo", async () => {
  const id = await save(`${NEWS} ${MORE}`, { title: "Priya and the mill", unresolved: true });
  now += DAY;
  const later = await save(`${NEWS} ${MORE} She rang again about it. ${ASK}`, { unresolved: true });
  await call("remember", { settle: { holds: later, over: id, how: "open", why: "can't tell" } });
  now += DAY;
  let n = 0;
  const said = async (): Promise<(string | undefined)[]> => {
    n += 1;
    const listed = ((await call("recall", { handle: "still open" }))["items"] as Near[]).find((x) => x.id === id)!;
    return [near(await call("remember", { text: `${LATER} And Ana told me ${String(n)}.` }), id)?.condition, listed.condition];
  };
  expect(await said()).toEqual([ASK, ASK]);
  await call("recall", { ids: [later] });
  await call("remember", { remove: { id: later } });
  expect(await said()).toEqual([undefined, undefined]);
  expect(releaseHold(c.store, later).ok).toBe(true);
  expect((await said())[1]).toBe(ASK);
});

for (const own of ["", "Please don't tell Ines."]) {
  test(`a newer one from a folder that's off isn't quoted beside the older one, which says that it asks, at a save, in a list and opened${own === "" ? "" : "; the older one's own request is still said"}`, async () => {
    const scopesFile = join(dir, "scopes.json");
    const AWAY = "/work/elsewhere";
    const turn = (mode: "on" | "off"): void => writeScopes(scopesFile, setScope(setScope(null, dir, "on", { at: "2026-12-01" }), AWAY, mode, { at: "2026-12-01" }));
    turn("on");
    s = new McpServer({ counterpart: c, session: "s", scope: dir, registryDir: dir, scopesFile, env: {} });
    const away = new McpServer({ counterpart: c, session: "t", scope: AWAY, registryDir: dir, scopesFile, env: {} });
    const id = await save(`${NEWS} ${MORE} ${own}`.trim(), { title: "Priya and the mill", unresolved: true });
    now += DAY;
    const later = (await away.call("remember", { text: `${NEWS} ${MORE} She rang again about it. ${ASK}`, unresolved: true })).structuredContent;
    expect(later["stored"]).toBe(true);
    await call("remember", { settle: { holds: later["id"], over: id, how: "open", why: "can't tell" } });
    now += DAY;
    const listed = async (): Promise<string | undefined> => ((await call("recall", { handle: "still open" }))["items"] as Near[]).find((x) => x.id === id)!.condition;
    const beside = async (word: string): Promise<string | undefined> => near(await call("remember", { text: `${NEWS} ${MORE} She told ${word} as well.` }), id).condition;
    const both = own === "" ? ASK : `${own} ${ASK}`;
    expect([await listed(), await beside("Ana")]).toEqual([both, both]);
    turn("off");
    const want = own === "" ? AWAY_LINE : `${own} ${AWAY_LINE}`;
    expect([await listed(), await beside("Bo")]).toEqual([want, want]);
    const open = async (): Promise<{ one: Near; all: string }> => {
      const r = (await call("recall", { ids: [id] }));
      return { one: (r["memories"] as Near[])[0]!, all: JSON.stringify(r) };
    };
    const opened = await open();
    expect(opened.one.condition).toBe(AWAY_LINE);
    expect(opened.all).not.toContain("Sam");
    turn("on");
    expect((await open()).one).not.toHaveProperty("condition");
  });
}

test("too long a condition is said as recall says it, and the words stay", async () => {
  const long = `Please don't tell Sam${Array.from({ length: 60 }, (_, i) => `, nor the baker of stall ${String(i)}`).join("")}.`;
  const id = await save(`${NEWS} ${MORE} ${long}`, { title: "Priya and the mill" });
  const n = near(await call("remember", { text: LATER }), id);
  expect(n.condition).toBe(CONDITION_LINE);
  expect([n.title, n.excerpt.includes("Priya is leaving the bakery")]).toEqual(["Priya and the mill", true]);
});

test("at a chat's end as well", async () => {
  const id = await save(`${NEWS} ${MORE} ${ASK}`, { title: "Priya and the mill" });
  const r = await call("session_end", { memories: [{ text: LATER }] });
  expect(near((r["outcomes"] as Record<string, unknown>[])[0]!, id).condition).toBe(ASK);
  expect(String(r["neighboursHint"])).toContain("condition: what the memory says");
});
