/**
 * A NIGHT BETWEEN A DELETE AND ITS ERASE (2027-01-02). It reads as the erase will
 * leave it, wherever it is read, and nothing stored changes: an undo brings back
 * every byte, also after something wrote to the night meanwhile. Invented words.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { dreamListLines, dreamShowLines } from "../src/adapters/cli/dream-core.js";
import { exportStore } from "../src/adapters/cli/export.js";
import { sweepHeldRemovals } from "../src/adapters/cli/removal.js";
import { Dashboard } from "../src/adapters/dashboard/index.js";
import { dreamsView } from "../src/adapters/dashboard/web/views/dreams.js";
import { todayView } from "../src/adapters/dashboard/web/views/today.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import { ClaudeCodeAdapter } from "../src/adapters/claude-code/index.js";
import { CUT_MARK } from "../src/core/cut-night.js";
import { CLAUDE_CODE_BUDGET_BYTES, loadConfig } from "../src/adapters/config.js";
import { WAKE_SHAPE_KEY } from "../src/core/counterpart-wake-shape.js";
import { Counterpart } from "../src/core/counterpart.js";
import { ONBOARDING_DONE_KEY, ONBOARDING_MEET_KEY, recordAnswer } from "../src/core/onboarding.js";
import { findPageRow } from "../src/core/self/page.js";
import { writeUpCheck } from "../src/core/write-up-check.js";
import { heldView } from "../src/core/reconsolidation.js";
import { requestsOf } from "../src/core/recall/standing.js";
import type { Store } from "../src/core/store/index.js";
import { hiddenRows } from "../src/core/store/night-words.js";
import { chaseRemoved } from "../src/core/store/owner-op-seam.js";
import { holdForRemoval, releaseHold } from "../src/core/removal-hold.js";

const MARK = "quagga saddle";
const SAID = `Zebulon sold the ${MARK} to pay the vet.`;
const DAY = 86_400_000;

let dir: string;
let now: number;
let c: Counterpart;
let server: McpServer;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "counterparts-undo-hours-"));
  now = Date.UTC(2026, 11, 1, 12);
  c = Counterpart.open({ dir, now: () => now, timeZone: "UTC", identity: { name: "Mike" } });
  c.store.setMeta(WAKE_SHAPE_KEY, "on");
  for (const d of ["2026-11-29", "2026-11-30", "2026-12-01"]) c.store.advanceClock(d);
  c.revisePage("# Who I am\n\nI keep the harbour book, and I like the early boats.", { reason: "first", by: "owner" });
  server = new McpServer({ counterpart: c, session: "s", scope: dir, registryDir: dir, env: {} });
});
afterEach(() => {
  c.close();
  rmSync(dir, { recursive: true, force: true });
});

const call = async (name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> => {
  const r = await server.call(name as Parameters<McpServer["call"]>[0], args);
  expect([name, r.isError === true ? r.structuredContent : false]).toEqual([name, false]);
  return r.structuredContent;
};
const put = (body: string): string => c.store.put({ type: "memory", kind: "fact", body, salience: { relevance: 0.6, emotional: 0.3, predictive: 0.6 } });
const raw = (): string => JSON.stringify(["dreams", "dream_changes", "reflections", "memories", "versions", "memory_subjects"].map((t) => c.store["ops"].all(`SELECT * FROM ${t} ORDER BY rowid`)));

/** A dream and a reflection that both say it, and a memory saved after both began, so neither was shown it. */
async function night(): Promise<{ id: string; dream: string; reflection: string; entry: string }> {
  const other = put("The ferry leaves at seven on Fridays.");
  const dream = String((await call("dream", { phase: "begin" }))["dream"]);
  // A belief it proposed, which says it and rests on another memory.
  await call("dream", { phase: "propose", dream, changes: [{ action: "belief-candidate", subject: "us", text: `We both heard that ${SAID}`, sources: [other] }] });
  await call("dream", { phase: "journal", dream, title: `The ${MARK}`, text: `Lamps over a yard. ${SAID} That stayed with me. The boats were out.` });
  const reflection = String((await call("reflect", { phase: "begin", dream }))["reflection"]);
  await call("reflect", { phase: "finish", reflection, title: `Zebulon and the ${MARK}`, entry: `I like the harbour early. ${SAID} The kettle sang.`, cites: [other], share: { text: `I keep thinking that ${SAID}`, cites: [other] } });
  const entry = c.store.reflection(reflection)!.entry_id!;
  expect(c.store.row(entry)!.body).toContain(MARK);
  // The next start is composed here, before the delete.
  now += 60_000;
  const id = put(SAID);
  c.sessionEnd({ date: "2026-12-01" });
  return { id, dream, reflection, entry };
}
/** Everywhere a person, or the next night, reads it. */
async function read(n: { id: string; dream: string; reflection: string; entry: string }): Promise<Record<string, string>> {
  const s = c.store.asShown();
  const dash = Dashboard.open({ dir });
  const src = dash.source;
  const target = mkdtempSync(join(tmpdir(), "counterparts-undo-export-"));
  expect(exportStore(c.store, { target, plaintext: true, markdown: true, versions: true }).ok).toBe(true);
  const markdown = (readdirSync(target, { recursive: true }) as string[]).sort().map((f) => join(target, f)).filter((f) => statSync(f).isFile()).map((f) => readFileSync(f, "utf8"));
  rmSync(target, { recursive: true, force: true });
  const places = {
    "last dream": await call("recall", { handle: "last dream" }),
    "recall by id": await call("recall", { ids: [n.dream, n.reflection, n.entry] }),
    "recall, facts": await call("recall", { question: "what about the boats and the harbour?" }),
    "recall on a prompt": c.recall.build({ sessionId: "prompt", text: "boats and the harbour early, with the kettle" }).injection,
    "the terminal's dream --show": dreamShowLines(c, n.dream),
    "the terminal's list of nights": dreamListLines(c),
    "recall, meaning": await call("recall", { question: "what has the harbour been to me?", mode: "meaning" }),
    "a chat's start": c.wake(CLAUDE_CODE_BUDGET_BYTES, { date: "2026-12-01" }, { scope: dir, session: "fresh", exportsFrom: () => true }).text,
    dream: s.dream(n.dream),
    dreams: s.dreams(),
    "a dream's changes": s.dreamChanges(n.dream),
    reflection: s.reflection(n.reflection),
    reflections: s.reflections(),
    "shares on offer": s.reflectionsWithShare("offered"),
    "the next share": c.reflections.pendingShare({ session: "another" }),
    "the entry's row": s.row(n.entry),
    "the entry": s.readProse(n.entry),
    "every memory's words": s.liveMemoryTexts().filter((m) => m.id !== n.id),
    "the dashboard's nights": dreamsView(src),
    "the dashboard's first page": todayView(src),
    "the Markdown export": markdown,
  };
  dash.close();
  return Object.fromEntries(Object.entries(places).map(([k, v]) => [k, JSON.stringify(v)]));
}
const saying = (places: Record<string, string>): string[] => Object.keys(places).filter((k) => places[k]?.includes(MARK));

