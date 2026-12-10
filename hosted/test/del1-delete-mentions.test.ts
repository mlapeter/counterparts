/**
 * DEL1 (2026-12-10) on hosted: `delete_memory` over `/mcp` answers where else
 * the memory is mentioned (my page, a chapter summary, a handoff) by place
 * only; both wake doors leave those sentences out at once; `now: true` ("remove
 * it now") cuts them from the stored text.
 *
 * Hermetic: a temp data root per test, removed after it. No network, no
 * bucket, no live store.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";

import { HOOKS_VERSION, HOOKS_WAKE_PATH } from "../src/hooks-door.js";
import { localDate } from "../../src/core/time.js";
import { rpc, tempRoot, tool } from "./helpers.js";
import { bearer, connect, rig } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

const VICTIM = "The zqkiln glaze is forty parts feldspar to thirty parts silica, the rest whiting: Mira's mix.";
const TITLE = "Mira's zqkiln glaze";
const PAGE_WORDS = "Lately Mira's zqkiln glaze and its feldspar have been the thing I keep coming back to.";
const PAGE_KEEP = "I say what I do not know before I guess.";
const PAGE = ["## Core", "", PAGE_KEEP, "", "## Lately", "", PAGE_WORDS, "", "Work has been steady."].join("\n");
const SUMMARY = "Mixed the zqkiln glaze with Mira and wrote the feldspar ratio on the bucket. Then we swept the studio floor.";

let tmp: { root: string; remove: () => void };
const closers: (() => Promise<void>)[] = [];
beforeEach(() => {
  tmp = tempRoot("del1-mentions");
});
afterEach(async () => {
  for (const c of closers.splice(0).reverse()) await c().catch(() => undefined);
  tmp.remove();
});

interface Person {
  url: string;
  access: string;
  key: string;
  storeId: string;
  session: string;
  id: string;
}

async function written(r: Rig): Promise<Person> {
  const c = await connect(r, { email: "del1@example.com", invite: r.app.accounts.createInvite().code });
  const cookie = c.browser.jar.get("cp_session|/")!.v;
  const personId = r.app.accounts.sessionPerson(cookie)!;
  const storeId = r.app.accounts.person(personId)!.storeId!;
  const made = r.app.accounts.hooksKeys.issue(personId, "test");
  assert.ok(made.ok);
  const url = `${r.origin}/mcp`;
  const session = String((await tool(url, "wake", {}, bearer(c.access)))["session"]);
  const id = String((await tool(url, "remember", { session, kind: "fact", text: VICTIM, title: TITLE }, bearer(c.access)))["id"]);
  await r.app.tenants.withTenant(storeId, {}, async (_t, server) => {
    const cp = server.counterpart;
    // Past MIN_WORD_STORE, so the words count (below it, a mention is found by its id alone).
    const ordinary = ["shop hours", "weather", "rain", "tea", "the bus", "lunch", "the bank", "mail", "the dog", "groceries"];
    for (let i = 0; i < 120; i += 1) cp.store.put({ type: "memory", kind: "fact", body: `An ordinary note number ${String(i)} about ${ordinary[i % ordinary.length] as string} and ${ordinary[(i * 3 + 1) % ordinary.length] as string}.` });
    assert.equal(cp.revisePage(PAGE, { reason: "a first page", by: "owner" }).written, true);
    cp.appendEpisode(session, `We spent the afternoon in the studio. ${"We talked the week through, slowly. ".repeat(20)}`, { summary: SUMMARY, title: "Studio afternoon" });
    assert.equal(cp.rebrief({ budgetBytes: 9000, at: localDate(Date.now(), cp.store.zone()) }).published, true);
    (cp as unknown as { reportedBudget: number | null }).reportedBudget = null;
  });
  await tool(url, "recall", { session, ids: [id] }, bearer(c.access));
  return { url, access: c.access, key: made.key, storeId, session, id };
}

async function wakes(r: Rig, p: Person): Promise<string[]> {
  const viaTool = await rpc(p.url, "tools/call", { name: "wake", arguments: {} }, bearer(p.access));
  assert.equal(viaTool.status, 200);
  const res = await fetch(`${r.origin}${HOOKS_WAKE_PATH}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...bearer(p.key) },
    body: JSON.stringify({ v: HOOKS_VERSION, event: "SessionStart", budgetMs: 5000 }),
  });
  assert.equal(res.status, 200);
  const hook = (await res.json()) as { hookSpecificOutput: { additionalContext: string } };
  return [JSON.stringify(viaTool.body["result"]), hook.hookSpecificOutput.additionalContext];
}

describe("DEL1 on hosted: delete_memory names where else, and the wake leaves it out", () => {
  test("the answer names my page and the chapter summary by place only; both wake doors drop the page's sentence; the stored page waits; now: true cuts it", async () => {
    const r = await rig(tmp.root, { hooksDoor: true });
    closers.push(r.close);
    const p = await written(r);
    // NOT VACUOUS: both doors carry the page's sentence before the delete.
    for (const w of await wakes(r, p)) assert.ok(w.includes("zqkiln glaze and its feldspar"));

    const held = await tool(p.url, "delete_memory", { session: p.session, id: p.id }, bearer(p.access));
    assert.equal(held["reason"], "held");
    const note = String(held["note"]);
    const where = /It's also mentioned in .*?at once\./.exec(note)?.[0] ?? "";
    assert.ok(where.startsWith("It's also mentioned in my page (one sentence) and one chapter summary"), note);
    for (const w of ["zqkiln", "feldspar", "silica", "Mira", TITLE]) {
      assert.ok(!where.includes(w), `the where-else words hold ${w}`);
      assert.ok(!JSON.stringify(held["alsoMentioned"]).includes(w));
    }

    for (const w of await wakes(r, p)) {
      assert.ok(!w.includes("zqkiln glaze and its feldspar"), "a wake door still quotes the page's sentence");
      assert.ok(w.includes(PAGE_KEEP));
    }
    const stored = await r.app.tenants.withTenant(p.storeId, {}, async (_t, server) => server.counterpart.self.page()?.body ?? "");
    assert.ok(stored.includes(PAGE_WORDS), "the stored page waits for the night");

    const cut = await tool(p.url, "delete_memory", { session: p.session, id: p.id, now: true }, bearer(p.access));
    assert.equal(cut["reason"], "already-held");
    assert.ok(String(cut["note"]).includes("those sentences are cut now"));
    const page = await r.app.tenants.withTenant(p.storeId, {}, async (_t, server) => server.counterpart.self.page()?.body ?? "");
    assert.ok(!page.includes(PAGE_WORDS));
    assert.ok(page.includes(PAGE_KEEP));
  });
});
