/**
 * WHAT IS MADE FROM A MEMORY THAT STAYS ON THIS COMPUTER STAYS TOO
 * (`core/sync/made-from.ts`, `Store#heldBack`): through the memory server's own
 * tools, a whole night and a real round. Every check reads the queue's raw rows
 * and the account's log for the kept memory's words. Invented text.
 */
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { openServer } from "../src/adapters/mcp/index.js";
import type { McpServer } from "../src/adapters/mcp/index.js";
import { syncRound } from "../src/adapters/sync/round.js";
import { syncState } from "../src/adapters/sync/state.js";
import { FakeLog } from "../src/core/sync/fake-log.js";
import { computer } from "./sync-d-fixture.js";
import type { Computer } from "./sync-d-fixture.js";

const NOON = Date.UTC(2026, 11, 1, 12);
const fence = (folder: string): boolean => folder === "/work/kept";

let root: string;
let log: FakeLog;
let a: Computer;
/** The same memory, from a session in the folder that keeps its own. */
let kept: McpServer;
beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "counterparts-sync-made-"));
  log = new FakeLog(() => NOON);
  a = await computer(root, "a", log, NOON);
  for (const d of ["2026-11-29", "2026-11-30", "2026-12-01"]) a.store.advanceClock(d);
  kept = openServer({ dir: a.dir, session: "sess_kept", scope: "/work/kept", storeNow: () => a.now, timeZone: "UTC" });
  for (const s of [a.store, kept.counterpart.store]) s.fenceWith(fence);
});
afterEach(() => {
  kept.counterpart.close();
  a.server.counterpart.close();
  rmSync(root, { recursive: true, force: true });
});

const here = async (text: string, more: Record<string, unknown> = {}): Promise<string> => String((await a.remember({ text, ...more }))["id"]);
async function keep(text: string, more: Record<string, unknown> = {}): Promise<string> {
  const r = (await kept.call("remember", { text, ...more })).structuredContent;
  expect(r["stored"]).toBe(true);
  return String(r["id"]);
}
const raw = (): string => JSON.stringify(a.store.syncRead((t) => t.db.all("SELECT * FROM sync_queue")));
const kinds = (): string[] => (a.store.syncRead((t) => t.db.all<{ kind: string }>("SELECT kind FROM sync_queue ORDER BY n")) ?? []).map((r) => r.kind);
const why = (id: string): string | null | undefined => a.store.syncRead((t) => t.whyHere(id));
const round = async (): Promise<void> => expect((await syncRound(a.store, () => log)).stopped).toBeNull();
async function account(): Promise<string> {
  const page = await log.read((await log.identity()).log, 0, 1_000);
  if (!page.ok) throw new Error(page.reason);
  return JSON.stringify(page.entries);
}
const put = (body: string, meta: Record<string, unknown>, scope = "/work/a"): string => a.did(() => a.store.put({ type: "memory", kind: "fact", body, meta, origin: { scope } }));

test("a whole night over an open memory and a kept one: its merge and its gist stay, and nothing of them reaches the account", async () => {
  const one = await keep("The zanzibarrow kiln must cool two hours before anyone opens it.");
  const two = await here("Nobody opens the kiln until it has cooled for two hours.");
  const tide = await here("The tide table hangs by the back door.");
  const dream = async (args: Record<string, unknown>): Promise<Record<string, unknown>> => (await a.server.call("dream", args)).structuredContent;
  await round();
  await dream({ phase: "begin" });
  await round();
  const d = String((await dream({ phase: "begin" }))["dream"]);
  expect(d).toStartWith("drm_");
  await dream({ phase: "propose", dream: d, changes: [
    { action: "merge", ids: [one, two], text: "The zanzibarrow kiln cools for two hours before anyone opens it." },
    { action: "gist", sources: [one, tide], text: "What is hot or wet has its hour: the zanzibarrow rule." },
  ] });
  const made = a.store.list({ type: "memory" }).filter((id) => ![one, two, tide].includes(id) && a.store.row(id)!.body.includes("zanzibarrow"));
  expect(made).toHaveLength(2);
  expect(raw()).not.toMatch(/zanzibarrow/i);
  await dream({ phase: "journal", dream: d, title: "The kiln", text: "I stood by the zanzibarrow kiln until it cooled." });
  for (const id of made) expect(why(id)).toBe("made-from-what-stays");
  await round();
  expect(raw()).not.toMatch(/zanzibarrow/i);
  expect(await account()).not.toMatch(/zanzibarrow/i);
  expect(await account()).toContain("tide table");
  // What is made from one of those in turn.
  const next = put("The zanzibarrow rule holds for glazes too.", { sources: [made[1]!] });
  expect([why(next), raw().includes("zanzibarrow")]).toEqual(["made-from-what-stays", false]);
});

test("each way a row says what it was made from, and at two removes; one made from open memories goes", async () => {
  const k = await keep("The zanzibarrow merger closes in March.");
  const open = await here("The ferry leaves at seven on weekdays.");
  const before = kinds().length;
  for (const meta of [{ mergedFrom: [open, k] }, { sources: [k] }, { cites: [k] }, { groundedIn: [k] }, { revisedFrom: k, groundedIn: [open] }]) {
    const id = put("Said again of the zanzibarrow merger.", meta);
    const then = put("And again, zanzibarrow.", { mergedFrom: [id, open] });
    expect([why(id), why(then)]).toEqual(["made-from-what-stays", "made-from-what-stays"]);
  }
  expect([kinds().length, raw().includes("zanzibarrow")]).toEqual([before, false]);
  const goes = put("A ferry a day, at seven.", { sources: [open] });
  expect([why(goes), raw().includes(goes)]).toEqual([null, true]);
});