describe("in the hours a delete can be undone", () => {
  test("no read says it, what didn't say it stays, and nothing stored changed: an undo brings back every byte", async () => {
    const n = await night();
    const before = raw();
    const whole = await read(n);
    expect(saying(whole)).toEqual(Object.keys(whole));
    const stored = raw();
    expect(holdForRemoval(c.store, n.id).ok).toBe(true);
    expect(c.store.asShown().dream(n.dream)).toMatchObject({ title: "(redacted)", journal: `Lamps over a yard. The boats were out.\n\n${CUT_MARK}` });
    expect(c.store.asShown().reflection(n.reflection)!.entry).toBe(`I like the harbour early. The kettle sang.\n\n${CUT_MARK}`);
    expect(c.store.asShown().row(n.entry)!.body).toBe(`I like the harbour early. The kettle sang.\n\n${CUT_MARK}`);
    expect(saying(await read(n))).toEqual([]);
    expect(c.reflections.pendingShare({ session: "another" })).toBeNull();
    expect(JSON.parse(stored)[0]).toEqual(JSON.parse(before)[0]);
    expect(raw()).toBe(stored);

    expect(releaseHold(c.store, n.id).ok).toBe(true);
    expect(raw()).toBe(stored);
    expect(await read(n)).toEqual(whole);
  });

  test("the erase stores what was already seen", async () => {
    const n = await night();
    holdForRemoval(c.store, n.id);
    const seen = [c.store.asShown().dream(n.dream), c.store.asShown().reflection(n.reflection), c.store.asShown().row(n.entry)!.body, c.store.asShown().row(n.entry)!.title];
    now += DAY + 3_600_000;
    expect(sweepHeldRemovals(c.store, { now }).erased.map((e) => e.id)).toEqual([n.id]);
    expect([c.store.asShown().dream(n.dream), c.store.asShown().reflection(n.reflection), c.store.asShown().row(n.entry)!.body, c.store.asShown().row(n.entry)!.title]).toEqual(seen);
    expect(raw()).not.toContain(MARK);
  });

  for (const [ms, order] of [[0, "first first"], [25, "last first"]] as const) {
    test(`three erased together, in pieces of ${String(ms)} ms, held ${order}: every night is stored as it was seen`, async () => {
      const n = await night();
      // One says what the other does, one has the sentence beside it.
      const ids = [n.id, put(`Zebulon sold the ${MARK} so that he could pay the vet.`), put("The boats were out when the kettle sang at the harbour.")];
      // A second dream, with both beside each other and something of its own.
      const text = `The lid sticks, and it was cold. ${SAID} The boats were out when the kettle sang at the harbour. We were all late for the train.`;
      c.store["ops"].run("INSERT INTO dreams (id, day, state, started_at, title, journal, shown) VALUES ('drm_second', 1, 'dreamt', 0, 'A frame', ?, '[]')", text);
      if (order === "last first") ids.reverse();
      for (const id of ids) expect(holdForRemoval(c.store, id).ok).toBe(true);
      const all = (s: Pick<Store, "dreams" | "dreamChanges" | "reflections" | "row" | "versions">): string =>
        JSON.stringify([s.dreams(), s.dreamChanges(n.dream).map((x) => [x.seq, x.detail]), s.reflections(), s.row(n.entry)!.title, s.row(n.entry)!.body]);
      const seen = all(c.store.asShown());
      expect(seen).not.toContain(MARK);
      expect(seen).toContain("The lid sticks, and it was cold. We were all late for the train.");
      now += DAY + 3_600_000;
      (c.store as unknown as { pieceMs: number }).pieceMs = ms;
      expect(sweepHeldRemovals(c.store, { now }).erased.map((e) => e.id).sort()).toEqual([...ids].sort());
      expect(all(c.store)).toBe(seen);
      expect(all(c.store.asShown())).toBe(seen);
      expect(raw()).not.toContain(MARK);
    });
  }

  // Side by side, each cut takes the one that points back, so which goes first can change what is left.
  for (const first of [0, 1]) {
    for (const sweeps of [1, 2]) {
      test(`two deleted hours apart, the ${first === 0 ? "earlier" : "later"} saved one first, erased in ${String(sweeps)} sweep${sweeps === 1 ? "" : "s"}: stored as it was seen`, () => {
        const said = ["Marigold painted the blue kettle and told nobody.", "The vet found the garden gate before the storm came."];
        const ids = said.map(put);
        for (const [i, text] of [`He wept. ${said.join(" ")} He wept.`, `He wept. ${[...said].reverse().join(" ")} He wept.`].entries()) {
          c.store["ops"].run("INSERT INTO dreams (id, day, state, started_at, title, journal, shown) VALUES (?, 1, 'dreamt', 0, 'A frame', ?, '[]')", `drm_${String(i)}`, text);
        }
        holdForRemoval(c.store, ids[first]!);
        now += 3 * 3_600_000;
        holdForRemoval(c.store, ids[1 - first]!);
        const seen = c.store.asShown().dreams();
        now += sweeps === 1 ? 30 * 3_600_000 : 22 * 3_600_000;
        sweepHeldRemovals(c.store, { now });
        expect(c.store.asShown().dreams()).toEqual(seen);
        if (sweeps === 2) sweepHeldRemovals(c.store, { now: (now += 4 * 3_600_000) });
        expect(hiddenRows(c.store["ops"], () => true)).toEqual([]);
        expect(c.store.dreams()).toEqual(seen);
      });
    }
  }

  test("a second finish keeps the stored words for the undo, and every writer reads them", async () => {
    const n = await night();
    const was = c.store["ops"].get<Record<string, unknown>>("SELECT entry, share, share_state, cites, share_cites, detail FROM reflections WHERE id = ?", n.reflection)!;
    const entry = c.store.readProse(n.entry);
    holdForRemoval(c.store, n.id);
    await call("reflect", { phase: "finish", reflection: n.reflection, line: "A quiet one." });
    // What writes, copies or sends reads what is stored, and the shown store writes nothing.
    expect(c.store.readProse(n.entry)).toMatchObject({ title: entry.title!, body: entry.body });
    expect(() => (c.store.asShown() as Store).revise(n.entry, { body: "x" })).toThrow("OBSERVER_REFUSED");
    // Nor is it a way to the store itself: what belongs to whoever holds the store is refused here.
    for (const held of ["close", "guardWrites", "removalStep", "findSubjectsWith"] as const) expect(() => (c.store.asShown() as unknown as Record<string, () => void>)[held]?.()).toThrow("OBSERVER_REFUSED");
    expect(c.store.deniedIds()).toContain(n.id);
    expect(saying(await read(n))).toEqual([]);

    releaseHold(c.store, n.id);
    const is = c.store["ops"].get<Record<string, unknown>>("SELECT entry, share, share_state, cites, share_cites, detail FROM reflections WHERE id = ?", n.reflection)!;
    expect({ ...is, detail: null }).toEqual({ ...was, detail: null });
    expect(JSON.parse(String(is["detail"]))).toMatchObject({ title: JSON.parse(String(was["detail"])).title, line: "A quiet one." });
    expect(c.store.asShown().readProse(n.entry)).toEqual(c.store.readProse(n.entry));
  });

  test("a night that was shown the memory reads whole as the erase leaves it, and comes back", async () => {
    const id = put(SAID);
    put("The ferry leaves at seven on Fridays.");
    const dream = String((await call("dream", { phase: "begin" }))["dream"]);
    await call("dream", { phase: "journal", dream, title: "A yard", text: "Lamps over a yard. Somebody needed money." });
    holdForRemoval(c.store, id);
    expect(c.store.asShown().dream(dream)!.journal).toContain("redacted");
    releaseHold(c.store, id);
    expect(c.store.asShown().dream(dream)).toMatchObject({ title: "A yard", journal: "Lamps over a yard. Somebody needed money." });
  });

  test("what a night asks about who may be told is worked out again at the delete, and at the undo", async () => {
    const asked = "Please don't tell Petra that Zebulon sold the quagga saddle.";
    const ferry = put("The ferry leaves at seven on Fridays.");
    const dream = String((await call("dream", { phase: "begin" }))["dream"]);
    await call("dream", { phase: "journal", dream, title: "A yard", text: "Lamps over a yard." });
    const reflection = String((await call("reflect", { phase: "begin", dream }))["reflection"]);
    await call("reflect", { phase: "finish", reflection, title: "A harbour", entry: `I like the harbour early. ${asked} The kettle sang.`, cites: [ferry] });
    const entry = c.store.reflection(reflection)!.entry_id!;
    const id = put(asked);
    const before = requestsOf(c.store.asShown(), entry);
    expect(before.join()).toContain(MARK);
    holdForRemoval(c.store, id);
    expect(requestsOf(c.store.asShown(), entry).join()).not.toContain(MARK);
    releaseHold(c.store, id);
    expect(requestsOf(c.store.asShown(), entry)).toEqual(before);
  });

  const SECOND = "Ottilie hid the brass key under the chapel step.";
  for (const first of [0, 1]) {
    test(`two deleted memories in one night: erasing the ${first === 0 ? "first" : "second"} leaves the other's words for its undo`, async () => {
      const ferry = put("The ferry leaves at seven on Fridays.");
      const dream = String((await call("dream", { phase: "begin" }))["dream"]);
      await call("dream", { phase: "journal", dream, title: "A yard", text: `Lamps over a yard. ${SAID} The boats were out. ${SECOND} The kettle sang.` });
      const reflection = String((await call("reflect", { phase: "begin", dream }))["reflection"]);
      await call("reflect", { phase: "finish", reflection, title: "A harbour", entry: `I like the harbour early. ${SAID} The gulls slept. ${SECOND} The tide turned.`, cites: [ferry] });
      const entry = c.store.reflection(reflection)!.entry_id!;
      const said = [SAID, SECOND];
      const ids = said.map(put);
      for (const id of ids) expect(holdForRemoval(c.store, id).ok).toBe(true);
      const words = (): string => JSON.stringify([c.store.asShown().dream(dream), c.store.asShown().reflection(reflection), c.store.asShown().readProse(entry)]);
      for (const w of said) expect(words()).not.toContain(w);
      // Read, then erased by the owner at once, while the other waits.
      const other = 1 - first;
      const gone = ids[first] as string;
      for (const stage of ["requested", "dark"] as const) c.store.appendRemovalRecord({ memoryId: gone, stage, actor: "owner", reason: "test" });
      chaseRemoved(c.store, gone);
      for (const w of said) expect(words()).not.toContain(w);
      expect(raw()).not.toContain(said[first] as string);
      expect(releaseHold(c.store, ids[other] as string).ok).toBe(true);
      expect(c.store.asShown().dream(dream)!.journal).toContain(said[other] as string);
      expect(c.store.asShown().reflection(reflection)!.entry).toContain(said[other] as string);
      expect(c.store.asShown().readProse(entry).body).toContain(said[other] as string);
      expect(words()).toContain("The kettle sang.");
      expect(words()).not.toContain(said[first] as string);
    });
  }

  test("a belief the dream proposed in its words is neither offered nor adopted nor let go, and an undo offers it again", async () => {
    const other = put("The ferry leaves at seven on Fridays.");
    const dream = String((await call("dream", { phase: "begin" }))["dream"]);
    await call("dream", { phase: "propose", dream, changes: [{ action: "belief-candidate", subject: "us", text: `We both heard that ${SAID}`, sources: [other] }] });
    await call("dream", { phase: "journal", dream, title: "A yard", text: "Lamps over a yard." });
    const first = await call("reflect", { phase: "begin", dream });
    const offered = (x: unknown): number => JSON.stringify(x).split(`${dream}#`).length - 1;
    expect(offered(first)).toBeGreaterThan(0);
    now += 60_000;
    const id = put(SAID);
    holdForRemoval(c.store, id);
    // Begun before the delete, finished after it.
    const candidate = `${dream}#${String(c.store.dreamChanges(dream).find((x) => x.action === "belief-candidate")!.seq)}`;
    const reflection = String(first["reflection"]);
    const finish = await call("reflect", { phase: "finish", reflection, entry: "I like the harbour early.", beliefs: { adopt: [{ candidate }] } });
    expect(JSON.stringify(finish)).toContain("candidate-not-shown");
    expect(c.store.reflection(reflection)!.detail).not.toContain("let-go");
    const again = (): readonly unknown[] => c.reflections["beliefsInPlay"](c.store.livedDay(), [], dream)?.candidates ?? [];
    expect(again()).toEqual([]);
    releaseHold(c.store, id);
    expect(JSON.stringify(again())).toContain(MARK);
  });

  for (const held of [false, true]) {
    test(`the next night's own reading ${held ? "in those hours says nothing of it" : "says it while nothing is deleted"}`, async () => {
      const n = await night();
      if (held) holdForRemoval(c.store, n.id);
      now += DAY;
      c.store.advanceClock("2026-12-02");
      for (const body of ["The cold frame lid sticks.", "Wren wants the trellis taller.", "The rain barrel overflows."]) put(body);
      const begun = await call("dream", { phase: "begin" });
      await call("dream", { phase: "journal", dream: begun["dream"], title: "A frame", text: "A cold frame in the rain." });
      const reflecting = await call("reflect", { phase: "begin", dream: begun["dream"] });
      // Both are given the night before, with or without it.
      for (const x of [begun, reflecting]) expect(JSON.stringify(x)).toContain("I like the harbour early.");
      expect([begun, reflecting].map((x) => JSON.stringify(x).includes(MARK))).toEqual(held ? [false, false] : [true, true]);
      if (!held) return;
      // What that night then writes, a word on the night before's entry included, leaves the stored night as it was.
      const stored = (): unknown => [c.store.dream(n.dream), c.store.dreamChanges(n.dream), c.store.reflection(n.reflection), c.store.readProse(n.entry), c.store.versions(n.entry)];
      const before = stored();
      await call("reflect", { phase: "finish", reflection: reflecting["reflection"], title: "A frame", entry: "I like a wet morning.", cites: [n.entry], feelings: [{ id: n.entry, feeling: "calm", intensity: 0.4 }] });
      expect(stored()).toEqual(before);
      releaseHold(c.store, n.id);
      expect(saying({ dream: JSON.stringify(c.store.asShown().dream(n.dream)), entry: JSON.stringify(c.store.asShown().readProse(n.entry)) })).toEqual(["dream", "entry"]);
    });
  }
});

