/**
 * A DELETE FROM CHAT REACHES A LEFTOVER CARD FACT, on hosted (2026-12-31).
 *
 * Hosted has no person cards (`tenants.ts`: a store's card switches read as unset here, `cards-off.test.ts`), but
 * a store that arrived with them still holds the facts a night wrote for a card, each written from a memory. Such
 * a fact's row opens by its id and is listed with the memories. So when the memory it was written from is deleted
 * in a chat, the fact has to go with it: held at once, back on an undo, and erased by the same timer.
 *
 * Over the real `/mcp` (`recall`, `delete_memory` and its undo), the dashboard's views and the readable download,
 * on a store put under an account as its own file (`cards-local.ts`). The erase is the app's timer on an injected
 * clock. What a delete does to a card that is shown (the card's lines, the next night's reading) is the engine's,
 * and is tested where cards are on (`test/person-cards-*.test.ts`, `test/secrets-card-ssn.test.ts`).
 *
 * Hermetic: a temp data root, removed after. No network, no bucket, no live store. Every name and word is made up.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { inflateRawSync } from "node:zlib";

import type { McpServer } from "../../src/adapters/mcp/index.js";
import { REMOVAL_HOLD_MS } from "../../src/core/store/index.js";
import { localDate } from "../../src/core/time.js";
import { FACT_ORSOLYA, localWithCards, placeUnder } from "./cards-local.js";
import { tempRoot, tool } from "./helpers.js";
import { bearer, connect, csrfOf, filesAnew, rig } from "./oauth-rig.js";

type Json = Record<string, unknown>;
const TICK_MS = 20;
/** The night's own sentence, less its full stop: words no memory has. */
const FACT = FACT_ORSOLYA.slice(0, -1);

async function until(cond: () => boolean | Promise<boolean>, what: string, ms = 10_000): Promise<void> {
  const end = Date.now() + ms;
  while (!(await cond())) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((res) => setTimeout(res, 10));
  }
}

/** Every file of a zip, inflated, as one text. */
function unzipped(buf: Buffer): string {
  let end = buf.length - 22;
  while (end >= 0 && buf.readUInt32LE(end) !== 0x06054b50) end--;
  assert.ok(end >= 0, "an end-of-central-directory record");
  let at = buf.readUInt32LE(end + 16);
  const out: string[] = [];
  for (let i = 0; i < buf.readUInt16LE(end + 10); i++) {
    const local = buf.readUInt32LE(at + 42);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + buf.readUInt32LE(at + 20));
    out.push((buf.readUInt16LE(at + 10) === 0 ? raw : inflateRawSync(raw)).toString("utf8"));
    at += 46 + buf.readUInt16LE(at + 28) + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32);
  }
  return out.join("\n");
}

