/**
 * ONE NIGHT FOR SEVERAL COMPUTERS (`core/sync/nights.ts`, builder E): on real stores, through the memory server's own
 * `dream`, `reflect` and `self_page`, real rounds (`adapters/sync/round.ts`) and the nightly run. No model: the test
 * says what a dreamer would. Invented words only. Hermetic: fresh folders per test, no network.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { runOnce } from "../src/adapters/claude-code/bin/runner.js";
import { runNight } from "../src/adapters/claude-code/night-run.js";
import type { NightAnswer } from "../src/adapters/claude-code/night-run.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import { SyncStopped } from "../src/adapters/sync/http-log.js";
import { NO_FOLDER_SETTINGS } from "../src/adapters/scopes.js";
import { syncRound, turnOn } from "../src/adapters/sync/round.js";
import type { RoundReport } from "../src/adapters/sync/round.js";
import { Counterpart } from "../src/core/counterpart.js";
import type { Seat, SeatAct } from "../src/core/counterpart.js";
import { NIGHT_RUN_KEY } from "../src/core/dream/index.js";
import type { NightRun } from "../src/core/dream/index.js";
import { openCloseSweep } from "../src/core/open-close.js";
import { setCardsWriting } from "../src/core/person-card.js";
import { runDedup } from "../src/core/sleep/dedup.js";
import { FakeLog } from "../src/core/sync/fake-log.js";
import { goAlone, mayDream, nightMine } from "../src/core/sync/night-door.js";
import { deleteNews, likeWords } from "../src/core/sync/deletes.js";
import { likeList } from "../src/core/removal-hold.js";
import { pagesApart } from "../src/core/sync/page.js";
import { CLAIM_MS } from "../src/core/sync/nights.js";
import type { AccountLog } from "../src/core/sync/log.js";
import { applyIncoming } from "../src/core/sync/apply.js";
import type { Action, AnyAction, Ref } from "../src/core/sync/types.js";
import { computer, picture } from "./sync-d-fixture.js";
import type { Computer } from "./sync-d-fixture.js";

const NOON = Date.UTC(2026, 11, 1, 12);
const MINUTE = 60_000;
const TODAY = "2026-12-01";

let root: string;
let log: FakeLog;
let open: Computer[];
/** The account's own clock. */
let clock: number;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "counterparts-sync-nights-"));
  clock = NOON;
  log = new FakeLog(() => clock);
  open = [];
});
afterEach(() => {
  for (const c of open) c.server.counterpart.close();
  rmSync(root, { recursive: true, force: true });
});

async function add(name: string, opts: { keep?: boolean } = {}): Promise<Computer> {
  const c = await computer(root, name, log, clock, opts);
  for (const d of ["2026-11-28", "2026-11-29", "2026-11-30", TODAY]) c.store.advanceClock(d);
  open.push(c);
  return c;
}
/** Time passes, for everyone and the account. */
function pass(ms: number): void {
  clock += ms;
  for (const c of open) c.now = clock;
}
const through = (l: FakeLog): AccountLog => ({
  identity: () => l.identity(),
  append: (...x) => l.append(...x),
  read: (...x) => l.read(...x),
  blank: (...x) => l.blank(...x),
  reset: (...x) => l.reset(...x),
  claimNight: (...x) => l.claimNight(...x),
  endNight: (...x) => l.endNight(...x),
});
const offline = (): AccountLog => {
  throw new SyncStopped("offline");
};
const round = async (c: Computer, l: () => AccountLog = () => through(log)): Promise<RoundReport["stopped"]> => (await syncRound(c.store, l)).stopped;
async function rounds(...cs: Computer[]): Promise<void> {
  for (const c of cs) expect(await round(c)).toBeNull();
}
const sc = (r: { structuredContent?: Record<string, unknown> }): Record<string, unknown> => r.structuredContent ?? {};
const dream = async (c: Computer, args: Record<string, unknown>): Promise<Record<string, unknown>> => sc(await c.server.call("dream", args));
const begin = (c: Computer): Promise<Record<string, unknown>> => dream(c, { phase: "begin" });
const logged = async (): Promise<AnyAction[]> => {
  const page = await log.read((await log.identity()).log, 0, 1_000);
  if (!page.ok) throw new Error(page.reason);
  return page.entries.map((e) => e.action as AnyAction);
};
const same = (...cs: Computer[]): void => {
  // `Me`, the subject of my own beliefs, is each store's own. What is in use: a dream taken back leaves its own merges out of use on the computer that made them, and nowhere else.
  const holds = (c: Computer): unknown => Object.fromEntries(Object.entries(picture(c)).filter(([, m]) => (m as { out: boolean }).out === false && (m as { subjectKind?: string }).subjectKind !== "self"));
  for (const c of cs.slice(1)) expect({ who: c.name, holds: holds(c) }).toEqual({ who: c.name, holds: holds(cs[0]!) });
};

const TWICE = ["The kiln must cool two hours before anyone opens it.", "Nobody opens the kiln until it has cooled for two hours."] as const;
const ONE = "The kiln cools for two hours before anyone opens it.";
/** Four memories on `a`, known to the others. */
async function lived(a: Computer, ...others: Computer[]): Promise<{ one: Ref; two: Ref; tide: Ref; glaze: Ref }> {
  const save = async (text: string): Promise<Ref> => String((await a.remember({ text }))["id"]);
  const ids = { one: await save(TWICE[0]), two: await save(TWICE[1]), tide: await save("The tide table hangs by the back door."), glaze: await save("The blue glaze is kept under the stairs.") };
  await rounds(a, ...others);
  return ids;
}
/** Ask for the night, hear, and begin it. */
async function given(c: Computer): Promise<string> {
  await begin(c);
  await rounds(c);
  const out = await begin(c);
  if (typeof out["dream"] !== "string") throw new Error(JSON.stringify(out));
  return out["dream"];
}
const merge = (c: Computer, d: string, ids: { one: Ref; two: Ref }): Promise<Record<string, unknown>> => dream(c, { phase: "propose", dream: d, changes: [{ action: "merge", ids: [ids.one, ids.two], text: ONE }] });
const journal = (c: Computer, d: string, text = "I walked through a cooling kiln, and the two warnings were one."): Promise<Record<string, unknown>> => dream(c, { phase: "journal", dream: d, title: "The kiln", text });
/** The memories in use that say the merged sentence. */
const merged = (c: Computer): Ref[] => c.store.list({ type: "memory" }).filter((id) => c.store.row(id)?.archived === 0 && c.store.readProse(id)?.body === ONE);
/** Labelled earlier, under the merged one that stands for it. */
const out = (c: Computer, id: Ref): boolean => (c.store.contradictionsOf([id]).get(id) ?? []).some((p) => p.state === "settled" && p.over === id);

describe("one claim for a night", () => {
  test("a dream waits for the night, is told of whole, and the other computer has all of it and dreams nothing", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const ids = await lived(a, b);
    expect(await begin(a)).toMatchObject({ reason: "not-claimed" });
    await rounds(a);
    const d = String((await begin(a))["dream"]);
    await merge(a, d, ids);
    // Half a night is nobody else's business.
    await rounds(a, b);
    expect(out(b, ids.one)).toBe(false);
    expect((await logged()).some((x) => x.night !== undefined)).toBe(false);
    await begin(b);
    await rounds(b);
    expect((await begin(b))["reason"]).toBe("elsewhere");

    await journal(a, d);
    await rounds(a, b);
    expect(nightMine(a.store)).toBeNull();
    expect(merged(b)).toEqual(merged(a));
    expect(merged(b)).toHaveLength(1);
    expect(out(b, ids.one) && out(b, ids.two)).toBe(true);
    expect(b.store.dream(d)).toMatchObject({ state: "journaled", title: "The kiln", date: TODAY, started_at: a.store.dream(d)!.started_at, finished_at: a.store.dream(d)!.finished_at });
    same(a, b);
    for (const c of [a, b]) {
      c.server.counterpart.dreams.setSetting("auto", { by: "owner" });
      expect(c.server.counterpart.dreams.status(TODAY).due).toBe(false);
    }
    expect(b.server.counterpart.dreams.status(TODAY).reason).toBe("elsewhere");
    expect((await begin(b))["reason"]).toMatch(/elsewhere|dreamed-today/);
  });

  test("asked for on both at once: the first to reach the account has it", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    await lived(a, b);
    for (const c of [a, b]) expect((await begin(c))["reason"]).toBe("not-claimed");
    await rounds(b, a);
    expect((await begin(a))["reason"]).toBe("elsewhere");
    expect(typeof (await begin(b))["dream"]).toBe("string");
  });

  test("a computer is given the night only once it has read everything", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    await lived(a, b);
    await begin(b);
    // Something comes in between b's reading and its asking.
    const late = through(log);
    let once = true;
    const racing: AccountLog = {
      ...late,
      claimNight: async (...x) => {
        if (once) {
          once = false;
          await a.remember({ text: "The spare oars are in the loft." });
          await round(a);
        }
        return log.claimNight(...x);
      },
    };
    expect(await round(b, () => racing)).toBeNull();
    expect(nightMine(b.store)).not.toBeNull();
    const shown = JSON.stringify(await begin(b));
    expect(shown).toContain("spare oars");
  });
});