/**
 * EVERY FILE THAT READS THE NIGHTS, and how it keeps a deleted memory's words out of sight: `shown`, it reads
 * `store.asShown()` or is handed it; or what it reads, which has no words. A new one has to say.
 */
const READERS: Readonly<Record<string, string>> = {
  "hosted/src/resident-chat.ts": "shown",
  "src/adapters/claude-code/doctor-self-page.ts": "the last dream's title, as shown; else dates and states",
  "src/adapters/claude-code/doctor.ts": "counts, states and ids",
  "src/adapters/claude-code/night-run.ts": "ids and states",
  "src/adapters/cli/commands-self.ts": "ids",
  "src/adapters/cli/dream-core.ts": "shown",
  "src/adapters/cli/export.ts": "shown",
  "src/adapters/cli/settle.ts": "a date",
  "src/adapters/dashboard/web/views/dreams.ts": "shown",
  "src/adapters/dashboard/web/views/mechanism-panel.ts": "shown",
  "src/adapters/dashboard/web/views/mind.ts": "shown",
  "src/adapters/dashboard/web/views/today.ts": "shown",
  "src/adapters/mcp/nights.ts": "shown",
  "src/adapters/mcp/server-self-tools.ts": "dates and states, and whether a share was told",
  "src/adapters/mcp/server.ts": "sessions and states",
  "src/adapters/mechanism-evidence.ts": "counts and states",
  "src/core/counterpart-wake-news.ts": "times and states",
  "src/core/counterpart-wake-shape.ts": "shown",
  "src/core/counterpart.ts": "dates, states and ids; the line's titles come from counterpart-wake-shape.ts",
  "src/core/dream/cards.ts": "a session and a state",
  "src/core/dream/index.ts": "shown, where a night is handed it or it is listed; what writes reads what is stored",
  "src/core/dream/night-line.ts": "names it is handed",
  "src/core/dream/recalled.ts": "which memories a night returned to",
  "src/core/dream/reflect.ts": "shown, where a night is handed it or it is listed; what writes reads what is stored",
  "src/core/fit/index.ts": "states",
  "src/core/open-close.ts": "ids",
  "src/core/self/index.ts": "cited ids",
  "src/core/self/measures.ts": "cited ids",
};
test("the other lists of the shown store leave it out too", async () => {
  const n = await night();
  const lists = (s: Pick<Store, "memoriesWrittenHereSince" | "openDreamChanges" | "aboutUsWrittenSince">): string => JSON.stringify([s.memoriesWrittenHereSince(dir, 0, now + 1, 50).filter((r) => r.id !== n.id), s.openDreamChanges("belief-candidate"), s.aboutUsWrittenSince(0, now + 1, 50).filter((r) => r.id !== n.id)]);
  expect(lists(c.store.asShown())).toContain(MARK);
  holdForRemoval(c.store, n.id);
  expect(lists(c.store.asShown())).not.toContain(MARK);
  expect(lists(c.store)).toContain(MARK);
});

