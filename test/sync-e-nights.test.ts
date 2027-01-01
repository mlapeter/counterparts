/**
 * ONE NIGHT FOR SEVERAL COMPUTERS (`core/sync/nights.ts`, builder E): on real stores, through the memory server's own
 * `dream`, `reflect` and `self_page`, real rounds (`adapters/sync/round.ts`) and the nightly run. No model: the test
 * says what a dreamer would. Invented words only. Hermetic: fresh folders per test, no network.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { SyncStopped } from "../src/adapters/sync/http-log.js";
import { syncRound } from "../src/adapters/sync/round.js";
import type { RoundReport } from "../src/adapters/sync/round.js";
import { FakeLog } from "../src/core/sync/fake-log.js";
import { nightMine } from "../src/core/sync/night-door.js";
import { CLAIM_MS } from "../src/core/sync/nights.js";
import type { AccountLog } from "../src/core/sync/log.js";
import type { AnyAction, Ref } from "../src/core/sync/types.js";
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
  // What is in use: a dream taken back leaves its own merges out of use on the computer that made them, and nowhere else.
  const holds = (c: Computer): unknown => Object.fromEntries(Object.entries(picture(c)).filter(([, m]) => (m as { out: boolean }).out === false));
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