describe("a claimer that stops", () => {
  test("dies half-way: another takes the night over, and what the first had done is nowhere twice", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const ids = await lived(a, b);
    await merge(a, await given(a), ids);
    const theirs = merged(a);
    expect(theirs).toHaveLength(1);

    pass(CLAIM_MS + MINUTE);
    const d = await given(b);
    await merge(b, d, ids);
    await journal(b, d);
    await rounds(b);

    // The first one comes back.
    await rounds(a, b, a);
    for (const c of [a, b]) {
      expect(merged(c)).toEqual(merged(b));
      expect(merged(c)).toHaveLength(1);
      expect(merged(c)).not.toEqual(theirs);
    }
    expect(a.store.dream(d)?.state).toBe("journaled");
    expect(out(a, ids.one) && out(a, ids.two)).toBe(true);
    expect((await logged()).filter((x) => x.kind === "night")).toHaveLength(1);
  });

  test("a laptop that slept a while keeps its night; one that slept past its claim keeps it too, if nobody took it", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const ids = await lived(a, b);
    const d = await given(a);
    pass(20 * MINUTE);
    await rounds(a);
    pass(40 * MINUTE);
    await rounds(a);
    expect(nightMine(a.store)).not.toBeNull();
    pass(CLAIM_MS + 20 * MINUTE);
    await merge(a, d, ids);
    await journal(a, d);
    await rounds(a, b);
    expect(merged(b)).toHaveLength(1);
    expect(b.store.dream(d)?.state).toBe("journaled");
  });

  test("one that slept through its claim, and finished its dream before it heard: its dream is taken back, and the other's stands", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const ids = await lived(a, b);
    const mine = await given(a);
    await merge(a, mine, ids);
    pass(CLAIM_MS + MINUTE);
    const d = await given(b);
    await merge(b, d, ids);
    await journal(b, d);
    await rounds(b);
    // It wakes, and writes its dream down with no word from the account yet.
    await journal(a, mine);
    await rounds(a, b);
    expect(a.store.dream(mine)?.state).toBe("undone");
    expect(b.store.dream(mine)).toBeUndefined();
    expect(merged(a)).toEqual(merged(b));
    expect(merged(a)).toHaveLength(1);
    // Nor can what was still running go on with it.
    expect((await dream(a, { phase: "propose", dream: mine, changes: [{ action: "link", a: ids.tide, b: ids.glaze }] }))["reason"]).toBeDefined();
    same(a, b);
  });

  test("what hangs on a night that is still held waits with it, and stands by itself once that dream is taken back", async () => {
    const [a, b, c] = [await add("laptop"), await add("desk"), await add("attic")];
    const ids = await lived(a, b, c);
    const mine = await given(a);
    await merge(a, mine, ids);
    await journal(a, mine);
    const call = async (args: Record<string, unknown>): Promise<Record<string, unknown>> => sc(await a.server.call("reflect", args));
    const r = await call({ phase: "begin", dream: mine });
    await call({ phase: "finish", reflection: r["reflection"], entry: "The tide table and the kiln, both about waiting.", cites: [ids.tide], share: null });
    const reflection = String(r["reflection"]);
    expect(a.store.reflection(reflection)?.dream_id).toBe(mine);
    // And what was felt about the memory it merged, which nobody else will ever have.
    a.did(() => a.store.addFeelings(merged(a)[0]!, [{ whose: "owner", core: "calm", emotion: "content", strength: 0.5, carriedBy: "it was a good night" }]));
    expect(a.store.syncRead((t) => t.allUnsent().map((r) => r.kind))).toContain("mark.feelings");
    // Its claim runs out, and so does that of the next, which has dreamed and not told it yet. There is something this one
    // hasn't read: it isn't given the night again in this round.
    pass(CLAIM_MS + MINUTE);
    const d = await given(b);
    await journal(b, d);
    pass(CLAIM_MS + MINUTE);
    await c.remember({ text: "The harbour bell rings twice when the fog comes in." });
    await rounds(c, a);
    expect((await logged()).map((x) => x.kind).filter((k) => k === "night" || k === "reflection")).toEqual([]);
    await rounds(b, a, b, c, a);
    expect([a.store.dream(mine)?.state, b.store.dream(mine)]).toEqual(["undone", undefined]);
    for (const x of [a, b, c]) expect([x.name, x.store.reflection(reflection)?.entry, x.store.syncRead((t) => [t.waiting().length + t.aside().length, t.allUnsent().length])]).toEqual([x.name, "The tide table and the kiln, both about waiting.", [0, 0]]);
    same(a, b, c);
  });

  test("stops while its night is going out: nobody dreams that night again, and the rest comes when it is back", async () => {
    const [a, b, c] = [await add("laptop"), await add("desk"), await add("attic")];
    const ids = await lived(a, b, c);
    const mine = await given(a);
    await merge(a, mine, ids);
    await journal(a, mine);
    let n = 0;
    const cut: AccountLog = {
      ...through(log),
      append: (...x) => {
        if (++n > 1) throw new SyncStopped("offline");
        return log.append(...x);
      },
    };
    expect((await syncRound(a.store, () => cut, { batch: 1 })).stopped).toBe("offline");
    expect((await logged()).filter((x) => x.night !== undefined)).toHaveLength(1);
    pass(CLAIM_MS + MINUTE);
    await begin(b);
    await rounds(b);
    expect((await begin(b))["reason"]).toBe("elsewhere");
    await rounds(a, b, c);
    for (const x of [a, b, c]) {
      expect(merged(x)).toHaveLength(1);
      expect(out(x, ids.one) && out(x, ids.two)).toBe(true);
      expect(x.store.dream(mine)?.state).toBe("journaled");
    }
    expect(nightMine(a.store)).toBeNull();
    expect(a.store.syncRead((t) => t.db.all("SELECT 1 FROM sync_queue WHERE state = 'refused'")) ?? []).toEqual([]);
    same(a, b, c);
  });

  test("stops while its night is going out, and never comes back: the next night is another's, and it is shown all of it", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const ids = await lived(a, b);
    const mine = await given(a);
    await merge(a, mine, ids);
    await journal(a, mine);
    let n = 0;
    const cut: AccountLog = {
      ...through(log),
      append: (...x) => {
        if (++n > 1) throw new SyncStopped("offline");
        return log.append(...x);
      },
    };
    expect((await syncRound(a.store, () => cut, { batch: 1 })).stopped).toBe("offline");
    await rounds(b);
    // What had gone stands there beside the two it was made from: neither is put away for it.
    expect([out(b, ids.one), out(b, ids.two)]).toEqual([false, false]);
    pass(24 * 60 * MINUTE);
    b.store.advanceClock("2026-12-02");
    const d = await given(b);
    for (const id of Object.values(ids)) expect(b.store.dream(d)?.shown).toContain(id);
    expect(await merge(b, d, ids)).not.toMatchObject({ reason: expect.anything() });
    await journal(b, d);
    await rounds(b);
    expect([out(b, ids.one), out(b, ids.two)]).toEqual([true, true]);
    // The same sentence twice, then: the one that had come, and its own night's. Its tidying joins them, as any two alike.
    expect(merged(b)).toHaveLength(2);
    b.did(() => runDedup({ store: b.store, day: b.store.livedDay(), budget: 100, apply: true, event: () => {}, step: () => {} } as unknown as Parameters<typeof runDedup>[0]));
    expect(merged(b)).toHaveLength(1);
  });

  for (const [how, again] of [
    ["the account's log begins anew", async () => log.reset("asked")],
    ["sync is turned off and on", async (c: Computer) => {
      c.store.syncStep((t) => t.turnOff());
      pass(MINUTE);
      turnOn(c.store, (await log.identity()).log);
    }],
  ] as const) {
    test(`${how} in the middle of a dream: nothing of it leaves before it is whole, and then all of it`, async () => {
      const [a, b] = [await add("laptop"), await add("desk")];
      const ids = await lived(a, b);
      const d = await given(a);
      await merge(a, d, ids);
      const felt = await dream(a, { phase: "propose", dream: d, changes: [{ action: "feeling-now", id: ids.tide, core: "calm", emotion: "settled", strength: 0.4 }, { action: "contradiction", a: ids.tide, b: ids.glaze }] });
      expect([felt["refused"] ?? null, a.store.feelingsFor(ids.tide).length]).toEqual([null, 1]);
      await again(a);
      await rounds(a, b, a, b);
      const half = JSON.stringify((await logged()).filter((x) => x.kind !== "save" || !(ids.one === (x as unknown as Action<"save">).payload!.memory.id)));
      expect([half.includes(ONE), half.includes(d), half.includes("settled"), (await logged()).some((x) => x.kind === "flag" || x.kind === "settle")]).toEqual([false, false, false, false]);
      expect([merged(b), b.store.dream(d), b.store.feelingsFor(ids.tide)]).toEqual([[], undefined, []]);
      // What isn't the dream's went.
      for (const id of Object.values(ids)) expect((await logged()).some((x) => x.kind === "save" && (x as unknown as Action<"save">).payload!.memory.id === id)).toBe(true);

      await journal(a, d);
      await rounds(a, b, a, b);
      expect(merged(b)).toEqual(merged(a));
      expect(merged(b)).toHaveLength(1);
      expect(b.store.dream(d)?.state).toBe("journaled");
      expect(b.store.feelingsFor(ids.tide).map((f) => f.emotion)).toEqual(a.store.feelingsFor(ids.tide).map((f) => f.emotion));
      expect(b.store.feelingsFor(ids.tide)).toHaveLength(1);
      expect([out(b, ids.one), out(b, ids.two)]).toEqual([true, true]);
      expect(b.store.contradictionsOf([ids.tide]).get(ids.tide)).toHaveLength(1);
    });
  }

  test("sync is turned off and on in the middle of a dream that nobody finishes: it is taken back, and nobody hears of it", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const ids = await lived(a, b);
    const d = await given(a);
    await merge(a, d, ids);
    for (const wait of [0, 3 * 60 * MINUTE]) {
      a.store.syncStep((t) => t.turnOff());
      pass(wait);
      turnOn(a.store, (await log.identity()).log);
      await rounds(a, b, a, b);
    }
    expect([a.store.dream(d)?.state, b.store.dream(d)]).toEqual(["undone", undefined]);
    expect(JSON.stringify(await logged())).not.toContain(ONE);
    same(a, b);
  });

  const DAY = 24 * 60 * MINUTE;
  for (const [asleep, ms] of [["a day", DAY + MINUTE], ["a week", 7 * DAY]] as const) test(`sync is turned off and on in the middle of a dream, and no round comes for ${asleep}: nobody hears half of it, and it is taken back`, async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const ids = await lived(a, b);
    const d = await given(a);
    await merge(a, d, ids);
    // The program ends right after sync was turned off: nothing else is written down.
    a.store.syncStep((t) => t.turnOff());
    pass(MINUTE);
    turnOn(a.store, (await log.identity()).log);
    pass(ms);
    await rounds(a, b, a, b);
    expect(JSON.stringify(await logged())).not.toContain(ONE);
    expect([a.store.dream(d)?.state, b.store.dream(d), merged(a), merged(b)]).toEqual(["undone", undefined, [], []]);
    same(a, b);
  });

  test("off for a week in the middle of a dream, on again, and no round for a day more", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const ids = await lived(a, b);
    const d = await given(a);
    await merge(a, d, ids);
    a.store.syncStep((t) => t.turnOff());
    pass(7 * DAY);
    turnOn(a.store, (await log.identity()).log);
    pass(2 * DAY);
    await rounds(a, b, a, b);
    expect(JSON.stringify(await logged())).not.toContain(ONE);
    expect([a.store.dream(d)?.state, merged(a), merged(b)]).toEqual(["undone", [], []]);
    same(a, b);
  });

  for (const run of [false, true]) test(`a dream nobody finished before sync was ever on stays as it is, and what it did is told${run ? ", also with a nightly run going as sync is turned on" : ""}`, async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const { log: id } = await log.identity();
    a.store.syncStep((t) => t.turnOff());
    const save = async (text: string): Promise<Ref> => String((await a.remember({ text }))["id"]);
    const ids = { one: await save(TWICE[0]), two: await save(TWICE[1]) };
    const d = String((await begin(a))["dream"]);
    await merge(a, d, ids);
    expect([a.store.dream(d)?.state, merged(a).length]).toEqual(["begun", 1]);
    pass(3 * DAY);
    if (run) a.store.setMeta(NIGHT_RUN_KEY, JSON.stringify({ run: "nrn_invented", date: TODAY, state: "started", kind: "night", session: "s-night", startedAt: clock, endedAt: null, reason: null }));
    turnOn(a.store, id);
    await rounds(a, b);
    pass(DAY);
    await rounds(a, b, a, b);
    expect([a.store.dream(d)?.state, merged(a).length]).toEqual(["begun", 1]);
    expect(merged(b)).toEqual(merged(a));
  });

  for (const moved of [false, true]) test(`what the person changed while sync was off stays when that dream is taken back${moved ? ", what it had merged included" : ""}`, async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const ids = await lived(a, b);
    const d = await given(a);
    await merge(a, d, ids);
    await dream(a, { phase: "propose", dream: d, changes: [{ action: "feeling-now", id: ids.tide, core: "calm", emotion: "settled", strength: 0.4 }, { action: "contradiction", a: ids.tide, b: ids.glaze }] });
    const [its] = merged(a) as [Ref];
    await rounds(a);
    a.store.syncStep((t) => t.turnOff());
    pass(MINUTE);
    const chat = async (args: Record<string, unknown>): Promise<Record<string, unknown>> => sc(await a.server.call("remember", args));
    await a.server.call("recall", { ids: [its, ...Object.values(ids)] });
    await chat({ text: "The tide table hangs by the front door now.", updates: ids.tide });
    await chat({ feelingsNow: [{ id: ids.two, core: "uneasy", emotion: "wary", strength: 0.6 }] });
    await chat({ text: "The new lining was fired on Sunday." });
    if (moved) await chat({ text: "The kiln cools for three hours now, since the new lining.", updates: its });
    pass(3 * 60 * MINUTE);
    turnOn(a.store, (await log.identity()).log);
    await rounds(a, b, a, b);
    expect(a.store.dream(d)?.state).toBe("undone");
    for (const c of [a, b]) {
      const says = c.store.list({ type: "memory" }).filter((id) => c.store.row(id)?.archived === 0).map((id) => c.store.row(id)?.body);
      // What a merge became in the person's hands stays with what it was made from; otherwise it is gone, and those stand by themselves.
      expect([c.name, [...says].sort()]).toEqual([c.name, [...TWICE, "The tide table hangs by the back door.", "The blue glaze is kept under the stairs.", "The tide table hangs by the front door now.", "The new lining was fired on Sunday.", ...(moved ? [ONE, "The kiln cools for three hours now, since the new lining."] : [])].sort()]);
      expect(c.store.feelingsFor(ids.two).map((f) => f.emotion)).toEqual(["wary"]);
      expect(c.store.feelingsFor(ids.tide)).toEqual([]);
      expect([out(c, ids.one), out(c, ids.tide), c.store.physicsOf(ids.tide)?.fade, c.store.physicsOf(ids.one)?.fade]).toEqual([moved, true, 0.5, moved ? 0.5 : 1]);
    }
    same(a, b);
  });

  test("rows read again after another computer has taken the night: what was dreamed here is taken back, and never told", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const ids = await lived(a, b);
    const mine = await given(a);
    await merge(a, mine, ids);
    await journal(a, mine);
    pass(CLAIM_MS + MINUTE);
    const d = await given(b);
    await dream(b, { phase: "propose", dream: d, changes: [{ action: "merge", ids: [ids.one, ids.two], text: "Two hours to cool, and only then is the kiln opened." }] });
    await journal(b, d);
    await rounds(b);
    await log.reset("asked");
    await rounds(a, b, a, b);
    expect(a.store.dream(mine)?.state).toBe("undone");
    expect(JSON.stringify(await logged())).not.toContain(ONE);
    expect([merged(a), merged(b), b.store.dream(mine)]).toEqual([[], [], undefined]);
  });

  test("a night whose folder settings couldn't be read until its claim had run out is asked for again before it goes", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const ids = await lived(a, b);
    const mine = await given(a);
    a.store.fenceWith(() => null);
    await merge(a, mine, ids);
    await journal(a, mine);
    await rounds(a, b);
    expect((await logged()).some((x) => x.night !== undefined || x.kind === "night")).toBe(false);
    pass(CLAIM_MS + MINUTE);
    await begin(b);
    await rounds(b);
    const d = String((await begin(b))["dream"]);
    await dream(b, { phase: "propose", dream: d, changes: [{ action: "merge", ids: [ids.one, ids.two], text: "Two hours to cool, and only then is the kiln opened." }] });
    await journal(b, d);
    await rounds(b);
    a.store.fenceWith(() => false);
    await rounds(a, b, a, b);
    pass(CLAIM_MS + MINUTE);
    await rounds(a, b, a, b);
    // The night is the desk's, and the laptop's is gone from both.
    expect((await logged()).filter((x) => x.kind === "night")).toHaveLength(1);
    expect([merged(a), merged(b)]).toEqual([[], []]);
    expect([a, b].map((c) => [c.store.dream(mine)?.state ?? null, c.store.dream(d)?.state])).toEqual([["undone", "journaled"], [null, "journaled"]]);
  });

  test("a night nobody here is dreaming any more is given back, and another has it", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const ids = await lived(a, b);
    await merge(a, await given(a), ids);
    for (let i = 0; i < 12 && nightMine(a.store) !== null; i += 1) {
      pass(11 * MINUTE);
      await rounds(a);
    }
    expect(nightMine(a.store)).toBeNull();
    expect(out(a, ids.one)).toBe(false);
    await given(b);
  });

  test("a batch that was sent twice, and read twice, adds nothing", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const ids = await lived(a, b);
    const d = await given(a);
    await merge(a, d, ids);
    await journal(a, d);
    let lost = true;
    const drops: AccountLog = {
      ...through(log),
      append: async (...x) => {
        const r = await log.append(...x);
        if (lost) {
          lost = false;
          throw new SyncStopped("offline");
        }
        return r;
      },
    };
    expect(await round(a, () => drops)).toBe("offline");
    const before = (await logged()).length;
    await rounds(a, b);
    expect((await logged()).filter((x) => x.night !== undefined).length).toBeGreaterThan(0);
    expect((await logged()).slice(0, before).map((x) => x.id)).toEqual([...new Set((await logged()).slice(0, before).map((x) => x.id))]);
    expect(merged(b)).toHaveLength(1);
    expect(nightMine(a.store)).toBeNull();
    same(a, b);
  });
});