test("what a writer is handed of the memory a close one would change is as it is shown", async () => {
  const n = await night();
  expect(JSON.stringify(heldView(c.store, c.store.row(n.entry)!))).toContain(MARK);
  holdForRemoval(c.store, n.id);
  const view = heldView(c.store, c.store.row(n.entry)!);
  expect(view.text).toContain("I like the harbour early.");
  expect(JSON.stringify(view)).not.toContain(MARK);
});

describe("a night's entry that is also something else says nothing of it there", () => {
  const TODAY = "2026-12-01";
  const start = (): string => c.wake(CLAUDE_CODE_BUDGET_BYTES, { date: TODAY }, { scope: dir, session: "fresh", exportsFrom: () => true }).text;
  const set = (entry: string, columns: Record<string, string | number>): void => {
    for (const [k, v] of Object.entries(columns)) c.store["ops"].run(`UPDATE memories SET ${k} = ? WHERE id = ?`, v, entry);
  };
  const plain = (entry: string): string => JSON.stringify({ ...c.store.readProse(entry).meta, remind: "plain" });
  const open = (entry: string): void => set(entry, { about: "us", meta: JSON.stringify({ ...c.store.readProse(entry).meta, unresolved: true }) });
  const core = (entry: string): void => set(entry, { promoted_identity: 1, band: "identity", about: "me" });
  const PLACES: Record<string, { readonly shape?: "off"; readonly is: (entry: string) => void; readonly says: (entry: string) => unknown }> = {
    "the core list": { is: core, says: () => c.coreList().core },
    "the list of who I am": { is: core, says: () => c.self.enumerate() },
    "who I am, at a chat's start": {
      shape: "off",
      is: (entry) => {
        core(entry);
        // With a page, the page is who I am.
        c.store["ops"].run("UPDATE memories SET archived = 1 WHERE id = ?", findPageRow(c.store)!);
      },
      says: () => (c.rebrief({ budgetBytes: CLAUDE_CODE_BUDGET_BYTES, at: TODAY }), start()),
    },
    "a reminder due today": { is: (entry) => set(entry, { event_date: TODAY, meta: plain(entry) }), says: () => c.plainDueToday({ at: TODAY }) },
    "a reminder from another folder, days later": {
      is: (entry) => set(entry, { event_date: "2026-11-20", learned_on: "2026-11-01", meta: plain(entry), origin_scope: "/elsewhere", kind: "project", about: "world", created_at: Date.UTC(2026, 10, 1) }),
      says: () => c.plainCrossing({ at: TODAY, lived: () => new Set(["2026-11-25", "2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29", "2026-11-30"]) }),
    },
    "the first meeting's line": {
      is: (entry) => {
        c.store.setMeta(ONBOARDING_MEET_KEY, "done");
        c.store.setMeta(ONBOARDING_DONE_KEY, JSON.stringify({ session: "met" }));
        recordAnswer(c.store, "work", entry);
      },
      says: () => new ClaudeCodeAdapter({ counterpart: c, config: loadConfig({ dataDir: dir }).config, now: () => now }).onboardingLine({ sessionId: "second", at: TODAY } as never),
    },
    "a write-up's own check": { is: open, says: (entry) => writeUpCheck(c.store, { title: c.store.row(entry)!.title, content: c.store.row(entry)!.body, unresolved: true, status: null, updates: null }, { since: 1, day: null }) },
    "Still open, at a chat's start": { is: open, says: start },
    "what waits for an answer, at a chat's start": { is: (entry) => (open(entry), set(entry, { status: "asked" })), says: start },
  };
  for (const [place, { shape, is, says }] of Object.entries(PLACES)) {
    test(place, async () => {
      if (shape !== undefined) c.store.setMeta(WAKE_SHAPE_KEY, shape);
      const n = await night();
      is(n.entry);
      const of = (): string => JSON.stringify(says(n.entry)) ?? "";
      const before = of();
      expect(before).toContain(MARK);
      holdForRemoval(c.store, n.id);
      expect(of()).not.toContain(MARK);
      releaseHold(c.store, n.id);
      expect(of()).toContain(MARK);
    });
  }
});

