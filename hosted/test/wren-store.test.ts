/**
 * WREN-STORE (2026-12-17): a resident's first store built from a harness transcript in which she was the person
 * (`tools/resident-store/build.ts`), then moved into a resident through `main.ts import resident:<name>`, then her
 * wake rendered through the resident frame (`hosted/scripts/resident-copy.ts wake`). Every step through its real
 * command, on an invented transcript in the harness's row shapes. No model, no key.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, test } from "node:test";

import { moveUpExport } from "../../src/adapters/cli/move-up.js";
import { scriptArgs } from "../../src/adapters/runtime.js";
import { openDb } from "../../src/core/store/db.js";
import { Store } from "../../src/core/store/index.js";
import { extract, otherSaid, readToldNote } from "../../tools/resident-store/build.js";
import { tempRoot } from "./helpers.js";

const BUILD = fileURLToPath(new URL("../../tools/resident-store/build.ts", import.meta.url));
const MAIN = fileURLToPath(new URL("../src/main.ts", import.meta.url));
const COPY = fileURLToPath(new URL("../scripts/resident-copy.ts", import.meta.url));

let tmp: { root: string; remove: () => void };
beforeEach(() => {
  tmp = tempRoot("wren-store");
});
afterEach(() => tmp.remove());

/** An invented month in the harness's shapes: two days, three sessions, and the rows the build leaves behind. */
function fixture(): string {
  const S1 = "11111111-1111-4111-8111-111111111111";
  const S2 = "22222222-2222-4222-8222-222222222222";
  const S3 = "33333333-3333-4333-8333-333333333333";
  const rows: Record<string, unknown>[] = [
    { ts: "2026-09-28T06:00:00.000Z", kind: "runStart", startDate: "2026-09-28", timeZone: "America/Boise", days: 2 },
    { ts: "2026-09-28T15:00:00.000Z", kind: "wake", day: 1, date: "2026-09-28", label: "d1s1", session: S1, wake: "HARNESS WAKE TEXT" },
    { ts: "2026-09-28T15:00:00.000Z", kind: "owner", day: 1, date: "2026-09-28", label: "d1s1", session: S1, source: "persona", text: "the lighthouse keeper's cat got into the paint shed again, it's teal now" },
    { ts: "2026-09-28T15:00:00.000Z", kind: "injected", day: 1, date: "2026-09-28", label: "d1s1", session: S1, injection: "HARNESS INJECTION" },
    { ts: "2026-09-28T15:00:00.000Z", kind: "tool", day: 1, date: "2026-09-28", label: "d1s1", session: S1, name: "remember", result: "HARNESS TOOL RESULT" },
    { ts: "2026-09-28T15:00:00.000Z", kind: "reply", day: 1, date: "2026-09-28", label: "d1s1", session: S1, text: "A teal cat is a lighthouse feature now. Did the paint dry on him?", final: "Did the paint dry on him?" },
    { ts: "2026-09-28T15:04:00.000Z", kind: "owner", day: 1, date: "2026-09-28", label: "d1s1", session: S1, source: "follow-up", text: "mostly dry. he's sulking on the foghorn housing and refusing all apologies" },
    { ts: "2026-09-28T15:04:00.000Z", kind: "reply", day: 1, date: "2026-09-28", label: "d1s1", session: S1, text: "Sulking on the foghorn is the correct response. Offer sardines in a day.", final: "x" },
    { ts: "2026-09-28T15:30:00.000Z", kind: "stopAsk", day: 1, date: "2026-09-28", label: "d1s1", session: S1, ask: "HARNESS STOP ASK" },
    { ts: "2026-09-28T15:30:00.000Z", kind: "stopAskReply", day: 1, date: "2026-09-28", label: "d1s1", session: S1, text: "HARNESS STOP REPLY" },
    // Evening in Boise, already the next day in UTC: her day is still the 28th.
    { ts: "2026-09-29T02:30:00.000Z", kind: "owner", day: 1, date: "2026-09-28", label: "d1s2", session: S2, source: "verbatim", text: "evening. what did i tell you about the cat this morning" },
    { ts: "2026-09-29T02:30:00.000Z", kind: "reply", day: 1, date: "2026-09-28", label: "d1s2", session: S2, text: "That he went teal in the paint shed and is holding a grudge on the foghorn." },
    { ts: "2026-09-29T02:33:00.000Z", kind: "personaGuarded", mode: "follow-up", date: "2026-09-28", guarded: ["HARNESS GUARDED DRAFT"], said: "right. sardines tomorrow, as a peace offering for the harbour cat" },
    { ts: "2026-09-29T02:33:00.000Z", kind: "owner", day: 1, date: "2026-09-28", label: "d1s2", session: S2, source: "follow-up", text: "right. sardines tomorrow, as a peace offering for the harbour cat" },
    { ts: "2026-09-29T02:33:00.000Z", kind: "reply", day: 1, date: "2026-09-28", label: "d1s2", session: S2, text: "Good plan. Bring two tins in case he negotiates." },
    { ts: "2026-09-29T06:00:00.000Z", kind: "dayEnd", day: 1, date: "2026-09-28", page: "HARNESS PAGE" },
    // Day three (she didn't speak on day two): a line too short for the door, and a line she repeats word for word.
    { ts: "2026-09-30T15:00:00.000Z", kind: "owner", day: 3, date: "2026-09-30", label: "d3s1", session: S3, source: "verbatim", text: "hey." },
    { ts: "2026-09-30T15:00:00.000Z", kind: "reply", day: 3, date: "2026-09-30", label: "d3s1", session: S3, text: "Hey. The sardines went over well?" },
    { ts: "2026-09-30T15:02:00.000Z", kind: "owner", day: 3, date: "2026-09-30", label: "d3s1", session: S3, source: "persona", text: "mostly dry. he's sulking on the foghorn housing and refusing all apologies" },
    { ts: "2026-09-30T15:02:00.000Z", kind: "reply", day: 3, date: "2026-09-30", label: "d3s1", session: S3, text: "Again? Then the sardines are a long game. Two more days." },
  ];
  return `${rows.map((r) => JSON.stringify(r)).join("\n")}\n`;
}

