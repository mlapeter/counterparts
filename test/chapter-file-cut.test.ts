/**
 * A CHAPTER'S OWN FILE SAYS WHAT THE CHAPTER SAYS (2027-01-01). Deleting a memory takes its sentences, and its title, out
 * of the chapters that quote it. Until now that was done in the store alone: the chapter's markdown copy in `journal/`
 * kept the uncut text. Each way a cut is made, through its own door, and then the files an older version left behind.
 * Invented words, one temp folder a test.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { runNight } from "../src/adapters/claude-code/index.js";
import { run as cliRun } from "../src/adapters/cli/index.js";
import { ownerRemoval, sweepHeldRemovals } from "../src/adapters/cli/removal.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import { Counterpart } from "../src/core/counterpart.js";
import { journalFilesFor, renderJournalCopy, syncCutCopies } from "../src/core/self/journal-file.js";
import { MENTION_CUT_REVISE_REASON } from "../src/core/self/mentions.js";
import { REMOVAL_HOLD_MS, Store } from "../src/core/store/index.js";

const SCOPE = "/proj/boats";
const DAY_MS = 86_400_000;
const WORD = "corvannet";
const TITLE = "Prefers corvannet varnish on the hull";
const QUOTE = "Today we settled that she prefers corvannet varnish on the hull.";
const KEPT = "Then the tide came in and we packed up.";
const LONG = "We swept the slipway and talked about the week. ".repeat(20);

let root: string;
let dir: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "counterparts-chapter-file-"));
  dir = join(root, "store");
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

/** The console's `remove`, with the id typed when it asks. */
const remove = (id: string, ...flags: string[]): Promise<number> => cliRun(["remove", "--dir", dir, "--confirm", ...flags, "--", id], { io: { out: () => {}, err: () => {}, prompt: async () => id }, env: {} });
const open = (at: () => number = Date.now): Counterpart => Counterpart.open({ dir, snapshotsDir: join(root, "snaps"), now: at });
const fileOf = (episode: string): string => {
  const files = journalFilesFor(dir, episode);
  expect(files).toHaveLength(1);
  return join(dir, files[0]!);
};
const text = (episode: string): string => readFileSync(fileOf(episode), "utf8");

/** Yesterday: a memory, and a chapter that quotes it, under the memory's title or one of its own. */
function yesterday(title = "At the slipway"): { id: string; episode: string; uncut: string } {
  const c = open(() => Date.now() - DAY_MS);
  try {
    const id = c.store.put({ type: "memory", kind: "fact", title: TITLE, body: "She prefers corvannet varnish on the hull, two thin coats." });
    const episode = c.appendEpisode("s-boats", `${QUOTE} ${KEPT} ${LONG}`, { title }).episodeId as string;
    const uncut = text(episode);
    expect(uncut).toContain(QUOTE);
    return { id, episode, uncut };
  } finally {
    c.close();
  }
}

/** `thenUndo`: what to look at before the same chat takes it back. */
async function deleteInChat(id: string, more: Record<string, unknown> = {}, thenUndo?: () => void): Promise<void> {
  const c = open();
  try {
    const s = new McpServer({ counterpart: c, session: "s-chat", scope: SCOPE, registryDir: dir, env: {} });
    await s.call("recall", { session: "s-chat", ids: [id] });
    const r = await s.call("remember", { session: "s-chat", remove: { id, ...more } });
    expect(r.structuredContent["remove"]).toMatchObject({ ok: true });
    if (thenUndo === undefined) return;
    thenUndo();
    const back = await s.call("remember", { session: "s-chat", remove: { id, undo: true } });
    expect(back.structuredContent["remove"]).toMatchObject({ ok: true });
  } finally {
    c.close();
  }
}

const night = (): ReturnType<typeof runNight> =>
  runNight({
    open: () => open(),
    config: { dataDir: dir },
    run: "nrn_chapterfile",
    session: "s-night",
    scope: SCOPE,
    kind: { kind: "night" },
    seat: { name: "test", answer: async () => ({ refused: null, started: true, code: 0, timedOut: false, error: null, ms: 1 }) },
  });

/** What ends a cycle: it publishes the wake, and sees to the chapters' files. */
function boundary(): void {
  const c = open();
  c.rebrief({ budgetBytes: 12_000, at: c.store.today() });
  c.close();
}

/** The file is the chapter, word for word, and the chapter is cut. */
function same(episode: string): void {
  const c = open();
  try {
    const doc = c.store.readProse(episode);
    expect(doc.body).not.toContain(WORD);
    expect(text(episode)).toBe(renderJournalCopy(doc));
    expect(text(episode)).not.toContain(WORD);
    expect(text(episode)).toContain(KEPT);
  } finally {
    c.close();
  }
}

