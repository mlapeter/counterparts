/**
 * CLAUDE.AI'S LIST AND RESULTS, BEFORE AND AFTER (2026-12-26): its directory listing is live, so what ChatGPT's
 * listing changed must not reach it. `fixtures/claude-ai-before.json` was written by this same scenario on the commit
 * before that change (named in it); every result, both copies, must hash the same now, ids aside.
 *
 * A LATER, MEANT change to claude.ai's words fails here too. Look at what moved, then write the fixture again:
 *   WRITE_CLAUDE_AI_BEFORE=<commit> bun test ./test/claude-ai-unchanged.test.ts
 * (`DUMP_CLAUDE_AI=<file>` writes the normalised text, to diff two commits.)
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";

import { days, world } from "./chatgpt-listing-scenario.js";
import { tempRoot } from "./helpers.js";

const FIXTURE = new URL("./fixtures/claude-ai-before.json", import.meta.url);

/** Ids are random: each becomes its order of first sight, a session's short form with it. */
function normaliser(): (s: string) => string {
  const seen = new Map<string, string>();
  const name = (id: string, kind: string): string => {
    if (!seen.has(id)) seen.set(id, `<${kind}${String(seen.size)}>`);
    return seen.get(id) as string;
  };
  return (s) =>
    s
      .replace(/\b([0-9a-f]{8})(-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/g, (_m, head: string) => `${name(head, "session")}-long`)
      .replace(/\b(mem|epi|sch|drm|rfl|st|sess)_[0-9a-f]{8,}\b/g, (m, kind: string) => name(m, kind))
      .replace(/\b[0-9a-f]{8}\b/g, (m) => seen.get(m) ?? m);
}

test("a claude.ai connection gets the tool list and every result it got before", async () => {
  const tmp = tempRoot("claude-ai-unchanged");
  const w = await world(tmp.root);
  try {
    const claude = await w.as("claude-ai");
    const norm = normaliser();
    const got: Record<string, string> = { "tools/list": JSON.stringify(await claude.rpc("tools/list", {})) };
    for (const { step, result } of await days(w, claude)) {
      // The night's bundles list ties in the order of random ids, so no two runs hash alike: `chatgpt-results.test.ts`
      // compares those with what the engine answered, and the manual, a document that changes with most releases.
      if (!["dream", "reflect", 'recall "manual"'].includes(step)) got[step] = norm(JSON.stringify(result));
    }
    if (process.env["DUMP_CLAUDE_AI"] !== undefined) writeFileSync(process.env["DUMP_CLAUDE_AI"], JSON.stringify(got, null, 1));
    const hashes = Object.fromEntries(Object.entries(got).map(([k, v]) => [k, createHash("sha256").update(v).digest("hex").slice(0, 32)]));
    const write = process.env["WRITE_CLAUDE_AI_BEFORE"];
    if (write !== undefined) writeFileSync(FIXTURE, `${JSON.stringify({ commit: write, results: hashes }, null, 2)}\n`);
    assert.deepEqual(hashes, (JSON.parse(readFileSync(FIXTURE, "utf8")) as { results: unknown }).results);
  } finally {
    await w.r.close();
    tmp.remove();
  }
});