describe("taking a night back", () => {
  test("on the computer that dreamed it, everywhere; on another, it says where", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const ids = await lived(a, b);
    const d = await given(a);
    await merge(a, d, ids);
    await journal(a, d);
    await rounds(a, b);
    expect(out(b, ids.one)).toBe(true);
    const no = await dream(b, { phase: "undo", dream: d });
    expect(no["reason"]).toBe("dreamed-elsewhere");
    expect(JSON.stringify(no)).toContain("another computer");
    expect((await dream(a, { phase: "undo", dream: d }))["said"]).toContain("Undone");
    await rounds(a, b);
    for (const c of [a, b]) {
      expect(c.store.dream(d)?.state).toBe("undone");
      expect(merged(c)).toEqual([]);
      expect(out(c, ids.one) || out(c, ids.two)).toBe(false);
    }
    same(a, b);
  });

  test("before it went out: the others never hear of it, and the night is had", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const ids = await lived(a, b);
    const d = await given(a);
    await merge(a, d, ids);
    await journal(a, d);
    await dream(a, { phase: "undo", dream: d });
    await rounds(a, b);
    expect(b.store.dream(d)).toBeUndefined();
    expect(out(b, ids.one)).toBe(false);
    expect((await logged()).some((x) => x.kind === "night" || x.kind === "night.undone")).toBe(false);
    await begin(b);
    await rounds(b);
    expect((await begin(b))["reason"]).toBe("elsewhere");
  });
});

