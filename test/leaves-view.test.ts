/**
 * WHAT AN UPDATE TAKES OUT OF VIEW (2026-12-23; `src/adapters/mcp/leaves-view.ts`,
 * switch `remember/tunables.ts#SHOW_LEAVING`, off by default).
 *
 * Through the real doors (MCP `remember`, `session_end`). Everybody here is
 * invented. Hermetic: a fresh temp data dir per test, removed after.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { McpServer } from "../src/adapters/mcp/index.js";
import { LEAVES_VIEW, detailsOf, readOld } from "../src/adapters/mcp/leaves-view.js";
import { LEAVES_VIEW_LIMITS_NOTE, LEAVES_VIEW_NOTE } from "../src/adapters/mcp/server-words.js";
import { recordSession } from "../src/adapters/sessions.js";
import { Counterpart } from "../src/core/counterpart.js";
import { TUNABLES } from "../src/core/remember/tunables.js";

const BASE = Date.parse("2026-09-01T12:00:00Z");
const A = "/work/alpha";
const SWITCH = TUNABLES as { SHOW_LEAVING: boolean };
const was = SWITCH.SHOW_LEAVING;
let dir: string;
let day = 0;
const opened: Counterpart[] = [];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "counterparts-leaves-view-"));
  day = 0;
  SWITCH.SHOW_LEAVING = true;
});
afterEach(() => {
  SWITCH.SHOW_LEAVING = was;
  for (const c of opened.splice(0)) c.close();
  rmSync(dir, { recursive: true, force: true });
});

const now = (): number => BASE + day * 86_400_000;
function brain(): Counterpart {
  const c = Counterpart.open({ dir, now, timeZone: "UTC" });
  opened.push(c);
  return c;
}
function seat(c: Counterpart, scope = A, session = "s-a"): McpServer {
  recordSession(dir, { sessionId: session, scope, phase: "start" });
  return new McpServer({ counterpart: c, session, scope, registryDir: dir, now });
}
type Out = Record<string, unknown>;
async function remember(s: McpServer, args: Out): Promise<Out> {
  const r = await s.call("remember", args);
  expect(r.isError ?? false).toBe(false);
  return r.structuredContent;
}
interface View { from: string; title?: string; learned?: string; text: string }
const view = (r: Out): View | undefined => r["leavesView"] as View | undefined;

const TOOTH = "Vera cracked a molar on Monday. She can't take anything that makes her sleepy, because she drives a tram.";
const MOVED = "Vera's molar appointment moved to the 12th, in the afternoon.";

describe("the switch", () => {
  test("ships off, and off the answer says nothing of it", async () => {
    expect(was).toBe(false);
    SWITCH.SHOW_LEAVING = false;
    const s = seat(brain());
    const a = await remember(s, { text: TOOTH });
    const b = await remember(s, { text: MOVED, updates: a["id"] });
    expect((b["settled"] as Out)["ok"]).toBe(true);
    expect(JSON.stringify(b)).not.toContain("leavesView");
    expect(JSON.stringify(b)).not.toContain("tram");
  });
});

describe("a person card's fact", () => {
  // The night's own row, which reaches no model but the cards' own ask.
  const fact = (c: Counterpart): string =>
    c.store.put({ type: "memory", kind: "fact", source: "dreamed", body: TOOTH, meta: { card: { person: "p-vera", run: "r-1", at: {} } } });

  test("an update of one shows none of its words", async () => {
    const c = brain();
    const s = seat(c);
    const b = await remember(s, { text: MOVED, updates: fact(c) });
    expect(view(b)).toBeUndefined();
    expect(JSON.stringify(b)).not.toContain("tram");
  });

  test("one doesn't count as another memory stating a sentence", async () => {
    const c = brain();
    const s = seat(c);
    const a = await remember(s, { text: TOOTH });
    fact(c);
    expect(view(await remember(s, { text: MOVED, updates: a["id"] }))?.text).toContain("tram");
  });
});

describe("remember", () => {
  test("shows the sentence that left view, dated, with the one line; stores and blocks nothing", async () => {
    const c = brain();
    const s = seat(c);
    const a = await remember(s, { text: TOOTH, title: "Vera's cracked molar" });
    const before = c.store.list({ type: "memory" }).length;
    const b = await remember(s, { text: MOVED, title: "Vera's molar: new appointment", updates: a["id"] });
    expect(b["stored"]).toBe(true);
    expect((b["settled"] as Out)["how"]).toBe("changed");
    expect(view(b)).toEqual({ from: a["id"] as string, title: "Vera's cracked molar", learned: "2026-09-01", text: "She can't take anything that makes her sleepy, because she drives a tram." });
    expect(b["leavesViewNote"]).toBe(LEAVES_VIEW_NOTE);
    expect(c.store.list({ type: "memory" }).length).toBe(before + 1);
    expect(c.store.row(b["id"] as string)?.body).toBe(MOVED);
  });

  test("the follow-up it asks for says nothing more, and stays live beside the update", async () => {
    const c = brain();
    const s = seat(c);
    const a = await remember(s, { text: TOOTH });
    const b = await remember(s, { text: MOVED, updates: a["id"] });
    const kept = await remember(s, { text: "Vera can't take anything that makes her sleepy: she drives a tram." });
    expect(view(kept)).toBeUndefined();
    for (const id of [b["id"], kept["id"]] as string[]) {
      expect(c.store.row(id)?.archived).toBe(0);
      expect((c.store.contradictionsOf([id]).get(id) ?? []).some((p) => p.over === id)).toBe(false);
    }
    // And sending the whole again as an update of the update is quiet too.
    const whole = await remember(s, { text: `${MOVED} She can't take anything that makes her sleepy, because she drives a tram.`, updates: b["id"] });
    expect(view(whole)).toBeUndefined();
  });

  test("quiet when the new text repeats it, and when another live memory states it", async () => {
    const s = seat(brain());
    const a = await remember(s, { text: TOOTH });
    expect(view(await remember(s, { text: `${MOVED} The cracked one. Nothing that makes her sleepy: she drives a tram.`, updates: a["id"] }))).toBeUndefined();
    const s2 = seat(brain(), A, "s-b");
    await remember(s2, { text: "Otto drives a tram too and takes nothing that makes him sleepy." });
    const b = await remember(s2, { text: "Otto booked the vet for his cat Miso on Friday. Otto takes nothing that makes him sleepy; he drives a tram." });
    expect(view(await remember(s2, { text: "Otto's cat Miso saw the vet and is fine.", updates: b["id"] }))?.text ?? "").not.toContain("tram");
  });

  test("quiet for corrected, for both stand, and for an update held as unrelated", async () => {
    const s = seat(brain());
    const a = await remember(s, { text: TOOTH });
    expect(view(await remember(s, { text: MOVED, updates: a["id"], how: "corrected" }))).toBeUndefined();
    const b = await remember(s, { text: "Vera's hearing test is on the 20th. She hates needles and loves plum jam." });
    expect(view(await remember(s, { text: "Vera's hearing test may be on the 27th.", updates: b["id"], how: "open" }))).toBeUndefined();
    const d = await remember(s, { text: "Vera keeps two goats, Pip and Moss, behind the depot." });
    const held = await remember(s, { text: "The printer needs cyan ink.", updates: d["id"] });
    expect((held["settled"] as Out)["held"]).toBe(true);
    expect(view(held)).toBeUndefined();
  });

  test("quiet at an old memory something had already replaced", async () => {
    const s = seat(brain());
    const a = await remember(s, { text: TOOTH });
    await remember(s, { text: MOVED, updates: a["id"] });
    expect(view(await remember(s, { text: "Vera's molar is fixed.", updates: a["id"] }))).toBeUndefined();
  });

  test("the assistant's own advice is not a fact about anybody", async () => {
    const s = seat(brain());
    const a = await remember(s, { text: "Vera has a cracked molar. I suggested cloves, warm salt water and soft bread." });
    expect(view(await remember(s, { text: "Vera's cracked molar was fixed.", updates: a["id"] }))).toBeUndefined();
  });

  test("bounded, whole sentences, and says what it leaves out", async () => {
    const s = seat(brain());
    const many = Array.from({ length: 14 }, (_, i) => `Shelf${String(i)} of the pantry holds jar${String(i)} and crate${String(i)} from uncle${String(i)}.`).join(" ");
    const a = await remember(s, { text: `Vera is sorting the pantry. ${many}` });
    const v = view(await remember(s, { text: "Vera finished sorting the pantry.", updates: a["id"] }));
    expect(v?.text.length ?? 0).toBeLessThan(LEAVES_VIEW.CHARS + 100);
    expect(v?.text).toMatch(/\. \[\d+ more characters: recall mem_/);
  });
});

describe("what is never shown", () => {
  test("a thing corrected as wrong, still in the old text", async () => {
    const s = seat(brain());
    const a = await remember(s, { text: "Vera's sister Runa is a beekeeper in Lund. Vera's tram pass runs out in spring." });
    const w = await remember(s, { text: "Runa is a beekeeper in Lund." });
    await remember(s, { text: "Runa is a glazier in Malmo.", updates: w["id"], how: "corrected" });
    const v = view(await remember(s, { text: "Vera renewed her tram pass.", updates: a["id"] }));
    expect(JSON.stringify(v ?? {})).not.toContain("beekeeper");
  });

  test("a deleted memory's words, though the old text says them too", async () => {
    const s = seat(brain());
    const a = await remember(s, { text: "Vera's tram pass runs out in spring. Runa is allergic to walnuts and shellfish." });
    const gone = await remember(s, { text: "Runa is allergic to walnuts and shellfish, badly." });
    await s.call("recall", { ids: [gone["id"]] });
    const removed = await s.call("remember", { remove: { id: gone["id"] } });
    expect((removed.structuredContent["remove"] as Out)["ok"]).toBe(true);
    const v = view(await remember(s, { text: "Vera renewed her tram pass.", updates: a["id"] }));
    expect(JSON.stringify(v ?? {})).not.toContain("walnuts");
  });

  test("a memory made from a deleted one", async () => {
    const c = brain();
    const s = seat(c);
    const src = await remember(s, { text: "Otto collects brass lamps." });
    const a = await remember(s, { text: TOOTH });
    c.store.revise(a["id"] as string, { meta: { mergedFrom: [src["id"]] }, reason: "test" });
    await s.call("recall", { ids: [src["id"]] });
    await s.call("remember", { remove: { id: src["id"] } });
    expect(c.store.deniedIds()).toContain(src["id"] as string);
    expect(view(await remember(s, { text: MOVED, updates: a["id"] }))).toBeUndefined();
  });

  test("another project's work", async () => {
    const c = brain();
    const a = await remember(seat(c, "/work/beta", "s-b"), { text: "The beta importer retries four times. Its parser hates tabs.", about: "work" });
    const there = await remember(seat(c), { text: "The beta importer retries six times.", updates: a["id"], about: "work" });
    expect((there["settled"] as Out)["ok"]).toBe(true);
    expect(view(there)).toBeUndefined();
  });

  test("a limit on who may be told is never cut off", async () => {
    const s = seat(brain());
    const a = await remember(s, { text: "Runa is leaving the glassworks for a job in Oslo. Vera told me on the tram. Don't tell Otto until she has signed." });
    const r = await remember(s, { text: "Runa has a start date: the 3rd. Don't tell Otto until she has signed.", updates: a["id"] });
    expect(view(r)?.text).toContain("Oslo");
    expect(view(r)?.text).toContain("Don't tell Otto until she has signed.");
    expect(r["leavesViewNote"]).toBe(LEAVES_VIEW_LIMITS_NOTE);
  });

  test("a limit the new text dropped is itself what left view", async () => {
    const s = seat(brain());
    const a = await remember(s, { text: "Runa has a job offer in Oslo. Don't tell Otto until she has signed." });
    expect(view(await remember(s, { text: "Runa's job offer in Oslo starts on the 3rd.", updates: a["id"] }))?.text).toBe("Don't tell Otto until she has signed.");
  });
});

describe("session_end", () => {
  test("an entry's answer carries it; what a later entry of the same call says is not missing", async () => {
    const c = brain();
    const s = seat(c);
    const a = await remember(s, { text: TOOTH });
    const b = await remember(s, { text: "Otto's bike is a red Pinarello. It is in for new brakes until the 9th." });
    const r = await s.call("session_end", {
      session: "s-a",
      memories: [
        { content: MOVED, updates: a["id"] },
        { content: "Otto's bike is back, brakes done.", updates: b["id"] },
        { content: "Vera takes nothing that makes her sleepy, because she drives a tram." },
      ],
    });
    const outcomes = r.structuredContent["outcomes"] as Out[];
    expect(outcomes.map((o) => o["stored"])).toEqual([true, true, true]);
    expect(view(outcomes[0] as Out)).toBeUndefined();
    expect(view(outcomes[1] as Out)?.text).toContain("Pinarello");
    expect(outcomes[1]?.["leavesViewNote"]).toBe(LEAVES_VIEW_NOTE);
  });

  test("at most a few entries a call carry it", async () => {
    const s = seat(brain());
    const ids: unknown[] = [];
    for (let i = 0; i < 5; i += 1) ids.push((await remember(s, { text: `Crate${String(i)} is at the depot. Its lid${String(i)} is walnut${String(i)} with brass${String(i)} hinges.` }))["id"]);
    const r = await s.call("session_end", { session: "s-a", memories: ids.map((id, i) => ({ content: `Crate${String(i)} left the depot.`, updates: id })) });
    expect((r.structuredContent["outcomes"] as Out[]).filter((o) => view(o) !== undefined).length).toBe(LEAVES_VIEW.PER_CALL);
  });
});

describe("the reading", () => {
  test("numbers are details, dates are not", () => {
    expect([...detailsOf("On Mon 9 Nov 2026 at 14:30 she paid 480 for 16 GB")]).toEqual(["paid", "480", "16"]);
  });
  test("a script with no spaces is read in pairs, not as one long word", () => {
    const [kept] = readOld("猫は魚が好きです。", "猫は魚が好きです。弟も来る。");
    expect(kept?.lost).toBe(false);
    expect(readOld("猫は魚が好きです。", "弟は来週来る。")[0]?.lost).toBe(true);
  });
});
