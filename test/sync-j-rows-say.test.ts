/**
 * WHAT AN ERASE TAKES WORDS FROM, AND SYNC'S ENTRIES (`core/sync/quoted.ts#rowsSay`, builder J): the rows are compared
 * before and after the blanking, so nobody keeps a list of what an erase clears. What can go stale is which tables are
 * read. So every table that holds text has its place here, and a new one fails this until somebody has thought about it.
 * Hermetic: a fresh folder, no network.
 */
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Store } from "../src/core/store/index.js";

/** Compared, and the text columns of each: those that aren't read hold ids, days, or names of things. */
const READ: Readonly<Record<string, string>> = {
  memories: "id type kind band archived_reason superseded_by content_hash learned_on happened_on source origin_session origin_scope origin_ref title body meta model event_date about about_by occurred_on said_by status subject_kind birth_route",
  feelings: "id memory_id whose core emotion other_word beneath_id carried_by model source recorded_later core_v10 emotion_v10",
  dreams: "id session scope date state model title journal shown",
  reflections: "id dream_id session scope date state model questions shown entry entry_id cites share share_cites share_state share_session detail",
};
/** Not compared, and why that is right. */
const NOT_READ: Readonly<Record<string, string>> = {
  ...Object.fromEntries(
    ["belief_support", "contradictions", "cue_edges", "derivations", "dream_asks", "edges", "folder_projects", "gate_session", "memory_subjects", "prospective", "recall_turns", "removal_record", "removal_tombstone", "returns", "sqlite_sequence", "wake_display"].map((t) => [t, "ids, days and fixed words"]),
  ),
  contradiction_settles: "the reason is of its two memories: their entries name both (`kinds.ts`, words), and go by that",
  core_events: "the reason is of its one memory, and goes with it",
  traits: "of their one memory, and go with it",
  versions: "an earlier wording goes with a memory's entry, which is made anew from the row; one that says it is found by its words (`noteEarlier`)",
  memory_tags: "a word or two, which an erase takes off the erased memory alone",
  tag_merges: "the same",
  dream_changes: "what a dream did, for its undo here; never sent",
  events: "what happened here, for doctor; never sent",
  meta: "this store's own notes; never sent",
};

test("every table that holds text is compared around an erase, or has a reason not to be", () => {
  const dir = mkdtempSync(join(tmpdir(), "counterparts-rows-say-"));
  const store = Store.open({ dir });
  try {
    const all = <T>(sql: string): T[] => store["ops"].all<T & Record<string, unknown>>(sql) as T[];
    const text = (table: string): string => all<{ name: string; type: string }>(`PRAGMA table_info("${table}")`).filter((c) => c.type === "" || /TEXT|CHAR|CLOB|BLOB/i.test(c.type)).map((c) => c.name).join(" ");
    const tables = all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").map((t) => t.name).filter((t) => !t.startsWith("sync_") && text(t) !== "");
    // A new one: can an erase change its words, and does sync send them? Then `rowsSay` reads it. If not, say why above.
    expect(tables.filter((t) => READ[t] === undefined && NOT_READ[t] === undefined)).toEqual([]);
    // A new column of these: the same question.
    for (const [t, columns] of Object.entries(READ)) expect(`${t}: ${text(t)}`).toBe(`${t}: ${columns}`);
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