describe("a night taken back, and some of it is late", () => {
  const kind = (k: string) => (x: AnyAction): boolean => x.kind === k;
  const savesOf = (id: Ref) => (x: AnyAction): boolean => x.kind === "save" && (x as Action<"save">).payload?.memory.id === id;
  const isDreamt = (x: AnyAction): boolean => x.kind === "mark.feelings" && JSON.stringify(x.payload).includes('"source":"dream"');
  for (const [name, late] of [
    ["in the order it was done", []],
    ["a memory it felt something about comes after the undo", ["tide"]],
    ["the memory first, then the undo, then the feeling and the question", ["dreamt"]],
    ["the undo before the night itself", ["night"]],
    ["the undo before all of it", ["night", "dreamt", "tide"]],
  ] as const) {
    test(name, async () => {
      const [a, b] = [await add("laptop"), await add("desk")];
      const ids = await lived(a);
      const d = await given(a);
      await merge(a, d, ids);
      pass(MINUTE);
      const did = await dream(a, { phase: "propose", dream: d, changes: [{ action: "feeling-now", id: ids.tide, core: "fear", emotion: "anxious", strength: 0.2, carried_by: "less now" }, { action: "contradiction", a: ids.tide, b: ids.glaze }] });
      expect(JSON.stringify(did)).not.toContain('"ok":false');
      // The person's own, on the same memory at the same time.
      a.did(() => a.store.addFeelings(ids.tide, [{ whose: "owner", core: "calm", emotion: "content", strength: 0.5, carriedBy: "said so" }]));
      await journal(a, d);
      await rounds(a);
      pass(MINUTE);
      await dream(a, { phase: "undo", dream: d });
      await rounds(a);

      const all = await logged();
      expect(all.filter(isDreamt)).toHaveLength(1);
      const last = (x: AnyAction): number => Math.max(-1, ...late.map((l, i) => ((l === "tide" && savesOf(ids.tide)(x)) || (l === "night" && kind("night")(x)) || (l === "dreamt" && (isDreamt(x) || kind("flag")(x))) ? i : -1)));
      const order = [...all].sort((x, y) => last(x) - last(y));
      const r = applyIncoming(b.store, { ok: true, log: (await log.identity()).log, after: 0, through: order.length, more: false, head: order.length, entries: order.map((action, i) => ({ seq: i + 1, receivedAt: clock, action })) });
      expect(r.ok).toBe(true);
      for (const c of [a, b]) {
        expect([c.name, c.store.dream(d)?.state, c.store.feelingsFor(ids.tide).map((f) => f.emotion), c.store.contradictions({ state: "unsettled" }).length, merged(c)]).toEqual([c.name, "undone", ["content"], 0, []]);
        expect(out(c, ids.one) || out(c, ids.two)).toBe(false);
      }
      expect(b.store.syncRead((t) => [t.waiting().length, t.aside().length])).toEqual([0, 0]);
      if (late.length > 0 && !(late as readonly string[]).includes("night")) {
        const felt = all.find(isDreamt)!.id;
        expect(b.store.syncRead((t) => t.db.get<{ outcome: string }>("SELECT outcome FROM sync_applied WHERE action_id = ?", felt)?.outcome)).toBe("taken-back");
      }
    });
  }
});

test("sync turned off in the middle of a night: the dream goes on here, and is there for the others when it is on again", async () => {
  const [a, b] = [await add("laptop"), await add("desk")];
  const ids = await lived(a, b);
  const d = await given(a);
  await merge(a, d, ids);
  a.store.syncStep((t) => t.turnOff());
  await journal(a, d);
  expect(a.store.dream(d)?.state).toBe("journaled");
  turnOn(a.store, (await log.identity()).log);
  for (let i = 0; i < 4; i += 1) {
    await rounds(a, b);
    pass(11 * MINUTE);
  }
  expect(a.store.dream(d)?.state).toBe("journaled");
  for (const c of [a, b]) expect(merged(c)).toHaveLength(1);
  expect(b.store.dream(d)?.state).toBe("journaled");
  same(a, b);
});