describe("a deleted memory's sentences leave the chapter's file with the chapter", () => {
  test("cut by the night", async () => {
    const y = yesterday();
    await deleteInChat(y.id);
    // Not yet: a delete can be undone, and the night makes the cut.
    expect(text(y.episode)).toContain(QUOTE);
    await night();
    same(y.episode);
  });

  test("cut at once, in chat", async () => {
    const y = yesterday();
    await deleteInChat(y.id, { now: true });
    same(y.episode);
  });

  test("cut at once, by the console", async () => {
    const y = yesterday();
    expect(await remove(y.id, "--now")).toBe(0);
    same(y.episode);
  });

  test("a chapter with the memory's title loses it in the file at once, and an undo puts it back in both", async () => {
    const y = yesterday(TITLE);
    expect(y.uncut).toContain(`title: "${TITLE}"`);
    await deleteInChat(y.id, {}, () => expect(text(y.episode)).not.toContain(TITLE));
    expect(text(y.episode)).toBe(y.uncut);
  });
});

describe("a file that was left behind", () => {
  test("by an older version, which cut the store alone: the next boundary sees to it, and leaves the rest alone", async () => {
    const y = yesterday();
    await deleteInChat(y.id, { now: true });
    // As the older version left it. The chapter and its versions are the same.
    writeFileSync(fileOf(y.episode), y.uncut);
    const c = open();
    const other = c.appendEpisode("s-other", `We mended the oars. ${LONG}`, { title: "Oars" }).episodeId as string;
    c.close();
    writeFileSync(fileOf(other), "a note of someone's own");
    boundary();
    same(y.episode);
    expect(text(other)).toBe("a note of someone's own");
    const after = open();
    const rows = (): number => after.store.eventLog({ name: "journal.copy.written" }).filter((e) => e.ref === y.episode).length;
    const was = rows();
    after.rebrief({ budgetBytes: 12_000, at: after.store.today() });
    expect(rows()).toBe(was);
    after.close();
  });

  test.skipIf(process.platform === "win32" || process.getuid?.() === 0)("one that could not be written is said, and written by the next boundary that can", async () => {
    const y = yesterday();
    const folder = dirname(fileOf(y.episode));
    chmodSync(folder, 0o555);
    try {
      await deleteInChat(y.id, { now: true });
      expect(text(y.episode)).toContain(QUOTE);
      const c = open();
      expect(c.store.readProse(y.episode).body).not.toContain(WORD);
      expect(c.store.eventLog({ name: "journal.copy.failed" }).map((e) => e.ref)).toEqual([y.episode]);
      c.close();
    } finally {
      chmodSync(folder, 0o755);
    }
    boundary();
    same(y.episode);
  });

  test("a chapter erased by another process while its file is being written leaves none", async () => {
    const y = yesterday();
    await deleteInChat(y.id, { now: true });
    writeFileSync(fileOf(y.episode), y.uncut);
    const c = open();
    const real = c.store.readProse.bind(c.store);
    let erased = false;
    c.store.readProse = (id) => {
      const doc = real(id);
      if (id === y.episode && !erased) {
        erased = true;
        const other = Store.open({ dir, snapshotsDir: join(root, "snaps") });
        ownerRemoval(other, { targetId: id, actor: "owner", reason: "asked", requestedAt: Date.now() });
        expect(journalFilesFor(dir, id)).toEqual([]);
        other.close();
      }
      return doc;
    };
    expect(syncCutCopies(c.store, [MENTION_CUT_REVISE_REASON]).map((r) => r.outcome)).toEqual(["removed"]);
    expect([erased, journalFilesFor(dir, y.episode)]).toEqual([true, []]);
    c.close();
  });

  test("the memory erased, and then the chapter: the files follow each, and a boundary in between brings nothing back", async () => {
    const y = yesterday();
    await deleteInChat(y.id, { now: true });
    const erase = (id: string): void => {
      const s = Store.open({ dir, snapshotsDir: join(root, "snaps") });
      sweepHeldRemovals(s, { now: Date.now() + REMOVAL_HOLD_MS + 60_000 });
      if (s.row(id)!.body !== "") ownerRemoval(s, { targetId: id, actor: "owner", reason: "asked", requestedAt: Date.now() });
      expect(s.removalRecord(id).at(-1)!.stage).toBe("complete");
      s.close();
    };
    erase(y.id);
    writeFileSync(fileOf(y.episode), y.uncut);
    // Still found once the memory itself is gone for good.
    boundary();
    same(y.episode);
    erase(y.episode);
    boundary();
    expect(journalFilesFor(dir, y.episode)).toEqual([]);
  });

  test("a deleted chapter's file is not written again", async () => {
    const y = yesterday();
    await deleteInChat(y.id, { now: true });
    expect(await remove(y.episode)).toBe(0);
    boundary();
    expect(journalFilesFor(dir, y.episode)).toEqual([]);
    expect(existsSync(join(dir, "journal"))).toBe(true);
  });
});