describe("extract (WREN-STORE)", () => {
  test("pairs each line with the reply she saw, skips the harness's rows, and refuses a broken transcript", () => {
    const x = extract(fixture());
    assert.equal(x.exchanges.length, 6);
    assert.equal(x.zone, "America/Boise");
    assert.deepEqual(x.skipped, { runStart: 1, wake: 1, injected: 1, tool: 1, stopAsk: 1, stopAskReply: 1, personaGuarded: 1, dayEnd: 1 });
    // What she was shown: every text block of the turn (`text`), not the last one (`final`).
    assert.equal(x.exchanges[0]?.reply, "A teal cat is a lighthouse feature now. Did the paint dry on him?");
    assert.equal(x.exchanges[2]?.date, "2026-09-28");
    assert.equal(otherSaid("Reel", "Hi."), "Reel said: Hi.");
    const owner = JSON.stringify({ kind: "owner", day: 1, date: "2026-09-28", ts: "2026-09-28T15:00:00.000Z", label: "d1s1", session: "a", text: "hello there" });
    const reply = (session: string): string => JSON.stringify({ kind: "reply", session, text: "hi" });
    assert.throws(() => extract(`${reply("a")}\n`), /a reply with nothing said before it/);
    assert.throws(() => extract(`${owner}\n${owner}\n`), /was answered/);
    assert.throws(() => extract(`${owner}\n${reply("b")}\n`), /another session/);
    assert.throws(() => extract(`${owner}\n`), /has no reply/);
    assert.throws(() => readToldNote(JSON.stringify({ title: "About her", body: "Told, not lived: x" })), /title must start "Told: "/);
    assert.throws(() => readToldNote(JSON.stringify({ title: "Told: about her", body: "x" })), /body must start "Told, not lived: "/);
  });
});

