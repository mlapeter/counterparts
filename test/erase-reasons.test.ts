/**
 * A REASON ON ANOTHER ROW THAT QUOTES A DELETED MEMORY (2027-01-02, `src/core/store/reasons.ts`). Two memories are
 * settled, and the reason says what a third said. The third is deleted: for the 24 hours the reason is hidden, an undo
 * brings it back word for word, and the erase takes it out whole. What was decided stands. Invented words only.
 */
import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { sweepHeldRemovals } from "../src/adapters/cli/removal.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import { recordSession } from "../src/adapters/sessions.js";
import { Counterpart } from "../src/core/counterpart.js";
import { readNights } from "../src/core/store/owner-op-seam.js";
import { TAKEN_OUT, reasonsOnRows } from "../src/core/store/reasons.js";

const WORD = "quaggarine";
const SAID = `Zebulon sold the ${WORD} saddle to pay the vet.`;
const WHY = `I asked at the market: ${SAID} So ten it is.`;
const HOUR = 3_600_000;

const roots: string[] = [];
afterAll(() => {
  for (const d of roots) rmSync(d, { recursive: true, force: true });
});

type Out = Record<string, unknown>;
function open() {
  const dir = mkdtempSync(join(tmpdir(), "counterparts-reasons-"));
  roots.push(dir);
  let clock = Date.UTC(2026, 11, 1, 12);
  const c = Counterpart.open({ dir, now: () => clock, timeZone: "UTC", identity: { name: "Mike" } });
  c.store.advanceClock("2026-12-01");
  const server = new McpServer({ counterpart: c, session: "chat", scope: dir, registryDir: dir, env: {}, lifecycle: { spawner: () => ({ pid: 1 }) } });
  const call = async (name: string, args: Out): Promise<Out> => (clock += 60_000, (await server.call(name as Parameters<McpServer["call"]>[0], args)).structuredContent);
  const put = (body: string, title?: string): string => c.store.put({ type: "memory", kind: "fact", body, ...(title === undefined ? {} : { title }) });
  return { dir, c, call, put, later: (ms: number) => void (clock += ms), now: () => clock };
}
type World = ReturnType<typeof open>;
/** Deleted in a chat, or that undone. */
const remove = async (w: World, id: string, more: Out = {}): Promise<unknown> => ((await w.call("remember", { remove: { id, ...more } }))["remove"] as Out | undefined)?.["ok"];

/** Every cell of text in the store that says the word, by table and column. */
function saying(c: Counterpart): string[] {
  const db = c.store["ops"];
  const out = new Set<string>();
  for (const { name } of db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")) {
    for (const row of db.all<Out>(`SELECT * FROM "${name}"`)) for (const [k, v] of Object.entries(row)) if (typeof v === "string" && v.toLowerCase().includes(WORD)) out.add(`${name}.${k}`);
  }
  return [...out].sort();
}

/** A reason in each place one can stand, and the ids of what it stands on. */
async function reasonsEverywhere(w: World, why: string): Promise<{ id: string; pair: string; ten: string; nine: string; old: string; away: string; closed: string; open: string }> {
  const { c, call, put } = w;
  const id = put(SAID, "A sale in the square");
  const [ten, nine] = [put("The mill closes at ten on Fridays."), put("The mill closes at nine on Fridays.")];
  const settled = (await call("remember", { settle: { holds: ten, over: nine, how: "corrected", why } }))["settle"] as Out;
  expect(settled["ok"]).toBe(true);
  const old = put("The smithy is on the green.");
  c.store.supersede(old, { type: "memory", kind: "fact", body: "The smithy is by the bridge." }, why);
  const away = put("The fair is in May.");
  c.store.archive(away, why);
  c.store.setAbout(ten, "us", { by: "owner", why });
  c.store.updatePhysics(ten, { promotedIdentity: true });
  expect(c.demoteCore(ten, { reason: why, actor: "owner" }).ok).toBe(true);
  const closed = put("Ask who keeps the mill.");
  c.store.revise(closed, { meta: { unresolved: false, threadClosedBy: { reflection: "rfl_0", why } }, reason: "thread-closed" });
  const open = put("Ask whether the mill opens on Sundays.");
  c.store.revise(open, { meta: { unresolved: true }, reason: "thread-opened" });
  c.store.setMeta("open.mayBeDone", JSON.stringify({ day: 1, items: [{ id: open, why, shows: ten }] }));
  for (const reason of ["first", why]) c.revisePage(`# Who I am\n\nI keep the harbour book (${reason.slice(0, 5)}).`, { reason, by: "owner" });
  c.clearPage({ reason: why });
  return { id, pair: String(settled["pair"]), ten, nine, old, away, closed, open };
}

