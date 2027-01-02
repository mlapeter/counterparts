/**
 * MY PAGE WHERE IT SAYS A DELETED MEMORY, WITH SYNC (builder J, 2027-01-02): read without it at once, whole after an undo,
 * and cut by the erase on every computer; the others are sent it as it is then, one page and not two written apart. Also on a computer that never had the memory, and where sync was off meanwhile. Real stores and
 * rounds; invented text; hermetic.
 */
import { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { sweepHeldRemovals } from "../src/adapters/cli/removal.js";
import { syncRound, turnOn } from "../src/adapters/sync/round.js";
import { findPageRow, readStoredPage } from "../src/core/self/page.js";
import { PAGE_CUT_BODY } from "../src/core/store/page-words.js";
import { FakeLog } from "../src/core/sync/fake-log.js";
import { pagesApart } from "../src/core/sync/page.js";
import { computer } from "./sync-d-fixture.js";
import type { Computer } from "./sync-d-fixture.js";
import type { Ref } from "../src/core/sync/types.js";

const DAY = 24 * 60 * 60 * 1000;
const TODAY = "2026-12-01";
const SECRET = "The copper lantern under the mill stairs belongs to Orsolya.";
const MARK = "copper lantern";
const PAGE = `## Core\n\nI keep the canal diary. ${SECRET} I like its slow mornings.\n\n## Lately\n\nThe ice came early this year.`;
const LEFT = "## Core\n\nI keep the canal diary. I like its slow mornings.\n\n## Lately\n\nThe ice came early this year.";

let root: string;
let log: FakeLog;
let open: Computer[];
let clock: number;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "counterparts-sync-j-page-"));
  clock = Date.UTC(2026, 11, 1, 12);
  log = new FakeLog(() => clock);
  open = [];
});
afterEach(() => {
  for (const c of open) c.server.counterpart.close();
  rmSync(root, { recursive: true, force: true });
});
async function add(name: string): Promise<Computer> {
  const c = await computer(root, name, log, clock, { keep: true });
  for (const d of ["2026-11-29", "2026-11-30", TODAY]) c.store.advanceClock(d);
  open.push(c);
  return c;
}
const on = async (c: Computer): Promise<void> => void turnOn(c.store, (await log.identity()).log);
async function rounds(...cs: Computer[]): Promise<void> {
  for (let i = 0; i < 3; i += 1) for (const c of cs) expect((await syncRound(c.store, () => log, { between: () => void sweepHeldRemovals(c.store) })).stopped).toBeNull();
}
const pass = (ms: number): void => {
  clock += ms;
  for (const c of open) c.now = clock;
};
const save = async (c: Computer, text: string): Promise<Ref> => String((await c.remember({ text }))["id"]);
const remove = async (c: Computer, id: Ref, undo = false): Promise<void> => {
  await c.server.call("recall", undo ? { handle: "deleted" } : { ids: [id] });
  await c.server.call("remember", { remove: { id, ...(undo ? { undo } : {}) } });
};
async function write(c: Computer, body: string): Promise<void> {
  const at = (await c.server.call("self_page", {})) as { version?: number; structuredContent?: { version?: number } };
  const version = at.structuredContent?.version ?? at.version;
  const out = JSON.stringify(await c.server.call("self_page", { body, reason: "amended", ...(version === undefined ? {} : { ifVersion: version }) }));
  expect(out).toContain("stored");
  expect(c.server.counterpart.self.page()?.body).toBe(body);
}
const stored = (c: Computer): string | undefined => readStoredPage(c.store)?.body;
const shown = (c: Computer): string | undefined => c.server.counterpart.self.page()?.body;
const earlier = (c: Computer): string => JSON.stringify(c.store.versions(findPageRow(c.store)!).map((v) => [v.body, v.meta]));
/** What is kept here to send, or set aside. What the account's log has is asked where there is one (`hosted/test/sync-e-quoted.test.ts`). */
const kept = (c: Computer): string => JSON.stringify(c.store["ops"].all("SELECT action FROM sync_queue UNION ALL SELECT action FROM sync_aside"));

