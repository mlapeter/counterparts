/**
 * THE SAMENESS READ (#245, 2026-12-19) — a write that CLOSES, REDATES or
 * changes the STATUS of the memory it names went straight past the update
 * guard (`Counterpart#closesOrRedates`), and `how: open` was never read at
 * all. On 12-14 an answer about one thing was sent with `how: open`,
 * `status: done` and the wrong id, and closed the owner's open question about
 * something else (the QC1 trace). Now such a write is read for sameness
 * (`reconsolidation.ts#closeSameness`): held only when both memories say a
 * good deal and share essentially no content word, no tag and no closeness
 * in meaning. A plain `changed` is read for sameness too, after meaning.
 *
 * Through the real doors (`remember`, `session_end`). The texts are
 * look-alikes, not the owner's. Hermetic: a fresh temp data dir per test,
 * removed after it.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { openStaticEmbedder } from "../src/adapters/claude-code/embed-client.js";
import { McpServer, openServer } from "../src/adapters/mcp/index.js";
import type { ToolResult } from "../src/adapters/mcp/index.js";
import { CONTRADICTION_HELD_EVENT, CONTRADICTION_TUNABLES, HELD_HINT, closeSameness } from "../src/core/reconsolidation.js";
import { openThreadOf } from "../src/core/counterpart-deposit.js";
import { headOf } from "../src/core/recall/standing.js";
import { resolveStaticWeights } from "../src/core/embed/static.js";
import type { Embedder, Store } from "../src/core/store/index.js";

const ENV = "COUNTERPARTS_DATA_DIR";
const SESSION = "sess_update_sameness";
const WEIGHTS = resolveStaticWeights({ env: {} });

let dir: string;
let priorEnv: string | undefined;
const open: { close(): void }[] = [];

beforeEach(() => {
  priorEnv = process.env[ENV];
  dir = mkdtempSync(join(tmpdir(), "counterparts-update-sameness-"));
  process.env[ENV] = dir;
});

afterEach(() => {
  for (const c of open.splice(0)) {
    try {
      c.close();
    } catch {
      /* already closed */
    }
  }
  if (priorEnv === undefined) delete process.env[ENV];
  else process.env[ENV] = priorEnv;
  rmSync(dir, { recursive: true, force: true });
});

function server(embed?: Embedder): McpServer {
  const s = openServer({ dir, session: SESSION, scope: "/scope/one", ...(embed === undefined ? {} : { embed }) });
  open.push(s.counterpart);
  return s;
}

function payload(result: ToolResult): Record<string, unknown> {
  return result.structuredContent;
}

function aged(store: Store): void {
  for (const d of ["2026-09-01", "2026-09-02", "2026-09-03", "2026-09-04"]) store.advanceClock(d);
}

/**
 * The 12-14 shape, invented: a substantive open question about one thing and a
 * substantive answer about another, sharing one incidental word ("heat"/"heating"),
 * as the real pair shared one word in 42.
 */
const GARDEN_ASK =
  "Open: should the community garden move its watering to early mornings? The volunteers proposed drip lines on the north beds, a rain barrel beside the shed, and a sign-up sheet for weekend shifts before the July heat arrives.";
const CAT_ANSWER =
  "Found why the cat keeps sleeping in the laundry basket: the radiator behind it runs warm all night, she started the habit when the heating came back on, and the vet says nothing is wrong with her, so she can keep it every morning.";

/** The review of #1056's shape: a long question, answered in substance with no word in common. */
const CACHE_ASK =
  "Open: which cache should the API use for session storage, given the latency budget we agreed and the ops team's preference for fully managed services over self-hosting?";
const CACHE_ANSWERS = [
  "Went with Redis on Upstash: p99 under three milliseconds, zero maintenance, and it costs about twelve dollars monthly.",
  "Decidimos usar Redis en Upstash: rápido, barato, sin mantenimiento, y el equipo quedó contento con la elección final.",
];