const WHERE = ["contradiction_settles.why", "core_events.reason", "events.payload", "memories.archived_reason", "memories.meta", "meta.value", "versions.meta", "versions.reason"];
const all = (c: Counterpart): string => JSON.stringify(["memories", "versions", "core_events", "contradiction_settles", "events"].map((t) => c.store["ops"].all(`SELECT * FROM ${t} ORDER BY rowid`)).concat([c.store["ops"].all("SELECT * FROM meta WHERE key = 'open.mayBeDone'")]));

test("the erase takes every reason that quotes it, whole, and what was decided stands", async () => {
  const w = open();
  const n = await reasonsEverywhere(w, WHY);
  expect(saying(w.c)).toEqual([...WHERE, "memories.body"].sort());
  const settle = (): Out => w.c.store.contradictionSettles({ pairId: n.pair })[0] as unknown as Out;
  const before = settle();
  const pair = JSON.stringify(w.c.store.contradiction(n.pair));
  await w.call("recall", { ids: [n.id] });
  expect(await remove(w, n.id)).toBe(true);
  w.later(25 * HOUR);
  expect(sweepHeldRemovals(w.c.store, { now: w.now() })?.erased.map((e) => e.id)).toEqual([n.id]);
  expect(w.c.store.removalRecord(n.id).at(-1)?.stage).toBe("complete");

  expect(saying(w.c)).toEqual([]);
  expect(settle()).toEqual({ ...before, why: TAKEN_OUT });
  expect(JSON.stringify(w.c.store.contradiction(n.pair))).toBe(pair);
  expect([w.c.store.row(n.nine)?.archived_reason, w.c.store.row(n.away)?.archived_reason, w.c.store.row(n.old)?.archived_reason]).toEqual(["corrected", TAKEN_OUT, TAKEN_OUT]);
  // The mark's front is what the doctor counts by.
  expect(w.c.store.coreEvents({ memoryId: n.ten }).map((e) => [e.action, e.reason])).toEqual([["demoted", TAKEN_OUT], ["about", `us (was unmarked): ${TAKEN_OUT}`]]);
  expect(w.c.store.readProse(n.closed).meta["threadClosedBy"]).toEqual({ reflection: "rfl_0", why: TAKEN_OUT });
  expect(JSON.parse(w.c.store.getMeta("open.mayBeDone") ?? "")).toEqual({ day: 1, items: [{ id: n.open, why: TAKEN_OUT, shows: n.ten }] });
  // And an undo of the settle still brings the other back.
  expect(w.c.undoContradiction({ pair: n.pair, actor: "owner" }).ok).toBe(true);
  expect(w.c.store.row(n.nine)?.archived).toBe(0);
  w.c.close();
  const files = (readdirSync(w.dir, { recursive: true }) as string[]).filter((f) => statSync(join(w.dir, f)).isFile());
  expect(files.filter((f) => readFileSync(join(w.dir, f)).toString("latin1").toLowerCase().includes(WORD))).toEqual([]);
});

