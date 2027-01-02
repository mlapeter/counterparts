/**
 * A NIGHT BETWEEN A DELETE AND ITS ERASE (2027-01-02). It reads as the erase will
 * leave it, wherever it is read, and nothing stored changes: an undo brings back
 * every byte, also after something wrote to the night meanwhile. Invented words.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { exportStore } from "../src/adapters/cli/export.js";
import { sweepHeldRemovals } from "../src/adapters/cli/removal.js";
import { Dashboard } from "../src/adapters/dashboard/index.js";
import { dreamsView } from "../src/adapters/dashboard/web/views/dreams.js";
import { todayView } from "../src/adapters/dashboard/web/views/today.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import { CUT_MARK } from "../src/core/cut-night.js";
import { Counterpart } from "../src/core/counterpart.js";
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
  for (const d of ["2026-11-29", "2026-11-30", "2026-12-01"]) c.store.advanceClock(d);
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
const raw = (): string => JSON.stringify(["dreams", "reflections", "memories", "versions", "memory_subjects"].map((t) => c.store["ops"].all(`SELECT * FROM ${t} ORDER BY rowid`)));

/** A dream and a reflection that both say it, and a memory saved after both began, so neither was shown it. */
async function night(): Promise<{ id: string; dream: string; reflection: string; entry: string }> {
  const other = put("The ferry leaves at seven on Fridays.");
  const dream = String((await call("dream", { phase: "begin" }))["dream"]);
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
async function read(n: { dream: string; reflection: string; entry: string }): Promise<string> {
  const s = c.store;
  const wake = new McpServer({ counterpart: c, session: "fresh", scope: dir, registryDir: dir, env: {} }).hookWake();
  const dash = Dashboard.open({ dir, timeZone: "UTC" });
  const src = dash.source;
  const target = mkdtempSync(join(tmpdir(), "counterparts-undo-export-"));
  expect(exportStore(s, { target, plaintext: true, markdown: true, versions: true }).ok).toBe(true);
  const markdown = (readdirSync(target, { recursive: true }) as string[]).sort().map((f) => join(target, f)).filter((f) => statSync(f).isFile()).map((f) => readFileSync(f, "utf8"));
  rmSync(target, { recursive: true, force: true });
  const tools = [await call("recall", { handle: "last dream" }), await call("recall", { ids: [n.dream, n.reflection, n.entry] }), await call("recall", { question: "what about the boats and the harbour?" }), await call("recall", { question: "how was the night?", mode: "meaning" })];
  const all = [tools, s.dream(n.dream), s.dreams(), s.reflection(n.reflection), s.reflections(), s.reflectionsWithShare("offered"), c.reflections.pendingShare({ session: "another" }), s.row(n.entry), s.readProse(n.entry), wake.result, c.wake(), dreamsView(src), todayView(src), markdown];
  dash.close();
  return JSON.stringify(all);
}

describe("in the hours a delete can be undone", () => {
  test("no read says it, what didn't say it stays, and nothing stored changed: an undo brings back every byte", async () => {
    const n = await night();
    const before = raw();
    const whole = await read(n);
    expect(whole).toContain(MARK);
    const stored = raw();
    expect(holdForRemoval(c.store, n.id).ok).toBe(true);
    expect(c.store.dream(n.dream)).toMatchObject({ title: "(redacted)", journal: `Lamps over a yard. The boats were out.\n\n${CUT_MARK}` });
    expect(c.store.reflection(n.reflection)!.entry).toBe(`I like the harbour early. The kettle sang.\n\n${CUT_MARK}`);
    expect(c.store.row(n.entry)!.body).toBe(`I like the harbour early. The kettle sang.\n\n${CUT_MARK}`);
    expect(await read(n)).not.toContain(MARK);
    expect(c.reflections.pendingShare({ session: "another" })).toBeNull();
    expect(JSON.parse(stored)[0]).toEqual(JSON.parse(before)[0]);
    expect(raw()).toBe(stored);

    expect(releaseHold(c.store, n.id).ok).toBe(true);
    expect(raw()).toBe(stored);
    expect(await read(n)).toBe(whole);
  });

  test("the erase stores what was already seen", async () => {
    const n = await night();
    holdForRemoval(c.store, n.id);
    const seen = [c.store.dream(n.dream), c.store.reflection(n.reflection), c.store.row(n.entry)!.body, c.store.row(n.entry)!.title];
    now += DAY + 3_600_000;
    expect(sweepHeldRemovals(c.store, { now }).erased.map((e) => e.id)).toEqual([n.id]);
    expect([c.store.dream(n.dream), c.store.reflection(n.reflection), c.store.row(n.entry)!.body, c.store.row(n.entry)!.title]).toEqual(seen);
    expect(raw()).not.toContain(MARK);
  });

  test("a second finish, a share told and a rewrite of what was read keep the stored words for the undo", async () => {
    const n = await night();
    const was = c.store["ops"].get<Record<string, unknown>>("SELECT entry, share, share_state, cites, share_cites, detail FROM reflections WHERE id = ?", n.reflection)!;
    const body = c.store.row(n.entry)!.body;
    holdForRemoval(c.store, n.id);
    await call("reflect", { phase: "finish", reflection: n.reflection, line: "A quiet one." });
    const seen = c.store.readProse(n.entry);
    c.store.revise(n.entry, { body: seen.body, title: seen.title, meta: { ...seen.meta, touched: true } });
    expect(await read(n)).not.toContain(MARK);

    releaseHold(c.store, n.id);
    const is = c.store["ops"].get<Record<string, unknown>>("SELECT entry, share, share_state, cites, share_cites, detail FROM reflections WHERE id = ?", n.reflection)!;
    expect({ ...is, detail: null }).toEqual({ ...was, detail: null });
    expect(JSON.parse(String(is["detail"]))).toMatchObject({ title: JSON.parse(String(was["detail"])).title, line: "A quiet one." });
    expect(c.store.row(n.entry)!.body).toBe(body);
    expect(c.store.readProse(n.entry).meta["touched"]).toBe(true);
  });

  test("a night that was shown the memory reads whole as the erase leaves it, and comes back", async () => {
    const id = put(SAID);
    put("The ferry leaves at seven on Fridays.");
    const dream = String((await call("dream", { phase: "begin" }))["dream"]);
    await call("dream", { phase: "journal", dream, title: "A yard", text: "Lamps over a yard. Somebody needed money." });
    holdForRemoval(c.store, id);
    expect(c.store.dream(dream)!.journal).toContain("redacted");
    releaseHold(c.store, id);
    expect(c.store.dream(dream)).toMatchObject({ title: "A yard", journal: "Lamps over a yard. Somebody needed money." });
  });
});
