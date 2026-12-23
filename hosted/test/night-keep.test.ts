/**
 * ON AUTOMATIC WITH NO CHOICE ON RECORD (2026-12-23, `src/adapters/mcp/night-settle.ts#asksToKeep`): accounts made
 * before December were given `auto`. They are asked whether to keep it, their nights running as they did. Through the
 * hosted server's real /mcp socket, days passing. Invented words.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { SETTLE_ASKED_KEY } from "../../src/adapters/mcp/night-settle.js";
import { claudeAiKeepLine, claudeAiNightLine } from "../../src/adapters/mcp/server-words.js";
import { DREAMING_CHOSEN_KEY } from "../../src/core/dream/index.js";
import { rig, runNight } from "./night-settle-rig.js";
import type { Rig } from "./night-settle-rig.js";

const KEEP = claudeAiKeepLine({ who: "the person" });
const RUN = "Run it now, before you reply";
/** An account from before December: automatic, as `beginNewInstall` wrote it, and no word of theirs. */
const given = async (): Promise<Rig> => {
  const r = await rig();
  await r.read((s) => s.counterpart.store.setMeta("dream.setting", "auto"));
  return r;
};
/** A day that owes a night, and what its first chat was told. `chatOn` can't be used: it knows the other lines only. */
const day = async (r: Rig, n: number, headers: Record<string, string> = {}): Promise<{ keep: boolean; runs: boolean; session: string; text: string }> => {
  await r.to(n - 0.75);
  await r.keepThree();
  await r.to(n);
  assert.equal(await r.due(), true, `day ${String(n)} owes a night`);
  const w = await r.call("wake", {}, headers);
  return { keep: w.text.includes(KEEP), runs: w.text.includes(RUN), session: String(w.out["session"]), text: w.text };
};
const set = async (r: Rig, session: string, value: string): Promise<string> => {
  const a = await r.call("dream", { phase: "setting", session, value });
  assert.equal(a.isError, false, a.text);
  return a.text;
};

describe("on automatic, with no choice on record", () => {
  test("no answer: asked on day 1, once more 90 days on, and never again; every day's night is still handed over, and nothing is set", async () => {
    const r = await given();
    const asked: number[] = [];
    for (const n of [1, 2, 8, 31, 89, 91, 92, 181, 300, 400]) {
      const c = await day(r, n);
      if (c.keep) asked.push(n);
      // The chat that asks isn't told to run the night; the next one that day is, as ever.
      assert.equal(c.runs, !c.keep, `day ${String(n)}`);
      if (c.keep) assert.ok((await r.call("wake")).text.includes(RUN), `day ${String(n)}'s night, handed to the next chat`);
    }
    assert.deepEqual(asked, [1, 91]);
    assert.equal(await r.setting(), "auto");
    assert.equal(await r.read((s) => s.counterpart.store.getMeta(DREAMING_CHOSEN_KEY)), undefined);
  });

  test("yes: kept as their choice, so it's never asked again, past the three months and past the log's own sweep", async () => {
    const r = await given();
    const c = await day(r, 1);
    assert.equal(c.keep, true);
    await set(r, c.session, "auto");
    await runNight(r, c.session);
    await r.read((s) => {
      const store = s.counterpart.store as unknown as { ops: { run: (q: string) => void } };
      store.ops.run("DELETE FROM events WHERE name = 'dream.ask'");
    });
    for (const n of [2, 95, 200]) {
      const next = await day(r, n);
      assert.deepEqual([next.keep, next.runs], [false, true], `day ${String(n)}`);
      assert.ok(next.text.includes(claudeAiNightLine({ setting: "auto", reflects: null, who: "the person" })), "today's own line");
    }
  });

  test("no: off, said so, no night after it and no question", async () => {
    const r = await given();
    const c = await day(r, 1);
    assert.match(await set(r, c.session, "off"), /No dreams/);
    for (const n of [2, 95]) {
      await r.to(n - 0.75);
      await r.keepThree();
      await r.to(n);
      const w = await r.call("wake");
      assert.doesNotMatch(w.text, /nightly sorting|call the dream tool|before you reply/);
    }
    assert.equal(await r.dreams(), 0);
  });

  test("someone who chose it in a chat before the record was kept apart: found in the log, and not asked", async () => {
    const r = await rig();
    await set(r, String((await r.call("wake")).out["session"]), "auto");
    await r.read((s) => {
      const store = s.counterpart.store as unknown as { ops: { run: (q: string, ...a: unknown[]) => void } };
      store.ops.run("DELETE FROM meta WHERE key = ?", DREAMING_CHOSEN_KEY);
    });
    const c = await day(r, 1);
    assert.deepEqual([c.keep, c.runs], [false, true]);
  });

  test("Gemini: not asked and not counted; claude.ai later that day is", async () => {
    const r = await given();
    const g = await day(r, 1, await r.connect("Gemini"));
    assert.deepEqual([g.keep, g.runs], [false, false]);
    assert.equal(await r.read((s) => s.counterpart.store.getMeta(SETTLE_ASKED_KEY)), undefined);
    assert.ok((await r.call("wake", {}, await r.connect("Anthropic/ClaudeAI"))).text.includes(KEEP));
  });

  test("a second chat that day isn't asked, and the words hold nothing that is untrue of them", async () => {
    const r = await given();
    const c = await day(r, 1);
    assert.equal(c.text.split(KEEP).length, 2, "once");
    assert.ok(!(await r.call("wake")).text.includes(KEEP));
    assert.doesNotMatch(KEEP, /nothing is sorted|haven't decided|never chose|didn't choose/i);
    assert.doesNotMatch(c.text, /haven't decided yet|Tell me if you'd rather I ask first/);
  });
});
