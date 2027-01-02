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
import { syncRound, turnOn } from "../src/adapters/sync/round.js";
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

// None of these texts is among those the rule was chosen on (`unnamed-sources.ts`).
test("a night that names only open memories, and has words of a kept one it was shown: that stays too, and is counted; what took nothing goes", async () => {
  await keep("Aurelio lost the vineyard's licence in September and has been selling the harvest under his cousin's name.");
  await keep("The bank gives Aurelio until the 27th to find 31,000, or the lower terrace is sold.");
  const nets = await here("Aurelio hung nets over the young vines because the starlings came early this year.");
  const press = await here("The old wine press works again: Aurelio replaced its oak screw and greased the frame.");
  const songs = await here("Aurelio sings while he prunes, always the same three songs, and doesn't notice.");
  await round();
  const call = async (tool: string, args: Record<string, unknown>): Promise<Record<string, unknown>> => (await a.server.call(tool, args)).structuredContent;
  await call("dream", { phase: "begin" });
  await round();
  const d = String((await call("dream", { phase: "begin" }))["dream"]);
  const did = await call("dream", { phase: "propose", dream: d, changes: [
    { action: "gist", sources: [nets, press], text: "Aurelio keeps mending, though he has been selling the harvest under his cousin's name." },
    { action: "gist", fold: true, sources: [nets, songs], text: "Unless 31,000 turns up, the terrace goes, and Aurelio prunes it singing all the same." },
    { action: "gist", sources: [press, songs], text: "Aurelio is happiest with an old thing in his hands, a press or a song." },
    { action: "gist", sources: [nets, press], text: "Something about how he earns his living isn't honest just now." },
  ] });
  const made = (did["made"] as { id: string }[]).map((m) => m.id);
  expect(made).toHaveLength(4);
  // The last is the same thing in other words: nothing finds that (CONTRACT, section 8).
  expect(made.map(why)).toEqual(["made-from-what-stays", "made-from-what-stays", null, null]);
  await call("dream", { phase: "journal", dream: d, title: "Starlings", text: "I dreamed of birds." });
  const r = await call("reflect", { phase: "begin" });
  await call("reflect", { phase: "finish", reflection: r["reflection"], title: "Morning", entry: "I thought of the vines.", cites: [nets],
    beliefs: { births: [
      { subject: "me", about: "me", statement: "I stay beside Aurelio even with the licence lost.", cites: [nets, press] },
      { subject: "me", about: "me", statement: "I like people who sing without noticing.", cites: [songs, nets] },
    ] } });
  const belief = (words: string): string => a.store.list({ type: "schema" }).find((id) => a.store.row(id)!.body.includes(words))!;
  expect([why(belief("licence lost")), why(belief("sing without"))]).toEqual(["made-from-what-stays", null]);
  await round();
  const sent = raw() + (await account());
  expect(sent).not.toMatch(/cousin|licence|31,000/i);
  expect(sent).toContain("an old thing in his hands");
  expect(sent).toContain("sing without noticing");
  expect(syncState(a.store).madeHeld).toBeGreaterThanOrEqual(2);
});

test("new texts, each in the night it was made: what quotes or rewords a kept memory stays, what took nothing goes", async () => {
  const nights = [
    { open: ["The swimming lessons moved to the outdoor pool, and Noor's strokes got longer there.", "Noor asked for goggles that don't leave marks.", "We timed a length: 48 seconds, five better than in spring."],
      kept: ["Noor fainted in the changing room on Monday and made me promise not to tell her coach.", "The cardiologist wants Noor to wear a monitor for a fortnight."],
      stays: ["Noor swims as if nothing happened, though she fainted in the changing room on Monday.", "A cardiologist has asked for a monitor; the lengths can wait.", "The coach should hear that Noor fainted, and I promised."],
      goes: ["Noor swims better with sky above her: longer strokes, five seconds off a length.", "What bothers Noor in the water is small and can be fixed, like goggles.", "A length in 48 seconds is this summer's mark."] },
    { open: ["Le marché du samedi a changé de place : il se tient maintenant derrière la gare.", "Odile achète ses fromages au même stand depuis vingt ans.", "Odile a goûté le nouveau miel et l'a trouvé trop doux."],
      kept: ["Odile a vendu la maison de Bretagne sans prévenir ses frères.", "Le notaire attend la signature d'Odile avant vendredi."],
      stays: ["Odile reste fidèle à son fromager, mais elle a vendu la maison de Bretagne sans prévenir personne.", "Avant vendredi, Odile doit passer chez le notaire."],
      goes: ["Odile aime ce qui ne change pas : le même stand, le même goût.", "Derrière la gare, le samedi sent le fromage et le miel."] },
    { open: ["ナオミは毎朝駅まで歩いて、同じ犬に挨拶する。", "ナオミの新しい自転車は緑色で、鍵が二つある。"],
      kept: ["ナオミは来月会社を辞めるつもりだが、まだ上司に話していない。"],
      stays: ["ナオミが毎朝ゆっくり歩くのは、来月会社を辞めるつもりだからだ。"],
      goes: ["ナオミの朝は犬への挨拶で始まる。"] },
  ];
  const got: string[] = [];
  for (const [i, n] of nights.entries()) {
    a.now += 4 * 86_400_000;
    a.store.advanceClock(new Date(a.now).toISOString().slice(0, 10));
    const save = (body: string, scope: string): string => a.did(() => a.store.put({ type: "memory", kind: "fact", body, origin: { scope } }));
    const sources = n.open.map((t) => save(t, "/work/a"));
    for (const t of n.kept) save(t, "/work/kept");
    for (const [want, texts] of [["made-from-what-stays", n.stays], [null, n.goes]] as const) for (const t of texts) {
      const is = why(put(t, { dream: `drm_${String(i)}`, sources }));
      if (is !== want) got.push(`${String(is)}: ${t}`);
    }
  }
  expect(got).toEqual([]);
});

test("the same when sync is turned on after the nights: the first merge keeps a text with words of a kept memory it doesn't name, and what a later night made from that", async () => {
  const c = await computer(root, "c", log, NOON, { keep: true });
  c.store.fenceWith(fence);
  const save = (body: string, scope: string, meta: Record<string, unknown> = {}): string => c.store.put({ type: "memory", kind: "fact", body, meta, origin: { scope } });
  c.store.advanceClock("2026-12-01");
  const row = save("Ignatius repairs clocks in the back room on Thursdays.", "/work/c");
  save("Ignatius pawned the regimental medals to pay the heating.", "/work/kept");
  c.now += 1_000;
  const took = save("Ignatius mends other people's clocks and pawned medals of his own.", "/work/c", { dream: "drm_1", sources: [row] });
  const plain = save("Ignatius keeps his Thursdays for clocks.", "/work/c", { dream: "drm_1", sources: [row] });
  c.now += 3 * 86_400_000;
  c.store.advanceClock("2026-12-04");
  const later = save("Ignatius gives time away and keeps quiet about what it costs.", "/work/c", { dream: "drm_2", sources: [took, plain] });
  turnOn(c.store, (await log.identity()).log);
  for (let i = 0; i < 3; i += 1) expect((await syncRound(c.store, () => log)).stopped).toBeNull();
  const sent = await account();
  expect([row, took, plain, later].map((id) => sent.includes(id))).toEqual([true, false, true, false]);
  expect(sent).not.toMatch(/medals/);
  c.server.counterpart.close();
});
