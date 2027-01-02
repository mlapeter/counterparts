/**
 * EVERY TEXT COLUMN OF A STORE, and what an erase does with another memory's words in it. One list, so that a new place
 * where words can stand is decided and not found by a reader afterwards (2027-01-02: four times in a row something that
 * quotes a deleted memory had been forgotten, each time in another column). Invented words, a fresh folder per test.
 *
 *   goes   asked what it says when a memory is erased, and out with it (`store/night-quotes.ts`, `store/reasons.ts`,
 *          `sync/quoted.ts`), whoever wrote it and whatever it hangs on. With sync on, or where it once was.
 *   link   another memory's own: its words go by a link (a copied feeling, a title taken over), never for a likeness.
 *          Otherwise it stays, and the person is told of it with the delete, and can delete it as well.
 *   none   ids, codes, dates, numbers and names: nobody writes a sentence here.
 *
 * A column here is not the erased memory's OWN row: that one is emptied or deleted whole (`owner-op-seam.ts#chaseRemoved`).
 * The index files (`cache.sqlite`) are made from these rows and follow them (`Store#reindexSince`).
 */
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { run } from "../src/adapters/cli/index.js";
import { TAKEN_OUT } from "../src/core/store/reasons.js";
import { FakeLog } from "../src/core/sync/fake-log.js";
import { computer } from "./sync-d-fixture.js";

type What = "goes" | "link" | "none";
const LIST: Readonly<Record<string, Readonly<Record<string, What | readonly [What, string]>>>> = {
  belief_support: { belief_id: "none", memory_id: "none", stance: "none", route: "none" },
  contradiction_settles: { pair_id: "none", action: "none", how: "none", holds: "none", over: "none", actor: "none", actor_id: "none", why: "goes", detail: ["none", "ids and numbers, for an undo"] },
  contradictions: { id: "none", a: "none", b: "none", state: "none", how: "none", holds: "none", over: "none", via: "none", source: "none", dream_id: "none" },
  core_events: { memory_id: "none", action: "none", lane: "none", reason: ["goes", "a mark's front stays: `me (was work): `"], dream_id: "none", actor: "none" },
  cue_edges: { token: ["link", "one word, wired to another memory"], memory_id: "none", source: "none" },
  derivations: { child: "none", parent: "none", how: "none" },
  dream_asks: { date: "none", state: "none", session: "none" },
  dream_changes: { dream_id: "none", action: "none", ref: "none", ref2: "none", detail: ["link", "ids and numbers, but for a proposed belief, whose words go by its sources (`clearCandidates`, on master; it comes with the next merge)"] },
  dreams: { id: "none", session: "none", scope: "none", date: "none", state: "none", model: "none", title: "goes", journal: "goes", shown: "none" },
  edges: { src: "none", dst: "none", source: "none" },
  events: { name: "none", ref: "none", dedup_key: "none", payload: ["goes", "the one sentence anybody writes in one is why my page was written (`self.page.revised`); the rest is ids, codes and counts"] },
  feelings: { id: "none", memory_id: "none", whose: "none", core: "none", emotion: "none", other_word: "link", beneath_id: "none", carried_by: "link", model: "none", source: "none", recorded_later: "none", core_v10: "none", emotion_v10: "none" },
  folder_projects: { folder: "none", project_id: "none", via: "none" },
  gate_session: { session_id: "none", kind: "none", ref: "none", tier: "none", value: "none" },
  memories: {
    id: "none", type: "none", kind: "none", band: "none", superseded_by: "none", content_hash: "none", learned_on: "none", happened_on: "none", source: "none", origin_session: "none", origin_scope: "none",
    origin_ref: "none", model: "none", event_date: "none", about: "none", about_by: "none", occurred_on: "none", said_by: "none", status: "none", subject_kind: "none", birth_route: "none",
    archived_reason: "goes",
    title: ["link", "one taken over by a newer wording that had not been sent goes (`deletes.ts#dropTakenOver`)"],
    body: ["link", "a reflection's own memory goes, as the reflection does"],
    meta: ["link", "the reasons in it go: of my page, of an open item closed"],
  },
  memory_subjects: { memory_id: "none", subject_id: "none", via: "none" },
  memory_tags: { memory_id: "none", tag: ["link", "as the title"], via: "none" },
  meta: { key: "none", value: ["goes", "what the night thought looks done (`open.mayBeDone`); the nights' notes of cards and tags go by their ids"] },
  prospective: { memory_id: "none", window_key: "none", event_date: "none", precision: "none", state: "none" },
  recall_turns: { session_id: "none", shown: "none" },
  reflections: {
    id: "none", dream_id: "none", session: "none", scope: "none", date: "none", state: "none", model: "none", questions: ["none", "the build's own"], shown: "none", entry: "goes", entry_id: "none",
    cites: "none", share: "goes", share_cites: "none", share_state: "none", share_session: "none", detail: "goes",
  },
  removal_record: { memory_id: "none", stage: "none", actor: "none", reason: ["link", "of another erase: what the owner typed at the terminal"] },
  removal_tombstone: { memory_id: "none", type: "none", kind: "none", band: "none", superseded_by: "none" },
  returns: { memory_id: "none", source: "none", dream_id: "none", session: "none" },
  sync_applied: { action_id: "none", outcome: "none" },
  sync_aside: { action_id: "none", state: "none", reason: "none", kind: "none", computer: "none", build: "none", action: "goes" },
  sync_clashes: { action_id: "none", what: "none", stands: "none", other: "none" },
  sync_computers: { id: "none", name: "none" },
  sync_folders: { folder: "none", address: "none" },
  sync_local: { memory_id: "none", why: "none" },
  sync_log: { action_id: "none", computer: "none", kind: "none", action: ["goes", "but for a memory that says it in its own right"] },
  sync_nights: { date: "none", state: "none", computer: "none", token: "none", dream_id: "none" },
  sync_queue: { action_id: "none", kind: "none", state: "none", reason: "none", action: ["goes", "as in the log"] },
  sync_refs: { place: "none", action_id: "none", ref: "none", how: "none" },
  sync_same: { other_id: "none", here_id: "none", why: "none" },
  sync_state: { key: "none", value: ["goes", "why a memory is out, as others said it (`stand.out.`)"] },
  sync_uses: { memory_id: "none", date: "none", tier: "none", computer: "none", session: "none", credited_tier: "none" },
  tag_merges: { alias: ["link", "a tag, of no memory"], tag: ["link", "the same"], via: "none" },
  traits: { id: "none", memory_id: "none", axis: "none", toward: "none", carried_by: "link", source: "none", model: "none" },
  versions: {
    memory_id: "none", reason: "goes", content_hash: "none", successor_id: "none", learned_on: "none", happened_on: "none", model: "none", event_date: "none", occurred_on: "none", said_by: "none", status: "none",
    title: "link", body: "link", meta: ["link", "the reasons in it go"],
  },
  wake_display: { memory_id: "none", lane: "none" },
};
const of = (table: string, column: string): What | undefined => ((x) => (typeof x === "object" ? x[0] : x))(LIST[table]?.[column]);