test("with sync off a night begins at once, and nothing is noted", async () => {
  const a = await add("alone", { keep: true });
  const ids: Ref[] = [];
  for (const text of TWICE) ids.push(String((await a.remember({ text }))["id"]));
  const d = String((await begin(a))["dream"]);
  expect(d).toMatch(/^drm_/);
  await merge(a, d, { one: ids[0]!, two: ids[1]! });
  await journal(a, d);
  expect(merged(a)).toHaveLength(1);
  expect((await dream(a, { phase: "undo", dream: d }))["said"]).toContain("Undone");
  expect(merged(a)).toEqual([]);
  expect(a.store.syncRead((t) => t.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM sync_queue")?.n ?? 0) ?? 0).toBe(0);
  expect(await round(a, offline)).toBe("off");
});

// ── the nightly run itself (`claude-code/night-run.ts`), with what its children would do said here ──

type Call = (tool: string, args: Record<string, unknown>) => Promise<Record<string, unknown>>;
type Acts = Partial<Record<SeatAct, (call: Call) => Promise<void>>>;
interface Ran {
  readonly run: NightRun;
  readonly asked: SeatAct[];
}
/** `l` null: signed out. */
async function nightly(c: Computer, acts: Acts, l: (() => AccountLog) | null = () => through(log)): Promise<Ran> {
  const asked: SeatAct[] = [];
  const opened = (): Counterpart => {
    const own = Counterpart.open({ dir: c.dir, snapshotsDir: join(root, "snaps"), now: () => c.now, budgetBytes: 9_000, timeZone: "UTC" });
    // As the nightly run's own opener gives them (`night-run.ts`): with none, everything waits.
    own.store.fenceWith(NO_FOLDER_SETTINGS);
    return own;
  };
  const seat: Seat<NightAnswer> = {
    name: "test",
    async answer(ask) {
      asked.push(ask.act);
      const own = opened();
      try {
        const server = new McpServer({ counterpart: own, session: ask.session, scope: ask.scope, registryDir: c.dir, env: { COUNTERPARTS_NIGHT_CHILD: ask.act, COUNTERPARTS_NIGHT_RUN: ask.run } });
        await acts[ask.act]?.(async (tool, args) => sc(await server.call(tool, { session: ask.session, ...args })));
      } finally {
        own.close();
      }
      return { refused: null, started: true, code: 0, timedOut: false, error: null, ms: 1 };
    },
  };
  const run = await runNight({
    open: opened,
    config: { dataDir: c.dir, injectionBudgetBytes: 9_000 },
    run: `nrn_${c.name}_${String(clock)}`,
    session: `s-night-${c.name}`,
    scope: `/work/${c.name}`,
    kind: { kind: "night" },
    seat,
    now: () => c.now,
    round: async (own) => (l === null ? "signed-out" : (await syncRound(own.store, l)).stopped),
    wait: async () => undefined,
  });
  return { run, asked };
}
const dreams = (ids: { one: Ref; two: Ref }): Acts => ({
  dream: async (call) => {
    const d = (await call("dream", { phase: "begin" }))["dream"];
    await call("dream", { phase: "propose", dream: d, changes: [{ action: "merge", ids: [ids.one, ids.two], text: ONE }] });
    await call("dream", { phase: "journal", dream: d, title: "The kiln", text: "The two warnings were one." });
  },
});
const reflects: Acts = {
  reflection: async (call) => {
    const r = await call("reflect", { phase: "begin" });
    const seen = [...new Set(JSON.stringify(r).match(/\bm\d+\b/g) ?? [])].slice(0, 1);
    const done = await call("reflect", { phase: "finish", reflection: r["reflection"], entry: "Two warnings about one kiln: somebody must have burned a hand once.", cites: seen, share: { text: "I dreamed about the kiln.", cites: seen } });
    if (done["reason"] !== undefined) throw new Error(JSON.stringify(done));
  },
};
const quiet: Acts = {
  dream: async (call) => {
    const d = (await call("dream", { phase: "begin" }))["dream"];
    await call("dream", { phase: "journal", dream: d, text: "A quiet one." });
  },
  ...reflects,
};
/** A day later, on every computer. */
function nextDay(): void {
  pass(24 * 60 * MINUTE);
  for (const c of open) c.store.advanceClock(c.store.today());
}

describe("the nightly run", () => {
  test("whole on the computer that has the night; the other's run stops before the writer, and hears all of it", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const ids = await lived(a, b);
    nextDay();
    const one = await nightly(a, { ...dreams(ids), ...reflects });
    expect(one.run).toMatchObject({ state: "done", reason: null });
    expect(one.asked).toEqual(expect.arrayContaining(["dream", "reflection"]));
    expect(nightMine(a.store)).toBeNull();

    const two = await nightly(b, {});
    expect(two.asked.filter((x) => x !== "catch-up")).toEqual([]);
    expect(two.run.state).toBe("done");
    expect(two.run.children?.find((x) => x.child === "dream")?.skipped).toBe("elsewhere");
    expect(merged(b)).toEqual(merged(a));
    const [mine, theirs] = [a, b].map((c) => c.store.reflections({ limit: 5 })[0]);
    expect(theirs).toMatchObject({ id: mine!.id, state: "reflected", entry_id: mine!.entry_id, share: mine!.share, started_at: mine!.started_at, finished_at: mine!.finished_at });
    expect(b.store.readProse(theirs!.entry_id!)?.body).toBe(a.store.readProse(mine!.entry_id!)!.body);
    same(a, b);
  });

  test("what it has to say in the morning is said once, whichever computer says it", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const ids = await lived(a, b);
    nextDay();
    await nightly(a, { ...dreams(ids), ...reflects });
    await rounds(b);
    const share = (c: Computer): string | undefined => c.store.reflections({ limit: 1 })[0]?.share_state;
    expect([share(a), share(b)]).toEqual(["offered", "offered"]);
    const id = b.store.reflections({ limit: 1 })[0]!.id;
    expect(sc(await b.server.call("reflect", { phase: "told", reflection: id }))["reason"]).toBeUndefined();
    expect(share(b)).toBe("told");
    await rounds(b, a);
    expect(share(a)).toBe("told");
    expect(a.store.reflections({ limit: 1 })[0]?.share).toBe("I dreamed about the kiln.");
  });

  test("offline: no dream here tonight, and its row says why; the next night it can", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const ids = await lived(a, b);
    nextDay();
    const ran = await nightly(a, dreams(ids), offline);
    expect(ran.asked.filter((x) => x !== "catch-up")).toEqual([]);
    expect(ran.run.state).toBe("done");
    expect(ran.run.children?.find((x) => x.child === "dream")?.skipped).toBe("no-account");
    expect(a.store.dreams({ limit: 5 })).toEqual([]);
    nextDay();
    await a.remember({ text: "The oars need a coat of oil." });
    expect((await nightly(a, quiet)).run.state).toBe("done");
  });

  /** Nights with no account, one a day, each with something new lived: which of them dreamed. */
  async function cutOff(c: Computer, days: number, how: (() => AccountLog) | null): Promise<(string | null)[]> {
    const out: (string | null)[] = [];
    for (let i = 0; i < days; i += 1) {
      nextDay();
      await c.remember({ text: ["The oars need a coat of oil.", "The heron came back to the jetty.", "The boat shed roof leaks near the door.", "The ferry bell is rung twice in fog.", "The spare rope is coiled under the bench.", "The lamp on the pier was mended.", "The tide was the highest this year."][i]! });
      const { run } = await nightly(c, quiet, how);
      out.push(run.children?.find((x) => x.child === "dream")?.skipped ?? null);
    }
    return out;
  }
  const SKIPPED = "no-account";

  test("signed out: three nights are skipped, then this computer dreams by itself, and claims its nights again once signed in", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    await lived(a, b);
    expect(await cutOff(a, 5, null)).toEqual([SKIPPED, SKIPPED, SKIPPED, null, null]);
    expect(a.store.dreams({ limit: 9 }).map((d) => d.state)).toEqual(["journaled", "journaled"]);
    nextDay();
    await a.remember({ text: "The kettle on the stove whistles late." });
    expect((await nightly(a, quiet)).run.state).toBe("done");
    await rounds(b);
    expect((await begin(b))["reason"]).toMatch(/elsewhere|dreamed-today/);
    expect(b.store.dreams({ limit: 9 })).toHaveLength(3);
    same(a, b);
  });

  test("an account that can't be reached: three nights are skipped, then this computer dreams by itself", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    await lived(a, b);
    expect(await cutOff(a, 5, offline)).toEqual([SKIPPED, SKIPPED, SKIPPED, null, null]);
    // A dream asked for in a chat goes the same way: once the account has had its chance to answer.
    nextDay();
    await a.remember({ text: "The kettle on the stove whistles late." });
    expect((await begin(a))["reason"]).toBe("not-claimed");
    pass(6 * MINUTE);
    expect((await begin(a))["dream"]).toMatch(/^drm_/);
  });

  test("a laptop offline for a week, while the other went on: what each dreamed is on both when it is back, and only one dreams that night", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const ids = await lived(a, b);
    nextDay();
    await nightly(b, dreams(ids));
    expect(await cutOff(a, 6, offline)).toEqual([SKIPPED, SKIPPED, null, null, null, null]);
    nextDay();
    await a.remember({ text: "The kettle on the stove whistles late." });
    const back = await nightly(a, quiet);
    expect(back.run.state).toBe("done");
    expect((await nightly(b, quiet)).run.children?.find((x) => x.child === "dream")?.skipped).toBe("elsewhere");
    await rounds(a, b);
    expect(a.store.syncRead((t) => t.db.all("SELECT kind, state, reason FROM sync_queue WHERE state <> 'sent'")) ?? []).toEqual([]);
    for (const c of [a, b]) {
      expect(c.store.dreams({ limit: 20 }).filter((d) => d.state === "journaled")).toHaveLength(6);
      expect(merged(c)).toHaveLength(1);
    }
    same(a, b);
  });

  test("closed for a week and opened where there is an account: it asks first, and doesn't dream by itself", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const ids = await lived(a, b);
    for (let i = 0; i < 7; i += 1) nextDay();
    await nightly(b, dreams(ids));
    expect((await nightly(a, quiet)).run.children?.find((x) => x.child === "dream")?.skipped).toBe("elsewhere");
    same(a, b);
  });

  test("a run that slept through its claim stops when it wakes: no reflection on a dream that was taken back", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const ids = await lived(a, b);
    nextDay();
    const ran = await nightly(a, {
      dream: async (call) => {
        await dreams(ids).dream!(call);
        // The lid was shut meanwhile, and the other computer had the night.
        pass(CLAIM_MS + MINUTE);
        expect((await nightly(b, { ...dreams(ids), ...reflects })).run.state).toBe("done");
      },
      ...reflects,
    });
    expect(ran.asked).not.toContain("reflection");
    expect(ran.run.children?.find((x) => x.child === "dream")?.skipped).toBe("elsewhere");
    await rounds(a, b);
    expect(merged(a)).toEqual(merged(b));
    expect(merged(a)).toHaveLength(1);
    expect(a.store.reflections({ limit: 9 })).toHaveLength(1);
    same(a, b);
  });

  test("with sync off it runs as it did, and asks nobody", async () => {
    const a = await add("alone", { keep: true });
    const ids: Ref[] = [];
    for (const text of TWICE) ids.push(String((await a.remember({ text }))["id"]));
    nextDay();
    const ran = await nightly(a, { ...dreams({ one: ids[0]!, two: ids[1]! }), ...reflects }, () => {
      throw new Error("nobody is asked");
    });
    expect(ran.run).toMatchObject({ state: "done", reason: null });
    expect(merged(a)).toHaveLength(1);
  });
});

test("the self page written on two computers: the night's writer has both before it, and says what it changed", async () => {
  const [a, b] = [await add("laptop"), await add("desk")];
  await lived(a, b);
  const page = async (c: Computer, body: string): Promise<void> => {
    await c.server.call("self_page", {});
    expect(sc(await c.server.call("self_page", { body, reason: "kept up" }))["stored"]).toBe(true);
  };
  await page(a, "I keep the garden notes.");
  await rounds(a, b);
  pass(MINUTE);
  await page(b, "I keep the garden notes. Ines taught me to prune.");
  pass(MINUTE);
  await page(a, "I keep the garden notes. Odile likes them short.");
  await rounds(a, b, a);
  for (const c of [a, b]) expect(pagesApart(c.store)).toHaveLength(1);
  nextDay();
  let told = "";
  const BOTH = "I keep the garden notes. Odile likes them short. Ines taught me to prune.";
  const ran = await nightly(a, {
    writer: async (call) => {
      told = JSON.stringify(await call("dream", { phase: "writer" }));
      const at = await call("self_page", {});
      const done = await call("self_page", { body: BOTH, reason: "brought in what I wrote at the desk about Ines", ifVersion: at["version"] });
      if (done["stored"] !== true) throw new Error(JSON.stringify(done));
    },
    ...quiet,
  });
  expect(ran.asked).toContain("writer");
  expect(told).toContain("WRITTEN ON TWO COMPUTERS");
  expect(told).toContain("Ines taught me to prune.");
  await rounds(a, b);
  for (const c of [a, b]) {
    const self = c.server.counterpart.self;
    expect(self.page()).toMatchObject({ body: BOTH, by: "writer", reason: "brought in what I wrote at the desk about Ines" });
    expect(self.pageVersions().map((v) => v.body)).toContain("I keep the garden notes. Ines taught me to prune.");
  }
  // The next nights aren't told of it again, whichever computer has them.
  for (const c of [a, b]) {
    nextDay();
    await c.remember({ text: `The oars at the ${c.name} need a coat of oil.` });
    nextDay();
    await rounds(a, b);
    told = "";
    await nightly(c, { writer: async (call) => void (told = JSON.stringify(await call("dream", { phase: "writer" }))), ...quiet });
    expect(told).not.toBe("");
    expect(told).not.toContain("WRITTEN ON TWO COMPUTERS");
  }
});