describe("a resident's first store, through the real commands (WREN-STORE)", () => {
  test("built from the transcript, moved in as resident:wren, and her wake rendered through the resident frame", async () => {
    const transcript = join(tmp.root, "transcript.jsonl");
    writeFileSync(transcript, fixture());
    const env: Record<string, string> = { PATH: process.env["PATH"] ?? "/usr/bin:/bin", HOME: tmp.root, COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1" };

    // 1. The build, through its command.
    const storeDir = join(tmp.root, "built");
    const reportPath = join(tmp.root, "report.json");
    const toldPath = join(tmp.root, "told.json");
    const toldBody = "Told, not lived: the story said she keeps the harbour light and feeds the lighthouse keeper's cat.";
    writeFileSync(toldPath, JSON.stringify({ title: "Told: her life, as the story had it", body: toldBody }));
    const built = spawnSync(process.execPath, [...scriptArgs(BUILD), "--transcript", transcript, "--dir", storeDir, "--scope", "/harbour", "--told", toldPath, "--json", reportPath], { env, encoding: "utf8", timeout: 60_000 });
    assert.equal(built.status, 0, String(built.stderr));
    assert.match(String(built.stdout), /6 exchanges over 2 days, 3 sessions; written 4 of hers, 6 said to her, 1 told; refused 2\n$/);
    assert.ok(!String(built.stdout).includes("teal"), "counts only, never a word said");
    const report = JSON.parse(readFileSync(reportPath, "utf8")) as { linesPerDay: Record<string, number>; refused: { who: string; reason: string }[]; bySource: Record<string, number> };
    assert.deepEqual(report.linesPerDay, { "1 2026-09-28": 4, "3 2026-09-30": 2 });
    assert.deepEqual(report.bySource, { persona: 2, "follow-up": 2, verbatim: 2 });
    assert.deepEqual(report.refused.map((r) => `${r.who} ${r.reason}`).sort(), ["self duplicate-content", "self gate-rejected (content-too-short)"]);
    // A second build into the same folder is refused: a store is never built over another.
    const again = spawnSync(process.execPath, [...scriptArgs(BUILD), "--transcript", transcript, "--dir", storeDir], { env, encoding: "utf8", timeout: 60_000 });
    assert.equal(again.status, 1);

    // What the store holds: hers as hers, the replies as said to her, each on her own day; none of the harness's words.
    const db = openDb(join(storeDir, "counterparts.sqlite"));
    try {
      const told = db.all<{ body: string; kind: string; said_by: string | null; occurred_on: string | null; meta: string }>("SELECT body, kind, said_by, occurred_on, meta FROM memories WHERE source = 'told'");
      assert.equal(told.length, 1);
      assert.deepEqual({ ...told[0], meta: JSON.parse(told[0]?.meta ?? "{}").told }, { body: toldBody, kind: "fact", said_by: null, occurred_on: null, meta: "story" });
      const mem = db.all<{ body: string; said_by: string | null; occurred_on: string | null; origin_scope: string | null; created_at: number }>("SELECT body, said_by, occurred_on, origin_scope, created_at FROM memories WHERE type = 'memory' AND source IS NOT 'told' ORDER BY created_at, rowid");
      assert.equal(mem.length, 10);
      const hers = mem.filter((m) => m.said_by === "self");
      const theirs = mem.filter((m) => m.body.startsWith("Reel said: "));
      assert.equal(hers.length, 4);
      assert.equal(theirs.length, 6);
      assert.ok(theirs.every((m) => m.said_by === null), "the replies are never hers");
      assert.ok(mem.every((m) => m.origin_scope === "/harbour"));
      const evening = mem.find((m) => m.body === "right. sardines tomorrow, as a peace offering for the harbour cat");
      assert.equal(evening?.occurred_on, "2026-09-28", "her local day, not UTC's");
      assert.equal(mem[0]?.body, "the lighthouse keeper's cat got into the paint shed again, it's teal now");
      assert.equal(mem[1]?.body, "Reel said: A teal cat is a lighthouse feature now. Did the paint dry on him?");
      const all = JSON.stringify(db.all("SELECT body, title FROM memories"));
      assert.ok(!/HARNESS/.test(all), "no wake, injection, tool, stop ask, guarded draft or page");
    } finally {
      db.close();
    }

    // 2. Moved in as a resident, through main.ts (`resident add`, then `import resident:`).
    const up = join(tmp.root, "up");
    mkdirSync(up);
    const store = Store.open({ dir: storeDir, observer: true });
    let file = "";
    try {
      const out = await moveUpExport(store, { file: join(up, "wren"), version: "0.0.1" });
      assert.equal(out.reason, "");
      file = out.file;
    } finally {
      store.close();
    }
    const dataRoot = join(tmp.root, "data");
    const hosted = { ...env, HOSTED_DATA_ROOT: dataRoot, MAIL: "log", BACKUPS: "off", PUBLIC_ORIGIN: "http://127.0.0.1" };
    const main = (...args: string[]): ReturnType<typeof spawnSync> => spawnSync(process.execPath, [...scriptArgs(MAIN), ...args], { env: hosted, encoding: "utf8", timeout: 60_000 });
    const added = main("resident", "wren", "add", "--model", "claude-sonnet-5-5", "--zone", "America/Boise", "--place", "/harbour");
    assert.equal(added.status, 0, String(added.stderr));
    const imported = main("import", "resident:wren", file, "--starter-notes", "hosted");
    assert.equal(imported.status, 0, String(imported.stderr));
    assert.match(String(imported.stdout), /^imported: \d+ memories/);
    const tenants = join(dataRoot, "tenants");
    const ids = readdirSync(tenants).filter((d) => existsSync(join(tenants, d, "store", "counterparts.sqlite")));
    assert.equal(ids.length, 1);
    const movedIn = join(tenants, ids[0] ?? "", "store", "counterparts.sqlite");
    const moved = openDb(movedIn);
    try {
      // The told note travels as told, beside the ten lived memories.
      assert.equal(moved.get<{ n: number }>("SELECT count(*) AS n FROM memories WHERE source = 'told' AND body = ?", toldBody)?.n, 1);
      assert.equal(moved.get<{ n: number }>("SELECT count(*) AS n FROM memories WHERE type = 'memory' AND source IS NOT 'told'")?.n, 10);
    } finally {
      moved.close();
    }

    // 3. Her wake, rendered through the resident frame from a copy of the moved-in store. Nobody lives it.
    const render = join(tmp.root, "render");
    const woke = spawnSync(process.execPath, [...scriptArgs(COPY), "wake", "--store", movedIn, "--out", render, "--at", "2026-10-05T16:00:00Z", "--zone", "America/Boise", "--name", "wren", "--place", "/harbour"], { env, encoding: "utf8", timeout: 120_000 });
    assert.equal(woke.status, 0, String(woke.stderr));
    assert.match(String(woke.stdout), /resident wake \(at 2026-10-05T16:00:00\.000Z\): \d+ bytes; lanes: Now: \| counterparts:wake/);
    assert.ok(!existsSync(join(render, "data")), "the copy is removed");
    const wake = readFileSync(join(render, "wake-resident.txt"), "utf8");
    assert.match(wake, /day 2 · 10 memories/);
    assert.match(wake, /Reel said: Again\? Then the sardines are a long game/);
    const frame = readFileSync(join(render, "frame.txt"), "utf8");
    assert.ok(frame.startsWith("You are Wren, a counterpart:"), frame.slice(0, 80));
    assert.ok(frame.includes(`<your-wake>\n${wake.trimEnd()}\n</your-wake>`));
    assert.match(frame, /This conversation runs on claude-sonnet-5-5\. This month you have used \$0\.00 of your \$20\.00 budget/);
    // The source store is only read.
    assert.ok(existsSync(movedIn));
  });
});
