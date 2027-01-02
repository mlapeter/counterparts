/**
 * A CHAPTER'S OWN FILE, ON TWO COMPUTERS (2027-01-01): a delete that arrives by sync cuts the chapters that quote the
 * memory, and the markdown copy in `journal/` with them, in the same round and with no boundary after it. And the cut
 * made here, with sync on, where the rows are kept only when the door closes. Through the memory server's own tools,
 * over one in-memory log. Invented words, fresh folders.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { journalFilesFor, renderJournalCopy } from "../src/core/self/journal-file.js";
import { settleDeletes } from "../src/core/sync/deletes.js";
import { FakeLog } from "../src/core/sync/fake-log.js";
import { computer } from "./sync-d-fixture.js";
import type { Computer } from "./sync-d-fixture.js";

const NOON = Date.UTC(2026, 11, 1, 12);
const WORD = "corvannet";
const TITLE = "Prefers corvannet varnish on the hull";
const QUOTE = "Today we settled that she prefers corvannet varnish on the hull.";
const KEPT = "Then the tide came in and we packed up.";
const LONG = "We swept the slipway and talked about the week. ".repeat(20);

let root: string;
let log: FakeLog;
let a: Computer;
let b: Computer;
let id: string;
let episode: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "counterparts-sync-j-"));
  log = new FakeLog(() => NOON);
});
afterEach(() => {
  for (const c of [a, b]) c.server.counterpart.close();
  rmSync(root, { recursive: true, force: true });
});

const text = (c: Computer): string => {
  const files = journalFilesFor(c.dir, episode);
  expect(files).toHaveLength(1);
  return readFileSync(join(c.dir, files[0]!), "utf8");
};
const boundary = (c: Computer): void => void c.server.counterpart.rebrief({ budgetBytes: 12_000, at: c.store.today() });
const same = (c: Computer): void => expect(text(c)).toBe(renderJournalCopy(c.store.readProse(episode)));

/** A memory and a chapter that quotes it, on both computers, each with the chapter's file. */
async function both(title: string): Promise<void> {
  a = await computer(root, "anvil", log, NOON);
  b = await computer(root, "birch", log, NOON);
  id = a.did(() => a.store.put({ type: "memory", kind: "fact", title: TITLE, body: "She prefers corvannet varnish on the hull, two thin coats." }));
  episode = a.did(() => a.server.counterpart.appendEpisode("sess_anvil", `${QUOTE} ${KEPT} ${LONG}`, { title }).episodeId as string);
  await a.send();
  await b.receive();
  boundary(b);
  for (const c of [a, b]) {
    expect(text(c)).toContain(QUOTE);
    same(c);
  }
}
async function removeOnA(more: Record<string, unknown>): Promise<void> {
  await a.server.call("recall", { session: "sess_anvil", ids: [id] });
  const r = await a.server.call("remember", { session: "sess_anvil", remove: { id, ...more } });
  expect(r.structuredContent["remove"]).toMatchObject({ ok: true });
}

describe("a cut that arrives by sync reaches the chapter's file with the chapter", () => {
  test("its sentences, cut at once on the other computer", async () => {
    await both("At the slipway");
    await removeOnA({ now: true });
    same(a);
    expect(text(a)).not.toContain(WORD);
    await a.send();
    await b.receive();
    expect(b.store.readProse(episode).body).not.toContain(WORD);
    expect(text(b)).not.toContain(WORD);
    expect(text(b)).toContain(KEPT);
    same(b);
  });

  test("the memory's title, at once, and an undo puts it back in both", async () => {
    await both(TITLE);
    const uncut = text(b);
    expect(uncut).toContain(`title: "${TITLE}"`);
    await removeOnA({});
    expect(text(a)).not.toContain(TITLE);
    await a.send();
    await b.receive();
    expect(b.store.row(episode)?.title ?? null).toBeNull();
    expect(text(b)).not.toContain(TITLE);
    same(b);
    await a.server.call("remember", { session: "sess_anvil", remove: { id, undo: true } });
    await a.send();
    settleDeletes(a.store);
    await a.send();
    await b.receive();
    expect(b.store.row(episode)?.title).toBe(TITLE);
    expect(text(b)).toBe(uncut);
    boundary(a);
    expect(a.store.row(episode)?.title).toBe(TITLE);
    same(a);
  });

  test("a chapter with no file yet gets none from the cut, and a cut one at the boundary", async () => {
    await both("At the slipway");
    rmSync(join(b.dir, journalFilesFor(b.dir, episode)[0]!));
    await removeOnA({ now: true });
    await a.send();
    await b.receive();
    expect(journalFilesFor(b.dir, episode)).toEqual([]);
    boundary(b);
    same(b);
    expect(text(b)).not.toContain(WORD);
  });

  test("a file left behind by a computer cut off in between: the next boundary sees to it", async () => {
    await both("At the slipway");
    const uncut = text(b);
    await removeOnA({ now: true });
    await a.send();
    await b.receive();
    writeFileSync(join(b.dir, journalFilesFor(b.dir, episode)[0]!), uncut);
    boundary(b);
    same(b);
    expect(text(b)).not.toContain(WORD);
    expect(existsSync(join(b.dir, "journal"))).toBe(true);
  });
});