test("cards: after nights that another computer had, this one's read everything since its own last", async () => {
  // Known before the server opens: it reads the names it looks for once.
  const first = Counterpart.open({ dir: join(root, "laptop"), now: () => clock, timeZone: "UTC" });
  first.store.put({ type: "schema", kind: "person", title: "Wennick", body: "Wennick", meta: { role: "entity", name: "Wennick", aliases: [] } });
  setCardsWriting(first.store, "on");
  first.close();
  const [a, b] = [await add("laptop"), await add("online")];
  const said = ["Wennick is my brother.", "Wennick is allergic to walnuts.", "Wennick took up the cello."];
  for (const text of said) {
    await a.remember({ text, saidBy: "owner" });
    await rounds(a, b);
    nextDay();
    // The online memory has this night, and writes no cards.
    expect((await nightly(b, quiet)).asked).not.toContain("cards");
    expect((await nightly(a, quiet)).asked.filter((x) => x !== "catch-up")).toEqual([]);
  }
  nextDay();
  let read = "";
  const ran = await nightly(a, { ...quiet, cards: async (call) => void (read = String((await call("dream", { phase: "cards" }))["read"])) });
  expect(ran.asked).toContain("cards");
  for (const text of said) expect(read).toContain(text);
});

test("an open item the night closed is closed on the other computer, and reopened there it is open on both", async () => {
  const [a, b] = [await add("laptop"), await add("desk")];
  const ready = String((await a.remember({ text: "0.3.46 ready for the owner to publish: tarball built, sheet written.", about: "work", unresolved: true }))["id"]);
  await rounds(a, b);
  pass(24 * 60 * MINUTE);
  for (const c of [a, b]) c.store.advanceClock(c.store.today());
  await a.remember({ text: "0.3.50 released to npm; the shop install updated cleanly.", about: "work", status: "done" });
  const swept = openCloseSweep(a.store, { day: a.store.livedDay(), budget: 10, apply: true });
  expect(swept.closed.map((c) => c.id)).toEqual([ready]);
  await rounds(a, b);
  const open = (c: Computer): unknown => c.store.readProse(ready).meta["unresolved"];
  expect(open(b)).toBe(false);
  pass(MINUTE);
  expect((await b.server.call("reflect", { phase: "reopen", reopen: [ready] })).isError ?? false).toBe(false);
  await rounds(b, a);
  expect([open(a), open(b)]).toEqual([true, true]);
});