test("written at the doors themselves, by a session, a reflection and the page: nothing of it is anywhere after the erase", async () => {
  const w = open();
  const { c, call, put } = w;
  for (let d = 2; d < 20; d++) c.store.advanceClock(`2026-12-${String(d).padStart(2, "0")}`);
  const day = c.store.livedDay();
  const thread = c.store.put({ type: "memory", kind: "fact", body: "Ask who keeps the mill.", meta: { unresolved: true }, physics: { birthDay: day, lastUsedDay: day } });
  for (let d = 1; d < 25; d++) c.store.advanceClock(`2027-01-${String(d).padStart(2, "0")}`);
  const id = put(SAID, "A sale in the square");
  const ids = ["ten", "nine", "six"].map((h) => put(`The mill closes at ${h} on Fridays.`)) as [string, string, string];
  const core = ["I like the boats.", "I like the gulls.", "I like the tide."].map((body) => put(body)) as [string, string, string];
  for (const x of core) c.store.updatePhysics(x, { promotedIdentity: true });
  await call("recall", { ids: [id, ...ids, ...core, thread] });
  const ok = async (args: Out): Promise<void> => {
    const out = await call("remember", args);
    expect([JSON.stringify(out).slice(0, 300), JSON.stringify(out).includes('"ok":false') || out["error"] !== undefined]).toEqual([expect.any(String), false]);
  };
  await ok({ settle: { holds: ids[0], over: ids[1], how: "corrected", why: WHY } });
  await ok({ settle: { holds: ids[0], over: ids[2], how: "changed", why: WHY } });
  await ok({ remark: { id: ids[0], about: "us", why: WHY } });
  await ok({ core: { id: core[0], decision: "keep", why: WHY } });
  await ok({ core: { id: core[1], decision: "retire", why: WHY } });
  for (const body of ["I keep the harbour book.", "I keep the harbour book, still."]) await call("self_page", { body: `# Who I am\n\n${body}`, reason: WHY });
  const begun = c.reflections.begin({ session: "night" });
  if (!begun.ok) throw new Error(begun.reason);
  const done = c.reflections.finish({
    reflection: begun.bundle.reflection,
    session: "night",
    entry: "The boats were early today.",
    closeNow: [{ id: thread, why: WHY }],
    about: [{ id: core[2], about: "us", why: WHY }],
    core: [{ id: core[2], decision: "retire", why: WHY }],
  });
  if (!done.ok) throw new Error(done.reason);
  // A page sent back as too long waits in the log for the night, with its reason.
  const long = Array.from({ length: 400 }, (_, i) => `Boat ${String(i)} came in.`).join(" ");
  expect(c.self.revisePage(`# Who I am\n\n${long} ${SAID}`, { by: "writer", reason: WHY, session: "night" }).reason).toBe("past-room");
  const held = (): number => c.store["ops"].all("SELECT 1 FROM events WHERE name = 'self.page.refused' AND instr(payload, 'Boat 7 came') > 0").length;
  expect([held(), c.self.heldPageWaiting()]).toEqual([1, true]);
  expect(saying(c)).toEqual(["contradiction_settles.why", "core_events.reason", "events.payload", "memories.body", "memories.meta", "reflections.detail", "reflections.share", "versions.meta", "versions.reason"]);
  expect(await remove(w, id)).toBe(true);
  w.later(25 * HOUR);
  expect(sweepHeldRemovals(c.store, { now: w.now() })?.erased.map((e) => e.id)).toEqual([id]);
  expect(saying(c)).toEqual([]);
  expect([held(), c.self.heldPageWaiting()]).toEqual([0, false]);
  c.close();
});

test("until the erase nothing stored changes: the reason is hidden, and an undo has it back word for word", async () => {
  const w = open();
  const n = await reasonsEverywhere(w, WHY);
  const seen = (): string => {
    const s = w.c.store.asShown();
    return JSON.stringify([s.contradictionSettles(), s.coreEvents(), s.eventLog({ limit: 1_000 }), s.getMeta("open.mayBeDone"), [n.old, n.away, n.closed, n.ten].map((id) => [s.row(id), s.read(id), s.versions(id)]), w.c.coreList(), w.c.self.pageVersions()]);
  };
  await w.call("recall", { ids: [n.id] });
  const stored = all(w.c);
  const shown = seen();
  expect(shown).toContain(WHY);
  expect(await remove(w, n.id)).toBe(true);
  expect(seen().toLowerCase()).not.toContain(WORD);
  expect(seen()).toContain(TAKEN_OUT);
  const reasons = (json: string): string => json.split(WHY).length.toString();
  expect(reasons(all(w.c))).toBe(reasons(stored));
  expect(await remove(w, n.id, { undo: true })).toBe(true);
  expect(seen().split(WHY).length).toBe(shown.split(WHY).length);
  expect(seen()).not.toContain(TAKEN_OUT);
  expect(reasons(all(w.c))).toBe(reasons(stored));
  w.c.close();
});

test("what the night is asked, in those hours: a nomination's reason is not handed to the reflection", async () => {
  const w = open();
  const { c, call, put } = w;
  const id = put(SAID, "A sale in the square");
  const ten = c.store.put({ type: "memory", kind: "fact", body: "The mill closes at ten on Fridays.", salience: { relevance: 0.6, emotional: 0.3, predictive: 0.6 } });
  recordSession(w.dir, { sessionId: "chat", scope: w.dir, phase: "start", at: w.now() });
  const begun = await call("dream", { phase: "begin" });
  const dream = String(begun["dream"]);
  expect([dream, begun["detail"] ?? null]).toEqual([expect.stringMatching(/^drm_/), null]);
  await call("dream", { phase: "journal", dream, title: "A mill", text: "The wheel turned all night." });
  c.store.appendCoreEvent({ memoryId: ten, action: "nominated", day: 1, reason: WHY, actor: "dream", dreamId: dream });
  const asked = async (): Promise<string> => JSON.stringify(await call("reflect", { phase: "begin", dream }));
  await call("recall", { ids: [id] });
  expect(await asked()).toContain("asked at the market");
  expect(await remove(w, id)).toBe(true);
  const now = await asked();
  expect(now).toContain("The wheel turned");
  expect(now).toContain(TAKEN_OUT);
  expect(now.toLowerCase()).not.toContain(WORD);
  c.close();
});