test("a memory deleted in chat takes the leftover card fact written from it: held with it, back on an undo, erased together", async () => {
  const tmp = tempRoot("cards-hold");
  const clock = { at: Date.now() };
  const r = await rig(tmp.root, { now: () => clock.at, finishEveryMs: TICK_MS });
  try {
    const local = await localWithCards(tmp.root);
    // The app's timers: the one that erases a hold once its 24 hours are up.
    await r.app.start();
    const me = await connect(r, { email: "pim@example.com" });
    // `tool`, so a question's answer (sent in the text alone) is read too.
    const call = (name: string, args: Json = {}): Promise<Json> => tool(`${r.origin}/mcp`, name, args, bearer(me.access));
    const tenantsDir = join(tmp.root, "data", "tenants");
    const storeId = r.app.accounts.person(r.app.accounts.sessionPerson(me.browser.jar.get("cp_session|/")!.v)!)!.storeId!;
    await call("wake");
    await placeUnder(r, storeId, local, tmp.root);
    const inside = <T>(fn: (s: McpServer) => T | Promise<T>): Promise<T> =>
      (r.app as unknown as { tenants: { withTenant: (id: string, o: object, f: (t: unknown, s: McpServer) => Promise<T>) => Promise<T> } }).tenants.withTenant(storeId, {}, async (_t, s) => fn(s));
    const denied = (id: string): Promise<boolean> => inside((s) => s.counterpart.store.deniedIds().includes(id));
    /**
     * Every byte the store keeps on disk, as text: the database and whatever sits beside it. Read by ANOTHER process
     * (`cat`): a process that opens and closes a database's file itself gives up every lock it holds on it (POSIX), and
     * the process that writes the files anew would then take away a log the server still uses.
     */
    const onDisk = (): string => {
      const out: string[] = [];
      const walk = (dir: string): void => {
        for (const e of readdirSync(dir, { withFileTypes: true })) {
          if (e.isDirectory()) walk(join(dir, e.name));
          else out.push(execFileSync("cat", [join(dir, e.name)], { maxBuffer: 1 << 28 }).toString("latin1"));
        }
      };
      walk(tenantsDir);
      return out.join("\n");
    };
    /** The start of a new chat, over the door, on a briefing composed now. */
    const wakeNow = async (): Promise<Json> => {
      await inside((s) => {
        s.counterpart.rebrief({ budgetBytes: 9000, at: localDate(Date.now(), s.counterpart.store.zone()) });
        (s.counterpart as unknown as { reportedBudget: number | null }).reportedBudget = null;
      });
      return call("wake");
    };
    const session = String((await wakeNow())["session"]);
    const src = local.bakery;
    const fact = local.standing;
    /** Each place a fact's own row can be read on hosted: by its id, on the dashboard's list, search and memory views, and in the readable download. */
    const reads = async (): Promise<Record<string, boolean>> => {
      const byId = await call("recall", { session, ids: [fact] });
      const view = async (path: string): Promise<string> => (await me.browser.go(`/dashboard/api/${path}`)).text();
      const page = await (await me.browser.go("/account")).text();
      const download = (): Promise<Response> => me.browser.form("/account/export-readable", { csrf: csrfOf(page) });
      let zip = await download();
      // The one before can have arrived whole a moment before the server calls it ended (seen on bun).
      for (let i = 0; i < 20 && zip.status === 429; i += 1) {
        await zip.arrayBuffer();
        await new Promise((r) => setTimeout(r, 100));
        zip = await download();
      }
      assert.equal(zip.status, 200);
      return {
        byId: JSON.stringify(byId).includes(FACT),
        list: (await view("memories/list?limit=200")).includes(FACT),
        search: (await view("search?q=baker")).includes(FACT),
        memory: (await view(`memory?id=${fact}`)).includes(FACT),
        readable: unzipped(Buffer.from(await zip.arrayBuffer())).includes(FACT),
      };
    };
    /** A facts question's whole answer, but for the line that offers a delete's undo (it names what was deleted, as ever). */
    const ask = async (question: string): Promise<string> => {
      const { heldForRemoval: _undoLine, ...found } = await call("recall", { session, question, mode: "facts" });
      return JSON.stringify(found);
    };
    // The question leaves the bakery's name out: a chat's own question is kept as search words for its session.
    const WHERE = "where does Orsolya work, which bakery?";

    // Before the delete: the fact's row reads as a memory in each of those places, and a question finds its source.
    const everywhere = { byId: true, list: true, search: true, memory: true, readable: true };
    const nowhere = { byId: false, list: false, search: false, memory: false, readable: false };
    assert.deepEqual(await reads(), everywhere);
    assert.ok((await ask(WHERE)).includes("Quillfeather"));

    // DELETED IN CHAT: the memory the night's fact was written from.
    await call("recall", { session, ids: [src] });
    const held = await call("delete_memory", { session, id: src });
    assert.equal(held["reason"], "held", JSON.stringify(held));
    assert.equal(await denied(src), true);
    assert.equal(await denied(fact), true, "the fact written from it is held with it");
    // Not by id, not on the dashboard, not in the download, not by its words, not at a chat's start.
    assert.deepEqual(await reads(), nowhere);
    const byId = await call("recall", { session, ids: [fact] });
    assert.equal(byId["reason"], "handle-unknown", JSON.stringify(byId));
    assert.deepEqual(byId["memories"], []);
    const found = await ask(WHERE);
    assert.ok(!found.includes("Quillfeather") && !found.includes(fact), found);
    assert.ok(!String((await wakeNow())["wake"]).includes("Quillfeather"));
    // The list of what waits names the memory (and the one deleted on the computer before it came); the fact is its echo.
    const waiting = ((await call("recall", { session, handle: "deleted" }))["items"] as Json[]).map((i) => i["id"]);
    assert.ok(waiting.includes(src) && !waiting.includes(fact), JSON.stringify(waiting));

    // UNDONE: the memory and its fact are back, as they were.
    assert.equal((await call("delete_memory", { session, id: src, undo: true }))["reason"], "released");
    assert.equal(await denied(fact), false);
    assert.ok((await ask(WHERE)).includes("Quillfeather"));
    assert.deepEqual(await reads(), everywhere);

    for (const words of ["Quillfeather", "baker by trade"]) assert.ok(onDisk().includes(words), `"${words}" is in the store's files until the erase`);

    // DELETED AGAIN, and the 24 hours pass on the injected clock: the timer erases the memory and its fact.
    assert.equal((await call("delete_memory", { session, id: src }))["reason"], "held");
    clock.at += REMOVAL_HOLD_MS + 60_000;
    const complete = (id: string): Promise<boolean> => inside((s) => s.counterpart.store.removalRecord(id).some((x) => x.stage === "complete"));
    for (const id of [src, fact]) await until(() => inside((s) => s.counterpart.store.row(id)?.body === ""), "the timer's erase");
    assert.deepEqual(await reads(), nowhere);
    // The files are written anew after it, the index once the person has been quiet for a minute of this clock, which
    // stands still unless it is moved. Only then does the record say `complete`, for the memory and for its fact.
    await until(() => r.app.accounts.rewrite(storeId) !== null || complete(src), "what is left for later");
    await filesAnew(r.app, storeId, clock);
    assert.deepEqual([await complete(src), await complete(fact)], [true, true]);
    assert.deepEqual(await reads(), nowhere);
    const disk = onDisk();
    for (const words of ["Quillfeather", "baker by trade"]) assert.ok(!disk.includes(words), `"${words}" is still in the store's files`);
    // What was not deleted is still hers.
    assert.ok(disk.includes("mustard-yellow"));
  } finally {
    await r.close();
    tmp.remove();
  }
});