describe("back after nights alone", () => {
  const MARK = "must cool two hours before";
  const SOLO = "By the old rule, the kiln must cool two hours before anyone opens it.";
  const SAYS = `I keep the garden notes. I learned that the kiln ${MARK} anyone opens it.`;
  /** Every file of a store that still holds these words, as plain bytes. */
  const holding = (c: Computer): string[] =>
    (readdirSync(c.dir, { recursive: true }) as string[]).filter((f) => statSync(join(c.dir, f)).isFile() && readFileSync(join(c.dir, f)).toString("latin1").includes(MARK)).sort();
  /** The tables of a store in which a row still says it. */
  const saying = (c: Computer): string[] =>
    c.store["ops"].all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'").map((t) => t.name).filter((t) => JSON.stringify(c.store["ops"].all(`SELECT * FROM "${t}"`)).includes(MARK)).sort();
  /** Everything can be read, and nothing can be sent. */
  const cannotSend = (): AccountLog => ({ ...through(log), append: () => { throw new SyncStopped("offline"); }, claimNight: () => { throw new SyncStopped("offline"); } });
  const worker = (c: Computer): Promise<unknown> =>
    runOnce({ config: { dataDir: c.dir, injectionBudgetBytes: 9_000, snapshots: { daily: false } }, embedder: null, build: null, date: c.store.today(), now: () => c.now } as Parameters<typeof runOnce>[0]);
  /** Four days shut with no account, and then a day and a night by itself. */
  async function alone(c: Computer, acts: Acts): Promise<void> {
    pass(3 * 24 * 60 * MINUTE);
    nextDay();
    await c.remember({ text: "The oars need a coat of oil." });
    const { run } = await nightly(c, acts, offline);
    expect([run.state, run.detail, run.children?.find((x) => x.child === "dream")?.skipped ?? null]).toEqual([expect.stringMatching(/done|partial/), null, null]);
  }
  const removes = async (c: Computer, id: Ref): Promise<void> => {
    await c.server.call("recall", { ids: [id] });
    await c.server.call("remember", { remove: { id } });
    expect(c.store.holdState(id)).not.toBeNull();
  };
  const solo = async (call: Call, d: unknown, ids: { one: Ref; two: Ref }): Promise<void> => {
    const done = await call("dream", { phase: "propose", dream: d, changes: [{ action: "merge", ids: [ids.one, ids.two], text: SOLO }] });
    if (done["refused"] !== undefined) throw new Error(JSON.stringify(done));
  };
  /** A night that says a memory again in every place a night writes. Its reflection rests on that one, or on another and only says it. */
  const repeats = (ids: { one: Ref; two: Ref; tide: Ref }, cites: "it" | "another"): Acts => ({
    dream: async (call) => {
      const d = (await call("dream", { phase: "begin" }))["dream"];
      await solo(call, d, ids);
      await call("dream", { phase: "journal", dream: d, title: "The kiln", text: `I read that the kiln ${MARK} anyone opens it, and walked on.` });
    },
    reflection: async (call) => {
      const r = await call("reflect", { phase: "begin" });
      const done = await call("reflect", { phase: "finish", reflection: r["reflection"], entry: `The kiln ${MARK} anyone opens it: I thought of that all day.`, cites: [cites === "it" ? ids.one : ids.tide], share: null });
      if (done["reason"] !== undefined) throw new Error(JSON.stringify(done));
    },
    writer: async (call) => {
      const at = await call("self_page", {});
      const done = await call("self_page", { body: SAYS, reason: `the kiln ${MARK} anyone opens it`, ifVersion: at["version"] });
      if (done["stored"] !== true) throw new Error(JSON.stringify(done));
    },
  });

  for (const cites of ["it", "another"] as const) for (const how of ["erased elsewhere meanwhile", "deleted elsewhere meanwhile", "erased elsewhere after a round that could send nothing"] as const) {
    const [erased, tried] = [how !== "deleted elsewhere meanwhile", how.endsWith("nothing")];
    test(`a memory ${how} doesn't come back through what was dreamed, thought or written from it${cites === "another" ? ", nor through a reflection that was shown it and rests on another" : ""}`, async () => {
      const [a, b] = [await add("laptop"), await add("desk")];
      const ids = await lived(a, b);
      await b.server.call("self_page", {});
      await b.server.call("self_page", { body: "I keep the garden notes.", reason: "begun" });
      await rounds(b, a);
      if (erased && !tried) await removes(b, ids.one);
      await alone(a, repeats(ids, cites));
      expect(a.store.reflections({ limit: 5 })).toHaveLength(1);
      expect(a.server.counterpart.self.page()?.body).toBe(SAYS);
      if (tried) {
        expect(await round(a, cannotSend)).toBe("offline");
        expect(a.store.syncRead((t) => t.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM sync_queue WHERE state = 'queued' AND tries > 0")?.n)).toBeGreaterThan(3);
        await removes(b, ids.one);
        pass(24 * 60 * MINUTE);
      }
      pass(12 * 60 * MINUTE);
      if (!erased) await removes(b, ids.one);
      await worker(b);
      await rounds(b);
      expect(b.store.isErased(ids.one)).toBe(erased);

      // Back: the nightly run is the first thing that reaches the account.
      pass(12 * 60 * MINUTE);
      for (const c of open) c.store.advanceClock(c.store.today());
      await a.remember({ text: "The kettle on the stove whistles late." });
      await nightly(a, quiet);
      await rounds(a, b);
      if (!erased) pass(24 * 60 * MINUTE);
      for (let i = 0; i < 2; i += 1) for (const c of [a, b]) {
        await worker(c);
        await rounds(c);
      }
      expect((await logged()).filter((x) => JSON.stringify(x).includes(MARK)).map((x) => x.kind)).toEqual(erased ? [] : ["page.write"]);
      // Still on its 24 hours when the page went out: the online memory finds that entry by the words, when it erases
      // (`hosted/test/sync-e-quoted.test.ts`), and this log has no memory beside it.
      if (erased) expect(holding(b)).toEqual([]);
      if (!erased) {
        // The night after the erase cuts the page, on whichever computer has it.
        nextDay();
        await b.remember({ text: "The heron came back to the jetty." });
        await nightly(b, quiet);
        await worker(a);
        await rounds(b, a, b);
        // Its words go once this computer has read the log after the 24 hours: the round above.
        await worker(a);
      }
      if (!erased) expect((await logged()).filter((x) => JSON.stringify(x).includes(MARK)).map((x) => x.kind)).toEqual(["page.write"]);
      // Here the page it once was stays in the page's own history, as with sync off, and the reason given for it is gone; there
      // too, where it was my page for a day.
      expect({ a: saying(a), b: saying(b) }).toEqual({ a: ["versions"], b: erased ? [] : ["versions"] });
      expect(likeList(a.store)).toEqual([]);
      for (const c of [a, b]) expect(c.server.counterpart.self.page()?.body).toBe("I keep the garden notes.");
      // What was merged with it is still there in its own words.
      for (const c of [a, b]) expect(c.store.readProse(ids.two)?.body).toBe(TWICE[1]);
      const live = (c: Computer): string[] => c.store.list({ type: "memory", archived: false }).filter((id) => !c.store.isErased(id) && !c.store.isHeld(id)).map((id) => String(c.store.readProse(id)?.body)).sort();
      expect(live(a)).toEqual(live(b));
    });
  }

  /** The laptop, back from nights alone: a memory deleted elsewhere meanwhile, and there a merge of two others that says this. */
  async function hidden(says: string, deleted: string = TWICE[0], between: (c: Computer) => Promise<void> = async () => {}): Promise<{ a: Computer; b: Computer; ids: { one: Ref; two: Ref; tide: Ref; glaze: Ref }; id: Ref }> {
    const [a, b] = [await add("laptop"), await add("desk")];
    const ids = await lived(a, b);
    if (deleted !== TWICE[0]) ids.one = String((await a.remember({ text: deleted }))["id"]);
    await rounds(a, b);
    await alone(a, {
      dream: async (call) => {
        const d = (await call("dream", { phase: "begin" }))["dream"];
        const done = await call("dream", { phase: "propose", dream: d, changes: [{ action: "merge", ids: [ids.tide, ids.glaze], text: says }] });
        if (done["refused"] !== undefined) throw new Error(JSON.stringify(done));
        await call("dream", { phase: "journal", dream: d, title: "The jetty", text: "I walked along the jetty at low water." });
      },
    });
    const id = a.store.list({ type: "memory" }).find((x) => a.store.row(x)?.body === says) as Ref;
    expect(id).toBeString();
    await between(a);
    await removes(b, ids.one);
    await rounds(b, a);
    return { a, b, ids, id };
  }
  const NEAR = "The kiln must cool two hours before anyone opens it: I thought of that all day.";
  const says = (c: Computer, text: string): number => c.store.list({ type: "memory", archived: false }).filter((x) => !c.store.isErased(x) && !c.store.isHeld(x) && c.store.row(x)?.body === text).length;
  /** Two days go by, with the nightly run on each computer. */
  async function days(n: number, ...cs: Computer[]): Promise<void> {
    for (let i = 0; i < n; i += 1) {
      pass(24 * 60 * MINUTE + MINUTE);
      for (const c of cs) {
        await worker(c);
        await rounds(c);
      }
    }
  }

  for (const late of [false, true]) test(`a night's merge, deleted and erased: what it was made from is as strong as before on every computer${late ? ", one that joined since too" : ""}`, async () => {
    const cs = [await add("laptop"), await add("desk")];
    const [a, b] = cs as [Computer, Computer];
    const ids = await lived(a, b);
    const d = await given(a);
    await merge(a, d, ids);
    await journal(a, d);
    const [its] = merged(a) as [Ref];
    await rounds(a, b);
    if (late) cs.push(await add("attic"));
    await rounds(...cs);
    const fades = (c: Computer): unknown[] => [c.name, ...[ids.one, ids.two].map((id) => c.store.physicsOf(id)?.fade)];
    for (const c of cs) expect(fades(c)).toEqual([c.name, 0.5, 0.5]);
    // Said the same way everywhere: what says the same thing again is no correction (`joined-copies.ts#SAME_SAID`).
    for (const c of cs) expect([c.name, c.store.contradictionBetween(its, ids.one)?.source]).toEqual([c.name, "dream-merge"]);
    await b.server.call("recall", { ids: [its] });
    expect(sc(await b.server.call("remember", { remove: { id: its } }))["remove"]).toMatchObject({ ok: true });
    await rounds(b, ...cs);
    await days(2, ...cs);
    for (const c of cs) expect([c.store.isErased(its), fades(c)]).toEqual([true, [c.name, 1, 1]]);
  });

  test("a night's merge of what was deleted elsewhere meanwhile isn't told as the person's own correction of it", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const ids = await lived(a, b);
    const d = await given(a);
    await b.server.call("recall", { ids: [ids.one] });
    expect(sc(await b.server.call("remember", { remove: { id: ids.one } }))["remove"]).toMatchObject({ ok: true });
    await merge(a, d, ids);
    await journal(a, d);
    await rounds(a);
    const [its] = merged(a) as [Ref];
    expect((await logged()).some((x) => x.kind === "settle")).toBe(true);
    await b.receive();
    const told = deleteNews(b.store).lines.join("\n");
    expect(b.store.row(its)).toBeDefined();
    expect(told).not.toContain("correction");
    await rounds(b, a);
    expect(deleteNews(b.store).lines.join("\n")).not.toContain("correction");
  });

  test("what a night made of it while sync was off goes with the delete, and comes back with the undo", async () => {
    for (const undone of [false, true]) {
      const [a, b] = [await add("laptop"), await add("desk")];
      const ids = await lived(a, b);
      a.store.syncStep((t) => t.turnOff());
      pass(4 * 60 * MINUTE);
      const d = (await begin(a))["dream"];
      await solo((tool, args) => a.server.call(tool, args).then(sc), d, ids);
      await journal(a, String(d), "I walked along the jetty at low water.");
      pass(4 * 60 * MINUTE);
      turnOn(a.store, (await log.identity()).log);
      expect(await round(a, cannotSend)).toBe("offline");
      const made = a.store.list({ type: "memory" }).find((x) => a.store.row(x)?.body === SOLO) as Ref;
      expect(a.store.syncRead((t) => t.db.all<{ id: string }>("SELECT action_id AS id FROM sync_queue WHERE instr(action, ?) > 0", JSON.stringify(made)))?.every((x) => x.id.startsWith("mrg_"))).toBe(true);
      await removes(b, ids.one);
      await rounds(b, a);
      expect([a.store.isHeld(made), a.store.isErased(made)]).toEqual([true, false]);
      if (undone) await b.server.call("remember", { remove: { id: ids.one, undo: true } });
      await rounds(b, a, b, a, b);
      await days(2, b, a, b);
      for (const c of [a, b]) expect([c.name, says(c, SOLO), c.store.isErased(ids.one)]).toEqual([c.name, undone ? 1 : 0, !undone]);
      expect(JSON.stringify(await logged()).includes("By the old rule")).toBe(undone);
      for (const c of open.splice(0)) c.server.counterpart.close();
      root = mkdtempSync(join(tmpdir(), "counterparts-sync-nights-"));
      log = new FakeLog(() => clock);
    }
  });

  test("my page, and the reason it was written for, don't say an erased memory to an account begun anew: not before the night cuts it, and not after", async () => {
    const a = await add("laptop");
    const ids = await lived(a);
    await a.server.call("self_page", {});
    await a.server.call("self_page", { body: "I keep the garden notes.", reason: "begun" });
    const at = sc(await a.server.call("self_page", {}));
    expect(sc(await a.server.call("self_page", { body: SAYS, reason: `the kiln ${MARK} anyone opens it`, ifVersion: at["version"] }))["stored"]).toBe(true);
    await rounds(a);
    await removes(a, ids.one);
    await days(2, a);
    expect(a.store.isErased(ids.one)).toBe(true);
    const anew = async (): Promise<string> => {
      log = new FakeLog(() => clock);
      a.store.syncStep((t) => t.turnOff());
      turnOn(a.store, (await log.identity()).log);
      await rounds(a);
      return JSON.stringify(await logged());
    };
    const before = await anew();
    expect([before.includes("I keep the garden notes."), before.includes(MARK)]).toEqual([true, false]);
    nextDay();
    await a.remember({ text: "The heron came back to the jetty." });
    await nightly(a, quiet);
    await worker(a);
    expect(a.server.counterpart.self.page()?.body).toBe("I keep the garden notes.");
    const after = await anew();
    expect([after.includes("I keep the garden notes."), after.includes(MARK)]).toEqual([true, false]);
  });

  test("hidden because alike: said once with its id, kept on the person's word, and then it is everywhere", async () => {
    const { a, b, ids, id } = await hidden(NEAR);
    expect(says(a, NEAR)).toBe(0);
    const said = JSON.stringify(await a.server.call("recall", { question: "oars" }));
    expect(said).toContain(likeWords(a.store, id, ids.one));
    expect(JSON.stringify(await a.server.call("recall", { question: "oars" }))).not.toContain(id);
    const list = sc(await a.server.call("recall", { handle: "deleted" }));
    expect(list).toMatchObject({ hiddenNotDeleted: [{ id, like: ids.one }] });
    expect(String(list["hiddenNote"])).toContain("hasn't left this computer. Ask");
    const out = sc(await a.server.call("remember", { remove: { id, undo: true } }));
    expect(JSON.stringify(out)).toContain(id);
    expect(says(a, NEAR)).toBe(1);
    await rounds(a, b);
    expect(says(b, NEAR)).toBe(1);
    // Kept is kept: the deleted one goes, and this one stays.
    await days(2, b, a, b);
    for (const c of [a, b]) expect([c.name, c.store.isErased(ids.one), says(c, NEAR), likeList(c.store)]).toEqual([c.name, true, 1, []]);
  });

  test("hidden because alike, and it was being sent when the delete came: it says so, the others hear of it where it was deleted, and let go there it goes everywhere", async () => {
    // It reaches the log, and the answer is lost.
    const lost = (): AccountLog => ({ ...through(log), append: async (...x) => { await log.append(...x); throw new SyncStopped("offline"); } });
    const { a, b, ids, id } = await hidden(NEAR, TWICE[0], async (c) => void (await round(c, lost)));
    expect([a.store.isHeld(id), says(b, NEAR)]).toEqual([true, 1]);
    const line = deleteNews(a.store).lines.find((l) => l.includes(id))!;
    expect(line).toContain("may have reached your other computers");
    expect(line).not.toContain("hasn't left this computer");
    expect(likeList(a.store)).toMatchObject([{ id, like: ids.one, maybeSent: true }]);
    await rounds(b, a, b);
    expect(deleteNews(b.store).lines.join("\n")).toContain(id);
    await b.server.call("recall", { question: "oars" });
    await b.server.call("remember", { remove: { id } });
    await rounds(b, a);
    expect([says(a, NEAR), says(b, NEAR), likeList(a.store)]).toEqual([0, 0, []]);
    await days(2, b, a, b);
    expect([a.store.isErased(id), b.store.isErased(id)]).toEqual([true, true]);
    expect(JSON.stringify(await logged())).not.toContain("I thought of that all day");
  });

  test("hidden because alike, and let go: a delete like any other, with its own 24 hours and its own undo", async () => {
    for (const undone of [true, false]) {
      const { a, b, ids, id } = await hidden(NEAR);
      pass(20 * 60 * MINUTE);
      await a.server.call("recall", { question: "oars" });
      await a.server.call("remember", { remove: { id } });
      expect([likeList(a.store), a.store.isHeld(id)]).toEqual([[], true]);
      pass(5 * 60 * MINUTE);
      await worker(b);
      await rounds(b, a);
      await worker(a);
      expect([a.store.isErased(ids.one), a.store.isErased(id)]).toEqual([true, false]);
      if (undone) await a.server.call("remember", { remove: { id, undo: true } });
      await rounds(a, b);
      await days(2, a, b);
      expect([a.store.isErased(id), says(a, NEAR), says(b, NEAR)]).toEqual(undone ? [false, 1, 1] : [true, 0, 0]);
      expect(JSON.stringify(await logged()).includes("I thought of that all day")).toBe(undone);
      for (const c of open.splice(0)) c.server.counterpart.close();
      root = mkdtempSync(join(tmpdir(), "counterparts-sync-nights-"));
      log = new FakeLog(() => clock);
    }
  });

  test("hidden because alike, and nothing is said of it: three weeks on it is still here, still hidden, and has gone nowhere", async () => {
    const { a, b, ids, id } = await hidden(NEAR);
    await days(21, b, a);
    expect([a.store.isErased(ids.one), a.store.isErased(id), a.store.isHeld(id), a.store.heldProse(id)?.body]).toEqual([true, false, true, NEAR]);
    expect([says(a, NEAR), b.store.row(id), likeList(a.store).map((l) => l.id)]).toEqual([0, undefined, [id]]);
    // Nor when the rows are read again for a log begun anew.
    log = new FakeLog(() => clock);
    for (const c of [a, b]) c.store.syncStep((t) => t.turnOff());
    for (const c of [a, b]) turnOn(c.store, (await log.identity()).log);
    await rounds(a, b, a, b);
    expect(JSON.stringify(await logged())).not.toContain("I thought of that all day");
    expect([b.store.row(id), JSON.stringify(await logged()).includes(id)]).toEqual([undefined, false]);
  });

  test("the deleted one's undo brings back what was hidden for being like it, and it travels", async () => {
    const { a, b, ids, id } = await hidden(NEAR);
    await b.server.call("remember", { remove: { id: ids.one, undo: true } });
    await rounds(b, a, b, a, b);
    for (const c of [a, b]) expect([c.name, c.store.isHeld(ids.one), c.store.isHeld(id), says(c, NEAR)]).toEqual([c.name, false, false, 1]);
  });

  test("what only shares an everyday phrase with a deleted memory is left alone, and travels", async () => {
    const other = "At the end of the day the ferry crew eats soup on the jetty.";
    const { a, b, ids } = await hidden(other, "At the end of the day the harbour office closes its shutters.", async (c) => {
      for (const t of ["the nets are counted.", "the lamps are trimmed.", "the dog is walked home."]) await c.remember({ text: `At the end of the day ${t}` });
    });
    expect([says(a, other), likeList(a.store)]).toEqual([1, []]);
    await days(2, b, a, b);
    for (const c of [a, b]) expect([c.name, c.store.isErased(ids.one), says(c, other)]).toEqual([c.name, true, 1]);
  });

  test("where nobody else says the phrase it may be a quotation: it is hidden here and asked about, never erased by itself", async () => {
    const other = "At the end of the day the ferry crew eats soup on the jetty.";
    const { a, b, id } = await hidden(other, "At the end of the day the harbour office closes its shutters.");
    expect([says(a, other), likeList(a.store).map((x) => x.id)]).toEqual([0, [id]]);
    await days(3, b, a, b);
    expect([a.store.isErased(id), says(b, other)]).toEqual([false, 0]);
  });

  test("the account is back before a night alone has begun: whoever claims it has it, and nobody dreams it twice", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    await lived(a, b);
    pass(4 * 24 * 60 * MINUTE);
    for (const c of [a, b]) c.store.advanceClock(c.store.today());
    await a.remember({ text: "The oars need a coat of oil." });
    await rounds(b);
    // Alone, as far as it knows; then its network is back, and the other has the night.
    expect(goAlone(a.store, a.store.today())).toBe(true);
    expect(mayDream(a.store, a.store.today())).toBe(true);
    await begin(b);
    await rounds(b);
    expect((await begin(b))["dream"]).toMatch(/^drm_/);
    await rounds(a);
    await begin(a);
    await rounds(a);
    expect((await begin(a))["reason"]).toBe("elsewhere");
  });

  test("both nights folded the same two away: the same on both, and no wording is lost", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const ids = await lived(a, b);
    // The laptop is shut meanwhile: no day of its own passes.
    pass(24 * 60 * MINUTE);
    b.store.advanceClock(b.store.today());
    await nightly(b, dreams(ids));
    await alone(a, { dream: async (call) => {
      const d = (await call("dream", { phase: "begin" }))["dream"];
      await solo(call, d, ids);
      await call("dream", { phase: "journal", dream: d, title: "The rule", text: "Two warnings, one rule." });
    } });
    nextDay();
    await nightly(a, quiet);
    await rounds(b, a, b);
    for (const c of [a, b]) {
      expect(out(c, ids.one) && out(c, ids.two)).toBe(true);
      const bodies = c.store.list({ type: "memory" }).map((id) => c.store.readProse(id)?.body);
      expect([...TWICE, ONE, SOLO].map((text) => bodies.filter((x) => x === text).length)).toEqual([1, 1, 1, 1]);
    }
    same(a, b);
  });

  test("my page written by both nights: the later one stands, and the other is in its history", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    await lived(a, b);
    const writes = (body: string): Acts => ({ ...quiet, writer: async (call) => {
      const at = await call("self_page", {});
      const done = await call("self_page", { body, reason: "the day", ifVersion: at["version"] });
      if (done["stored"] !== true) throw new Error(JSON.stringify(done));
    } });
    nextDay();
    await nightly(b, writes("I keep the garden notes. Ines taught me to prune."));
    await alone(a, writes("I keep the garden notes. Odile likes them short."));
    await rounds(a, b, a);
    for (const c of [a, b]) {
      const self = c.server.counterpart.self;
      expect(self.page()?.body).toBe("I keep the garden notes. Odile likes them short.");
      expect([...self.pageVersions().map((v) => v.body), ...pagesApart(c.store).map((p) => p.body)]).toContain("I keep the garden notes. Ines taught me to prune.");
    }
  });
});

describe("sync turned off and on again in the middle of a night", () => {
  for (const ends of ["finished", "never finished"] as const) {
    test(`nobody hears half of it (${ends})`, async () => {
      const [a, b] = [await add("laptop"), await add("desk")];
      const ids = await lived(a, b);
      const d = await given(a);
      await merge(a, d, ids);
      a.store.syncStep((t) => t.turnOff());
      await b.remember({ text: "The awning sticks when it rains." });
      await rounds(b);
      turnOn(a.store, (await log.identity()).log);
      await rounds(a, b);
      expect(merged(b)).toEqual([]);
      expect(out(b, ids.one)).toBe(false);
      if (ends === "finished") await journal(a, d);
      else pass(CLAIM_MS + 24 * 60 * MINUTE);
      for (let i = 0; i < 3; i += 1) {
        await rounds(a, b);
        pass(11 * MINUTE);
      }
      expect(merged(b)).toHaveLength(ends === "finished" ? 1 : 0);
      same(a, b);
    });
  }
});