test("what a later night writes of it into a share is its first words, not a title cut for the delete", async () => {
  const n = await night();
  const line = (): string => String(c.reflections["closeSentences"]([{ id: n.entry, why: "it is done" } as never]));
  expect(line()).toContain(`Reflected: Zebulon and the ${MARK}`);
  holdForRemoval(c.store, n.id);
  // It is stored, and the undo doesn't reach it.
  expect(line()).toContain('"I like the harbour early. The kettle sang."');
  expect(line()).not.toMatch(/redacted|Some sentences/u);
});

test("an update of a night's entry, sent with no title, asks for one and doesn't take the old one", async () => {
  const n = await night();
  const words = "I like the harbour early, more than I said.";
  holdForRemoval(c.store, n.id);
  const r = await call("remember", { text: words, kind: "self", updates: n.entry, how: "changed" });
  expect(JSON.stringify(r)).not.toContain(MARK);
  expect(c.store.row(String(r["id"] ?? r["memoryId"]))?.title ?? null).toBeNull();
});

test("every file that reads the nights says how it leaves a deleted memory out", () => {
  const repo = join(import.meta.dir, "..");
  const files = ["src", "hosted/src"].flatMap((root) => (readdirSync(join(repo, root), { recursive: true }) as string[]).map((f) => `${root}/${f.replaceAll("\\", "/")}`));
  // Sync's own read what is stored, always: `sync-j-stored-text.test.ts` holds that none of them asks for the shown store.
  const found = files.filter((f) => f.endsWith(".ts") && !f.startsWith("src/core/store/") && !f.startsWith("src/core/sync/") && /\.(?:dreams?|dreamChanges|reflections?|reflectionsWithShare)\(/.test(readFileSync(join(repo, f), "utf8")));
  expect(found.sort()).toEqual(Object.keys(READERS).sort());
});