async function answersClose(s: McpServer, how?: "open"): Promise<void> {
  const store = s.counterpart.store;
  for (const answer of CACHE_ANSWERS) {
    const ask = String(payload(await s.call("remember", { text: `${CACHE_ASK} (${String(CACHE_ANSWERS.indexOf(answer))})`, unresolved: true }))["id"]);
    const r = payload(await s.call("remember", { text: answer, updates: ask, status: "done", ...(how === undefined ? {} : { how }) }));
    expect(r["thread"]).toMatchObject({ closed: ask });
  }
  expect(store.eventLog({ name: CONTRADICTION_HELD_EVENT })).toHaveLength(0);
}

/** The open item is exactly as it was: still open, live, unfaded, in no pair. */
function stillOpen(store: Store, id: string): void {
  expect(store.readProse(id).meta["unresolved"]).toBe(true);
  const row = store.row(id);
  expect(row?.archived).toBe(0);
  expect(row?.superseded_by).toBeNull();
  expect(store.physicsOf(id).fade ?? 1).toBe(1);
  expect(store.contradictionsOf([id]).get(id) ?? []).toEqual([]);
}

describe("a close whose target shares nothing is held", () => {
  test("the 12-14 shape through session_end: how open, status done, the wrong id — the ask stays open and the answer says so", async () => {
    const s = server();
    const store = s.counterpart.store;
    aged(store);
    const ask = String(payload(await s.call("remember", { text: GARDEN_ASK, unresolved: true, status: "asked" }))["id"]);
    expect(store.readProse(ask).meta["unresolved"]).toBe(true);

    const out = payload(await s.call("session_end", { session: SESSION, memories: [{ content: CAT_ANSWER, updates: ask, how: "open", status: "done" }] }));
    const outcome = (out["outcomes"] as Record<string, unknown>[])[0] ?? {};
    expect(outcome["stored"]).toBe(true);
    expect(outcome["thread"]).toBeUndefined();
    expect(outcome["settled"]).toMatchObject({ ok: false, held: true, reason: "looks-unrelated", how: "open", over: ask, detail: HELD_HINT });
    expect(HELD_HINT).toContain("not closed");
    stillOpen(store, ask);
    const held = store.eventLog({ name: CONTRADICTION_HELD_EVENT });
    expect(held).toHaveLength(1);
    expect(JSON.parse(held[0]?.payload ?? "{}")).toMatchObject({ over: ask, how: "open", by: "words", shared: 1 });
  });

  test("the same through the write-up door: a batch writer's hold stays a hold", async () => {
    const s = server();
    const store = s.counterpart.store;
    aged(store);
    const ask = String(payload(await s.call("remember", { text: GARDEN_ASK, unresolved: true }))["id"]);
    const out = await s.counterpart.submitSessionEnd(
      { content: CAT_ANSWER, kind: "fact", updates: ask, how: "open" },
      { session: SESSION, scope: "/scope/one", facts: { status: "done" }, writeUp: { session: "sess_ended_earlier", happenedOn: null } },
    );
    expect(out.memoryId).not.toBeNull();
    expect(out.held).toMatchObject({ over: ask, how: "open" });
    stillOpen(store, ask);
  });

  test("the writer that meant it overrides with settle {holds, over, how}: the ask closes under the answer", async () => {
    const s = server();
    const store = s.counterpart.store;
    aged(store);
    const ask = String(payload(await s.call("remember", { text: GARDEN_ASK, unresolved: true }))["id"]);
    const r = payload(await s.call("remember", { text: CAT_ANSWER, updates: ask, how: "open", status: "done" }));
    const settled = r["settled"] as Record<string, unknown>;
    expect(settled["held"]).toBe(true);
    const again = payload(await s.call("remember", { settle: { holds: settled["holds"], over: settled["over"], how: "changed", why: "I did mean it: this answers that." } }));
    expect(again["settle"]).toMatchObject({ ok: true, how: "changed", holds: String(r["id"]), over: ask });
    // Out of Still open: settled under its answer, as the engine reads an open item.
    expect(openThreadOf(s.counterpart, ask)).toBeNull();
    expect(headOf(store, ask)).toBe(String(r["id"]));
  });

  test("settling a held close with how: open keeps the item open, as the hint says", async () => {
    const s = server();
    const store = s.counterpart.store;
    aged(store);
    const ask = String(payload(await s.call("remember", { text: GARDEN_ASK, unresolved: true }))["id"]);
    const r = payload(await s.call("remember", { text: CAT_ANSWER, updates: ask, how: "open", status: "done" }));
    const settled = r["settled"] as Record<string, unknown>;
    expect(String(settled["detail"])).toContain("To close an open item anyway, settle with how: changed");
    const kept = payload(await s.call("remember", { settle: { holds: settled["holds"], over: ask, how: "open", why: "both stand" } }));
    expect(kept["settle"]).toMatchObject({ ok: true, how: "open" });
    expect(openThreadOf(s.counterpart, ask)).toBe(ask);
  });
});