describe("my page and a deleted memory it says, with sync", () => {
  for (const both of [true, false])
    test(`${both ? "both had the memory" : "the other never had it"}: one page everywhere, without it, and none left in the log`, async () => {
      const [a, b] = [await add("laptop"), await add("desk")];
      const id = await save(a, SECRET);
      if (!both) a.store.syncStep((t) => t.keepHere(id, "test", clock));
      await on(a);
      await on(b);
      await write(a, "I keep the canal diary.");
      await write(a, PAGE);
      await rounds(a, b);
      expect([stored(b), b.store.row(id) !== undefined]).toEqual([PAGE, both]);

      await remove(a, id);
      await rounds(a, b);
      // Hidden where it is known, and kept whole for an undo.
      expect([shown(a), stored(a), stored(b)]).toEqual([LEFT, PAGE, PAGE]);
      if (both) expect(shown(b)).toBe(LEFT);

      pass(DAY + 60_000);
      await rounds(a, b);
      expect(a.store.isErased(id)).toBe(true);
      expect([stored(a), stored(b)]).toEqual([LEFT, LEFT]);
      expect([pagesApart(a.store), pagesApart(b.store)]).toEqual([[], []]);
      expect(earlier(a)).not.toContain(MARK);
      expect(earlier(b)).not.toContain(MARK);
      expect(kept(a) + kept(b)).not.toContain(MARK);

      // And the next one written follows it.
      await write(b, `${LEFT} So did the heron.`);
      await rounds(b, a);
      expect([stored(a), pagesApart(a.store)]).toEqual([`${LEFT} So did the heron.`, []]);
    });

  test("an undo has the whole page back on both", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    await on(a);
    await on(b);
    const id = await save(a, SECRET);
    await write(a, PAGE);
    await rounds(a, b);
    await remove(a, id);
    await rounds(a, b);
    expect([shown(a), shown(b)]).toEqual([LEFT, LEFT]);
    await remove(a, id, true);
    await rounds(a, b);
    pass(2 * DAY);
    await rounds(a, b);
    expect([shown(a), shown(b), stored(a), stored(b)]).toEqual([PAGE, PAGE, PAGE, PAGE]);
  });

  test("written by a session meanwhile: what it wasn't shown goes back in, travels, and is cut with the rest", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    await on(a);
    await on(b);
    const id = await save(a, SECRET);
    await write(a, PAGE);
    await rounds(a, b);
    await remove(a, id);
    await rounds(a, b);
    await write(b, `${LEFT} So did the heron.`);
    expect(stored(b)).toBe(`${PAGE} So did the heron.`);
    await rounds(b, a);
    expect([stored(a), shown(a)]).toEqual([`${PAGE} So did the heron.`, `${LEFT} So did the heron.`]);
    pass(DAY + 60_000);
    await rounds(a, b);
    for (const x of [a, b]) expect([stored(x), pagesApart(x.store)]).toEqual([`${LEFT} So did the heron.`, []]);
    expect(kept(a) + kept(b)).not.toContain(MARK);
  });

  test("erased while sync was off: the others get the page as it is, once it is on again", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    await on(a);
    await on(b);
    const id = await save(a, SECRET);
    await write(a, PAGE);
    await rounds(a, b);
    a.store.syncStep((t) => t.turnOff());
    await remove(a, id);
    pass(DAY + 60_000);
    sweepHeldRemovals(a.store);
    expect([a.store.isErased(id), stored(a), stored(b)]).toEqual([true, LEFT, PAGE]);
    await on(a);
    await rounds(a, b);
    pass(DAY + 60_000);
    await rounds(a, b);
    for (const x of [a, b]) expect([stored(x), pagesApart(x.store)]).toEqual([LEFT, []]);
    expect(kept(a) + kept(b)).not.toContain(MARK);
  });

  test("a page that only waited to go: it goes without the words, and follows the one the others have", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    await on(a);
    await on(b);
    const id = await save(a, SECRET);
    await write(a, "I keep the canal diary.");
    await rounds(a, b);
    await remove(a, id);
    await rounds(a, b);
    // Said again by the page while the memory is on its delete, and not sent before the erase.
    a.store.door(() => a.store.revise(findPageRow(a.store)!, { body: PAGE, reason: "amended" }));
    pass(DAY + 60_000);
    sweepHeldRemovals(a.store);
    await rounds(a, b);
    for (const x of [a, b]) expect([stored(x), pagesApart(x.store)]).toEqual([LEFT, []]);
    expect(kept(a) + kept(b)).not.toContain(MARK);
  });

  const FIRST = "## Core\n\nI keep the canal diary.";
  const HERON = `${PAGE} So did the heron.`;
  /** The memory only on the laptop, and the pages that say it on both. */
  async function apart(...pages: string[]): Promise<[Computer, Computer, Ref]> {
    const [a, b] = [await add("laptop"), await add("desk")];
    const id = await save(a, SECRET);
    a.store.syncStep((t) => t.keepHere(id, "test", clock));
    await on(a);
    await on(b);
    for (const p of pages) {
      await write(a, p);
      await rounds(a, b);
    }
    expect([stored(b), b.store.row(id)]).toEqual([pages.at(-1), undefined]);
    return [a, b, id];
  }
  const said = (c: Computer): string => `${String(stored(c))} ${earlier(c)}`;

  test("the other never had it, and the computer with the words doesn't come back: the page there is an earlier one, and the cut one takes its place when it comes", async () => {
    const [a, b, id] = await apart(FIRST, PAGE, HERON);
    await remove(a, id);
    await rounds(a, b);
    expect(stored(b)).toBe(HERON);
    // The laptop is in a drawer.
    pass(DAY + 60_000);
    await rounds(b);
    pass(15 * DAY);
    await rounds(b);
    expect(stored(b)).toBe(FIRST);
    expect(said(b)).not.toContain(MARK);
    expect(b.store.eventLog({ name: "self.page.went-back" }).length).toBe(1);

    await rounds(a, b);
    for (const x of [a, b]) expect([stored(x), pagesApart(x.store)]).toEqual([`${LEFT} So did the heron.`, []]);
    expect(said(a) + said(b) + kept(a) + kept(b)).not.toContain(MARK);
    await write(b, `${LEFT} So did the heron. And the otter.`);
    await rounds(b, a);
    expect([stored(a), pagesApart(a.store)]).toEqual([`${LEFT} So did the heron. And the otter.`, []]);
  });

  test("the same with no earlier page that is clean: it says that it was cut, and an undo in time leaves it whole", async () => {
    const [a, b, id] = await apart(PAGE);
    await remove(a, id);
    await rounds(a, b);
    await remove(a, id, true);
    await rounds(a, b);
    pass(2 * DAY);
    await rounds(b, a, b);
    expect([stored(a), stored(b)]).toEqual([PAGE, PAGE]);
    await remove(a, id);
    await rounds(a, b);
    pass(16 * DAY);
    await rounds(b);
    expect(stored(b)).toBe(PAGE_CUT_BODY);
    await rounds(a, b);
    expect([stored(b), pagesApart(b.store)]).toEqual([LEFT, []]);
    expect(said(b)).not.toContain(MARK);
  });

  test("written on by the other while the delete waits: what it wrote stays, in its cut form", async () => {
    const [a, b, id] = await apart(FIRST, PAGE);
    await remove(a, id);
    await rounds(a, b);
    await write(b, HERON);
    await rounds(b, a);
    expect(stored(a)).toBe(HERON);
    pass(DAY + 60_000);
    await rounds(a, b);
    for (const x of [a, b]) expect([stored(x), pagesApart(x.store)]).toEqual([`${LEFT} So did the heron.`, []]);
    expect(said(a) + said(b) + kept(a) + kept(b)).not.toContain(MARK);
    const c = await add("attic");
    await on(c);
    await rounds(c, a, b);
    expect(stored(c)).toBe(`${LEFT} So did the heron.`);
    expect(said(c)).not.toContain(MARK);
  });

  for (const first of [0, 1])
    test(`two memories in one page, neither on the other computer, the ${first === 0 ? "first" : "second"} erased a day before the other`, async () => {
      const [a, b] = [await add("laptop"), await add("desk")];
      const OTHER = "Tobias keeps the brass sundial in the cellar at Wick.";
      const both = `${PAGE} ${OTHER} So did the heron.`;
      const ids = [await save(a, SECRET), await save(a, OTHER)];
      a.store.syncStep((t) => ids.forEach((id) => t.keepHere(id, "test", clock)));
      await on(a);
      await on(b);
      await write(a, FIRST);
      await rounds(a, b);
      await write(a, both);
      await rounds(a, b);
      expect(stored(b)).toBe(both);
      await remove(a, ids[first]!);
      await rounds(a, b);
      pass(DAY / 2);
      await remove(a, ids[1 - first]!);
      await rounds(a, b);
      pass(DAY / 2 + 60_000);
      await rounds(a, b);
      const one = first === 0 ? `${LEFT} ${OTHER} So did the heron.` : `${PAGE} So did the heron.`;
      expect([stored(a), stored(b)]).toEqual([one, one]);
      expect(said(b)).not.toContain(first === 0 ? MARK : "brass sundial");
      pass(DAY / 2);
      await rounds(a, b);
      for (const x of [a, b]) {
        expect([stored(x), pagesApart(x.store)]).toEqual([`${LEFT} So did the heron.`, []]);
        for (const w of [MARK, "brass sundial"]) expect(said(x)).not.toContain(w);
      }
    });

  test("both erased in one go: the page is the cut one, not an earlier one", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const OTHER = "Tobias keeps the brass sundial in the cellar at Wick.";
    const ids = [await save(a, SECRET), await save(a, OTHER)];
    a.store.syncStep((t) => ids.forEach((id) => t.keepHere(id, "test", clock)));
    await on(a);
    await on(b);
    await write(a, FIRST);
    await rounds(a, b);
    await write(a, `${PAGE} ${OTHER} So did the heron.`);
    await rounds(a, b);
    for (const id of ids) await remove(a, id);
    // The other hears of everything at once.
    await rounds(a);
    pass(DAY + 60_000);
    await rounds(a);
    await rounds(b);
    for (const x of [a, b]) {
      expect([stored(x), pagesApart(x.store)]).toEqual([`${LEFT} So did the heron.`, []]);
      for (const w of [MARK, "brass sundial"]) expect(said(x)).not.toContain(w);
    }
  });

  test("the word index is busy: a save with sync on waits for it once and briefly, and is found soon after", async () => {
    const a = await add("laptop");
    await on(a);
    const other = new Database(join(a.dir, "cache", "cache.sqlite"));
    other.exec("BEGIN IMMEDIATE");
    const waits: number[] = [];
    const hold = a.store["cache"].hold.bind(a.store["cache"]);
    a.store["cache"].hold = () => {
      waits.push(Number(a.store["cache"].get<{ timeout: number }>("PRAGMA busy_timeout")?.timeout));
      return hold();
    };
    const ids = a.store.door(() => ["walrusine", "okapiton", "marzipane"].map((w) => a.store.put({ type: "memory", kind: "fact", body: `The ${w} is by the gate.` })));
    expect([waits.length, (waits[0] ?? 9999) < 1000]).toEqual([1, true]);
    expect(a.store.pendingIndexIds()).toEqual(expect.arrayContaining(ids));
    other.exec("ROLLBACK");
    other.close();
    a.store["indexAgain"]();
    expect([a.store.pendingIndexIds(), a.store.search("okapiton", 5).length]).toEqual([[], 1]);
  });
});
