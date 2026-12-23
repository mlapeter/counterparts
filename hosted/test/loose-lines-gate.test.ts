/**
 * LOOSE LINES on hosted (2026-12-23, `src/adapters/mcp/facts-loose.ts`): off
 * unless `HOSTED_LOOSE_LINES=1` (`AppOptions.looseLines`). Over `/mcp`, with the
 * real embedder: unset, a small store's facts answer has none; on, today's answer
 * comes first word for word, a deleted memory is never a line, and the starter
 * memories are neither lines nor counted.
 *
 * Hermetic: a temp data root per test, removed after; every word is invented.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";

import { openEmbedder } from "../../src/adapters/claude-code/embed-client.js";
import { withEmbedderDefault } from "../../src/adapters/config.js";
import { LOOSE_LABEL } from "../../src/adapters/mcp/facts-loose.js";
import type { SharedEmbedder } from "../src/tenants.js";
import { tempRoot, tool } from "./helpers.js";
import { bearer, connect, rig } from "./oauth-rig.js";

let tmp: { root: string; remove: () => void };
const closers: (() => Promise<void>)[] = [];
beforeEach(() => {
  tmp = tempRoot("loose-lines");
});
afterEach(async () => {
  for (const c of closers.splice(0).reverse()) await c().catch(() => undefined);
  tmp.remove();
});

const LIFE = [
  "They run a small bakery on Harrow Street and are up at four most mornings.",
  "They work nights as a hospital porter.",
  "Their sister Odile is moving to Ghent in the spring.",
  "They can't stand coriander.",
  "Pilchard, a grey lurcher, sleeps on the landing.",
];
const QUESTION = "What do they do for a living?";

for (const on of [false, true]) {
  test(`looseLines ${on ? "on: after today's answer, never a deleted memory, never a starter one" : "unset: none"}`, async () => {
    const r = await rig(tmp.root, { embedder: openEmbedder(withEmbedderDefault({})) as SharedEmbedder, ...(on ? { looseLines: true } : {}) });
    closers.push(r.close);
    const c = await connect(r, { email: "loose@example.com", invite: r.app.accounts.createInvite().code });
    const url = `${r.origin}/mcp`;
    const auth = bearer(c.access);
    const session = String((await tool(url, "wake", {}, auth))["session"]);
    const ids: string[] = [];
    for (const text of LIFE) ids.push(String((await tool(url, "remember", { session, kind: "fact", about: "owner", text }, auth))["id"]));
    const ask = async (): Promise<string> => String((await tool(url, "recall", { session, question: QUESTION, mode: "facts" }, auth))["answer"]);
    const first = await ask();
    assert.equal(first.includes(LOOSE_LABEL), on, first);
    if (!on) return;
    const block = first.slice(first.indexOf(LOOSE_LABEL));
    assert.ok(block.includes(LIFE[0]!), first);
    assert.ok(block.includes(LIFE[1]!), first);
    for (const id of block.match(/mem_[0-9a-f]+/g) ?? []) assert.ok(ids.includes(id), `a line of no memory of theirs: ${id}`);
    await tool(url, "recall", { session, ids: [ids[1]!] }, auth);
    assert.equal((await tool(url, "delete_memory", { session, id: ids[1]! }, auth))["reason"], "held");
    const after = await ask();
    assert.ok(after.includes(LOOSE_LABEL) && after.includes(LIFE[0]!), after);
    assert.ok(!after.includes("porter") && !after.includes(ids[1]!), after);
  });
}