test("an update of a kept memory, written in an open folder, stays: it takes over the title, the tags and the feelings", async () => {
  const k = await keep("The merger closes in March.", { title: "Zanzititle", tags: ["zanzitag"], feelings: [{ whose: "self", core: "happy", emotion: "proud", strength: 0.7, carriedBy: "zanzicarry" }] });
  const n = await here("The merger closes in April now.", { updates: k, how: "changed" });
  expect(a.store.row(n)!.title).toBe("Zanzititle");
  expect(why(n)).toBe("made-from-what-stays");
  await round();
  expect(raw() + (await account())).not.toMatch(/zanzi/i);
});

test("one the others have already, given a new wording from a kept memory: they keep the wording they had, and what only names it goes", async () => {
  const k = await keep("The zanzibarrow merger closes in March.");
  const has = await here("The merger closes in spring.");
  await round();
  a.did(() => a.store.revise(has, { body: "The zanzibarrow merger closes in March.", meta: { groundedIn: [k] }, reason: "corrected" }));
  expect(raw()).not.toMatch(/zanzibarrow/i);
  a.store.reinforce(has, a.store.livedDay() + 1, "referenced", { session: "x" });
  expect(kinds().at(-1)).toBe("use");
  await round();
  expect(await account()).not.toMatch(/zanzibarrow/i);
});

test("another name for somebody the others know, said only in a kept memory, isn't in what is told of their card", async () => {
  await here("Ottoline has a boat at the north pier.", { people: ["Ottoline"] });
  await round();
  const card = a.store.list({ type: "schema" }).find((id) => a.store.row(id)!.meta.includes('"name":"Ottoline"'))!;
  await keep("Ottoline, whom we call Zanzi, fixed the flue.", { people: ["Ottoline"] });
  a.did(() => a.server.counterpart.schemas.addAliases(card, ["Zanzi"], "Ottoline, whom we call Zanzi, fixed the flue.", a.store.livedDay()));
  expect(a.store.row(card)!.meta).toContain("Zanzi");
  expect(raw()).not.toContain("Zanzi");
});

test("a night that names only open memories, and has words of a kept one it was shown: that stays too, and is counted; what took nothing goes", async () => {
  const biopsy = await keep("Rosalind told me her biopsy is on the 19th at St. Columba's and that she hasn't told Tomas.");
  await keep("Imke will run the bakery for three weeks in February if the operation goes ahead.");
  const van = await here("Rosalind moved the bread deliveries to Tuesdays because the van is shared with the florist now.");
  const oven = await here("The new oven arrived at the bakery. Rosalind and Tomas spent the evening working out its hot corner.");
  const rye = await here("Rosalind kept the small rye at its old price when the sourdough went up.");
  await round();
  const call = async (tool: string, args: Record<string, unknown>): Promise<Record<string, unknown>> => (await a.server.call(tool, args)).structuredContent;
  await call("dream", { phase: "begin" });
  await round();
  const d = String((await call("dream", { phase: "begin" }))["dream"]);
  const did = await call("dream", { phase: "propose", dream: d, changes: [
    { action: "gist", sources: [van, oven], text: "Rosalind pushes the changes through because her biopsy is on the 19th at St. Columba's." },
    { action: "gist", fold: true, sources: [van, rye], text: "Imke, a sister, may take over in February, should there be an operation." },
    { action: "gist", sources: [oven, rye], text: "Rosalind decides quickly about the bakery once she can name who it is for." },
    { action: "gist", sources: [oven, van], text: "She is facing something medical and hides it from those around her." },
  ] });
  const made = (did["made"] as { id: string }[]).map((m) => m.id);
  expect(made).toHaveLength(4);
  // The last is the same thing in other words: nothing finds that (CONTRACT, section 8).
  expect(made.map(why)).toEqual(["made-from-what-stays", "made-from-what-stays", null, null]);
  await call("dream", { phase: "journal", dream: d, title: "Flour", text: "I dreamed of flour." });
  const r = await call("reflect", { phase: "begin" });
  const done = await call("reflect", { phase: "finish", reflection: r["reflection"], title: "Morning", entry: "I thought of the bakery.", cites: [van],
    beliefs: { births: [
      { subject: "me", about: "me", statement: "I hold steady for Rosalind until her biopsy on the 19th.", cites: [van, oven] },
      { subject: "me", about: "me", statement: "I notice small kindnesses before large plans.", cites: [van, rye] },
    ] } });
  expect(JSON.stringify(done)).not.toContain("needs-a-lived-cite");
  const belief = (words: string): string => a.store.list({ type: "schema" }).find((id) => a.store.row(id)!.body.includes(words))!;
  expect([why(belief("hold steady")), why(belief("small kindnesses"))]).toEqual(["made-from-what-stays", null]);
  await round();
  const sent = raw() + (await account());
  expect(sent).not.toMatch(/biopsy|columba|imke/i);
  expect(sent).toContain("once she can name who it is for");
  expect(sent).toContain("small kindnesses");
  expect(syncState(a.store).madeHeld).toBeGreaterThanOrEqual(2);
  expect(a.store.row(biopsy)).toBeDefined();
});