const WORDS = "Odile keeps the spare greenhouse key under the blue watering can.";
const MARK = "blue watering can";
const NOON = Date.UTC(2026, 11, 1, 12);

async function store(run: (c: Awaited<ReturnType<typeof computer>>) => Promise<void>): Promise<void> {
  const root = mkdtempSync(join(tmpdir(), "counterparts-erase-columns-"));
  const prior = process.env["COUNTERPARTS_DATA_DIR"];
  process.env["COUNTERPARTS_DATA_DIR"] = join(root, "never");
  const c = await computer(root, "laptop", new FakeLog(() => NOON), NOON);
  try {
    await run(c);
  } finally {
    c.server.counterpart.close();
    if (prior === undefined) delete process.env["COUNTERPARTS_DATA_DIR"];
    else process.env["COUNTERPARTS_DATA_DIR"] = prior;
    rmSync(root, { recursive: true, force: true });
  }
}

test("every text column of a store is on the list: a new one is decided here, and one that is gone leaves it", async () => {
  await store(async (c) => {
    const db = c.store["ops"];
    const there = db
      .all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
      .flatMap(({ name }) => db.all<{ name: string; type: string }>(`PRAGMA table_info("${name}")`).filter((x) => !/INT|REAL/i.test(x.type)).map((x) => `${name}.${x.name}`));
    const listed = Object.entries(LIST).flatMap(([t, cols]) => Object.keys(cols).map((x) => `${t}.${x}`));
    expect({ "not on the list": there.filter((x) => !listed.includes(x)), "on it, and not there": listed.filter((x) => !there.includes(x)) }).toEqual({ "not on the list": [], "on it, and not there": [] });
  });
});