describe("real closes with little in common go through", () => {
  test("a status change that shares a word: TRY9 planned, TRY10 live", async () => {
    const s = server();
    const store = s.counterpart.store;
    aged(store);
    const plan = String(payload(await s.call("remember", { text: "TRY9 ships to the try page this week.", status: "planned" }))["id"]);
    const r = payload(await s.call("remember", { text: "TRY10 live now, replacing it.", updates: plan, status: "done" }));
    expect(r["settled"]).toMatchObject({ ok: true, over: plan });
    expect(store.eventLog({ name: CONTRADICTION_HELD_EVENT })).toHaveLength(0);
  });

  test("the brief's own: TRY10 live updating TRY9 shipped, a plain changed", async () => {
    const s = server();
    const store = s.counterpart.store;
    aged(store);
    const before = String(payload(await s.call("remember", { text: "TRY9 shipped: the visitor cap and the new welcome copy are on the try page." }))["id"]);
    const r = payload(await s.call("remember", { text: "TRY10 live, replacing it.", updates: before }));
    expect(r["settled"]).toMatchObject({ ok: true, how: "changed", over: before });
    expect(store.eventLog({ name: CONTRADICTION_HELD_EVENT })).toHaveLength(0);
  });

  test("a done that closes a dated reminder sharing a few title words", async () => {
    const s = server();
    const store = s.counterpart.store;
    aged(store);
    const reminder = String(
      payload(await s.call("remember", { title: "Renew the car registration", text: "Renew the car registration at the county office before it lapses at the end of the month.", eventDate: "2026-09-20" }))["id"],
    );
    const r = payload(
      await s.call("remember", {
        text: "Done: renewed it online in ten minutes, paid the fee with the card, and the new sticker arrives by mail within a fortnight, so nothing more to do.",
        updates: reminder,
        status: "done",
        eventDate: null,
      }),
    );
    expect(r["settled"]).toMatchObject({ ok: true, over: reminder });
    expect(store.eventLog({ name: CONTRADICTION_HELD_EVENT })).toHaveLength(0);
  });

  test("a substantive answer that shares no word with a short question", async () => {
    const s = server();
    const store = s.counterpart.store;
    aged(store);
    const ask = String(payload(await s.call("remember", { text: "Open: which provider should run the relay server before the beta?", unresolved: true }))["id"]);
    const r = payload(
      await s.call("session_end", {
        session: SESSION,
        memories: [{ content: "Went with Railway: deployed yesterday, health checks green in all three regions, and the bill is under ten dollars.", updates: ask, status: "done" }],
      }),
    );
    const outcome = (r["outcomes"] as Record<string, unknown>[])[0] ?? {};
    expect(outcome["thread"]).toMatchObject({ closed: ask });
    expect(store.readProse(ask).meta["unresolved"]).toBe(false);
    expect(store.eventLog({ name: CONTRADICTION_HELD_EVENT })).toHaveLength(0);
  });

  test("how open + done: two substantive memories sharing a tag go through", async () => {
    const s = server();
    const store = s.counterpart.store;
    aged(store);
    const ask = String(payload(await s.call("remember", { text: GARDEN_ASK, unresolved: true, tags: ["garden"] }))["id"]);
    const r = payload(await s.call("remember", { text: CAT_ANSWER, updates: ask, how: "open", status: "done", tags: ["garden"] }));
    expect(r["thread"]).toMatchObject({ closed: ask });
    expect(store.eventLog({ name: CONTRADICTION_HELD_EVENT })).toHaveLength(0);
  });

  test("a plain done (how left out) at an open item is not read for sameness, however unrelated", async () => {
    const s = server();
    const store = s.counterpart.store;
    aged(store);
    const ask = String(payload(await s.call("remember", { text: GARDEN_ASK, unresolved: true }))["id"]);
    const r = payload(await s.call("remember", { text: CAT_ANSWER, updates: ask, status: "done" }));
    expect(r["thread"]).toMatchObject({ closed: ask });
    expect(store.eventLog({ name: CONTRADICTION_HELD_EVENT })).toHaveLength(0);
  });

  test("a long question answered in substance, in English or Spanish, with a plain done", async () => {
    const s = server();
    aged(s.counterpart.store);
    await answersClose(s);
  });

  test("how: open with no close at an open item moves nothing and is not read", async () => {
    const s = server();
    const store = s.counterpart.store;
    aged(store);
    const ask = String(payload(await s.call("remember", { text: GARDEN_ASK, unresolved: true }))["id"]);
    const r = payload(await s.call("remember", { text: CAT_ANSWER, updates: ask, how: "open" }));
    expect(r["settled"]).toMatchObject({ ok: true, how: "open" });
    expect(store.eventLog({ name: CONTRADICTION_HELD_EVENT })).toHaveLength(0);
  });
});