test.each([3, 0])("a phrase that three other memories have costs nobody a reason (%i have it); nor does a reason that only shares a few words", async (others) => {
  const w = open();
  const said = "We always have tea at four on the porch.";
  const id = w.put(`${said} Zebulon brought the ${WORD} cups.`);
  for (const day of ["Monday", "Tuesday", "Sunday"].slice(0, others)) w.put(`On ${day} we always have tea at four on the back porch or the lawn.`);
  const whys = ["She says we always have tea at four, so five is wrong.", "The cups are his, she told me at the door."];
  const pairs = whys.map((why, i) => {
    const [holds, over] = [w.put(`The gate is shut at ${String(6 + i)}.`), w.put(`The gate is shut at ${String(8 + i)}.`)];
    const out = w.c.settleContradiction({ holds, over, how: "corrected", why, actor: "session", actorId: "chat" });
    return out.ok ? out.pair : "";
  });
  const quoting = w.c.settleContradiction({ holds: w.put("The cups are blue."), over: w.put("The cups are red."), how: "corrected", why: `She said Zebulon brought the ${WORD} cups.`, actor: "session", actorId: "chat" });
  await w.call("recall", { ids: [id] });
  expect(await remove(w, id)).toBe(true);
  const shown = (): (string | null)[] => pairs.map((pairId) => w.c.store.asShown().contradictionSettles({ pairId })[0]?.why ?? null);
  const left = others === 3 ? whys : [TAKEN_OUT, whys[1]!];
  expect(shown()).toEqual(left);
  w.later(25 * HOUR);
  expect(sweepHeldRemovals(w.c.store, { now: w.now() })?.erased.map((e) => e.id)).toEqual([id]);
  expect(shown()).toEqual(left);
  expect(quoting.ok && w.c.store.contradictionSettles({ pairId: quoting.pair })[0]?.why).toBe(TAKEN_OUT);
  w.c.close();
});

test.each([
  ["We will see how it goes.", "I asked her twice. We will see how it goes."],
  ["Nobody knows the harbour like the old ferry pilot who lives by the mill.", "Nobody knows the harbour like the old ferry pilot who lives by the mill, so he holds."],
  ["I hate him.", "I hate him, she said."],
  ["港の鐘が鳴る", "港の鐘が鳴ると彼は言った"],
])("everybody's phrase, a whole sentence and a long one too: %s", async (said, why) => {
  for (const others of [3, 2]) {
    const w = open();
    const id = w.put(said);
    for (const day of ["Monday", "Tuesday", "Sunday"].slice(0, others)) w.put(`${said} (${day})`);
    const out = w.c.settleContradiction({ holds: w.put("The gate is shut at six."), over: w.put("The gate is shut at eight."), how: "corrected", why, actor: "session", actorId: "chat" });
    const shown = (): string | null | undefined => (out.ok ? w.c.store.asShown().contradictionSettles({ pairId: out.pair })[0]?.why : undefined);
    await w.call("recall", { ids: [id] });
    expect(await remove(w, id)).toBe(true);
    const expected = others === 3 ? why : TAKEN_OUT;
    expect([others, shown()]).toEqual([others, expected]);
    w.later(25 * HOUR);
    expect(sweepHeldRemovals(w.c.store, { now: w.now() })?.erased.map((e) => e.id)).toEqual([id]);
    expect([others, shown()]).toEqual([others, expected]);
    w.c.close();
  }
});

test("every reason is asked before the erase's write, and a code is no reason", async () => {
  const w = open();
  const n = await reasonsEverywhere(w, WHY);
  const asking = readNights(w.c.store, [n.id, n.away]);
  let step = asking.next();
  while (step.done !== true) step = asking.next();
  const whys = [...new Set(reasonsOnRows(w.c.store["ops"]).map((r) => r.why))];
  expect(whys.includes(WHY)).toBe(true);
  for (const id of [n.id, n.away]) expect(whys.filter((why) => step.value?.of.get(id)?.asked.reasons.has(why) !== true)).toEqual([]);
  expect(whys.filter((why) => /^[a-z-]+$/.test(why))).toEqual([]);
  w.c.close();
});