test("the words in each of them, about a memory nothing links it to: after the erase they are where the list says they stay, and nowhere else", async () => {
  await store(async (c) => {
    const save = async (text: string): Promise<string> => String((await c.remember({ text }))["id"]);
    const id = await save(WORDS);
    const [nine, ten] = [await save("The mill closes at nine on Fridays."), await save("The mill closes at ten on Fridays.")];
    const db = c.store["ops"];
    const why = `I asked her: ${WORDS} So ten it is.`;
    /** A row as written here; what a table insists on and nobody asks about is filled in. */
    const put = (table: string, words: Record<string, unknown>): void => {
      const cols = db.all<{ name: string; type: string; notnull: number; dflt_value: unknown; pk: number }>(`PRAGMA table_info("${table}")`);
      const needed = cols.filter((x) => x.notnull === 1 && x.dflt_value === null && !(x.pk === 1 && /INT/i.test(x.type)));
      const row = { ...Object.fromEntries(needed.map((x) => [x.name, /INT|REAL/i.test(x.type) ? 1 : "x"])), ...words };
      db.run(`INSERT INTO ${table} (${Object.keys(row).map((x) => `"${x}"`).join(", ")}) VALUES (${Object.keys(row).map(() => "?").join(", ")})`, ...(Object.values(row) as string[]));
    };
    c.did(() => {
      db.run("UPDATE memories SET title = ?, body = body || ?, archived_reason = ?, meta = json_set(meta, '$.other', ?, '$.threadClosedBy', json(?)) WHERE id = ?", why, ` ${why}`, why, why, JSON.stringify({ by: "night", why }), nine);
      put("versions", { memory_id: nine, seq: 1, reason: why, title: why, body: why, meta: JSON.stringify({ reason: why, other: why }) });
      put("contradictions", { id: "ctr_mill", a: nine, b: ten, state: "settled", how: "corrected", holds: ten, over: nine, source: "session" });
      put("contradiction_settles", { pair_id: "ctr_mill", action: "settle", how: "corrected", holds: ten, over: nine, actor: "owner", why, detail: "{}" });
      put("core_events", { memory_id: ten, action: "about", reason: `me (was work): ${why}`, actor: "owner" });
      put("cue_edges", { token: MARK, memory_id: ten, source: "recall" });
      put("dreams", { id: "drm_mill", title: why, journal: why, shown: "[]" });
      put("dream_changes", { dream_id: "drm_mill", seq: 1, action: "belief-candidate", detail: JSON.stringify({ subject: "me", statement: why, sources: [ten] }), at: NOON });
      put("reflections", { id: "rfl_mill", entry: why, share: why, detail: JSON.stringify({ title: why }) });
      put("events", { name: "self.page.revised", ref: nine, payload: JSON.stringify({ by: "self", reason: why }) });
      put("feelings", { id: "fel_mill", memory_id: ten, whose: "owner", core: "happy", emotion: "other", other_word: why, carried_by: why });
      put("traits", { id: "trt_mill", memory_id: ten, axis: "pace", toward: "slow", carried_by: why });
      put("memory_tags", { memory_id: ten, tag: MARK, via: "said" });
      put("tag_merges", { alias: MARK, tag: `${MARK}s`, via: "said" });
      put("meta", { key: "open.mayBeDone", value: JSON.stringify({ day: 1, items: [{ id: ten, why, from: "night" }] }) });
      put("removal_record", { memory_id: "mem_other", stage: "requested", at: NOON, actor: "owner", reason: why });
      put("sync_state", { key: `stand.out.${nine}`, value: JSON.stringify([{ at: NOON, computer: "cmp_desk", by: ten, why }]) });
      const settle = { id: "act_mill", computer: "cmp_desk", at: NOON, format: 1, kind: "settle", needs: [nine, ten], words: [nine, ten], payload: { pair: "ctr_mill", a: nine, b: ten, how: "corrected", holds: ten, over: nine, actor: "owner", why } };
      put("sync_aside", { action_id: "act_mill", seq: 1, state: "waiting", reason: "needs", kind: "settle", computer: "cmp_desk", action: JSON.stringify(settle) });
      put("sync_queue", { action_id: "act_mill2", kind: "settle", at: NOON, state: "queued", action: JSON.stringify({ ...settle, id: "act_mill2", computer: "cmp_laptop" }) });
    });
    const holding = (): string[] =>
      Object.entries(LIST).flatMap(([t, cols]) => Object.keys(cols).filter((x) => (db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${t} WHERE ${x} LIKE ?`, `%${MARK}%`)?.n ?? 0) > 0).map((x) => `${t}.${x}`)).sort();
    // Planted in each that isn't for codes alone; the log itself is the online memory's (`hosted/test/sync-e-quoted.test.ts`).
    const words = Object.entries(LIST).flatMap(([t, cols]) => Object.keys(cols).filter((x) => of(t, x) !== "none").map((x) => `${t}.${x}`)).sort();
    expect(holding()).toEqual(words.filter((x) => x !== "sync_log.action"));

    const lines: string[] = [];
    const code = await run(["remove", id, "--confirm", "--dir", c.dir], { io: { out: (x) => lines.push(x), err: (x) => lines.push(x), prompt: async () => id }, now: () => c.now });
    expect([code, c.store.isErased(id)]).toEqual([0, true]);
    expect(holding()).toEqual(words.filter((x) => of(...(x.split(".") as [string, string])) === "link"));
    // What was decided stands, without its reason.
    expect(db.all("SELECT action, how, holds, why FROM contradiction_settles")).toEqual([{ action: "settle", how: "corrected", holds: ten, why: TAKEN_OUT }]);
    expect(db.all("SELECT reason FROM core_events WHERE memory_id = ?", ten)).toEqual([{ reason: `me (was work): ${TAKEN_OUT}` }]);
  });
});