describe("closeSameness — the reading itself", () => {
  const T = CONTRADICTION_TUNABLES;
  test("too short to judge, a shared word, a shared tag, or close in meaning: related", () => {
    expect(closeSameness({ over: GARDEN_ASK, text: "Done, moved on from it." }).related).toBe(true);
    expect(closeSameness({ over: GARDEN_ASK, text: CAT_ANSWER }).related).toBe(false);
    expect(closeSameness({ over: GARDEN_ASK, text: `${CAT_ANSWER} The garden beds, the drip lines and the rain barrel are fine too.` }).related).toBe(true);
    expect(closeSameness({ over: GARDEN_ASK, text: CAT_ANSWER, overTags: ["Garden"], textTags: ["garden"] }).related).toBe(true);
    const bar = 0.44;
    const at = bar + T.SAMENESS_COSINE_MARGIN;
    const near = [at, Math.sqrt(1 - at * at)];
    expect(closeSameness({ over: GARDEN_ASK, text: CAT_ANSWER, overVec: [1, 0], textVec: near, bar }).related).toBe(true);
    // The 12-14 pair's own reading: 0.51 (potion-base-8M) against a store bar of about 0.44.
    const wrong = [0.51, Math.sqrt(1 - 0.51 * 0.51)];
    expect(closeSameness({ over: GARDEN_ASK, text: CAT_ANSWER, overVec: [1, 0], textVec: wrong, bar })).toMatchObject({ related: false, by: "meaning" });
  });
});

describe.skipIf(WEIGHTS === null)("the real table (potion-base-8M)", () => {
  test("the 12-14 shape is held; the low-overlap real closes go through", async () => {
    const table = openStaticEmbedder({ env: {} });
    const s = server(table.embed);
    const store = s.counterpart.store;
    aged(store);
    const ask = String(payload(await s.call("remember", { text: GARDEN_ASK, unresolved: true }))["id"]);
    const held = payload(await s.call("remember", { text: CAT_ANSWER, updates: ask, how: "open", status: "done" }));
    expect(held["settled"]).toMatchObject({ held: true, over: ask });
    stillOpen(store, ask);

    const relay = String(payload(await s.call("remember", { text: "Open: which provider should run the relay server before the beta?", unresolved: true }))["id"]);
    const ok = payload(
      await s.call("remember", { text: "Went with Railway: deployed yesterday, health checks green in all three regions, and the bill is under ten dollars.", updates: relay, status: "done" }),
    );
    expect(ok["thread"]).toMatchObject({ closed: relay });
    expect(store.eventLog({ name: CONTRADICTION_HELD_EVENT })).toHaveLength(1);
  });

  test("the review's Redis shape closes on the real table, in English and Spanish, with a plain done", async () => {
    const table = openStaticEmbedder({ env: {} });
    const s = server(table.embed);
    aged(s.counterpart.store);
    await answersClose(s);
  });
});
