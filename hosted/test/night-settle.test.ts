/**
 * THE STANDING QUESTION, OVER DAYS (2026-12-23, `src/adapters/mcp/night-settle.ts`), through the hosted server's real
 * /mcp socket with a chat every day and a night due on each (asserted, `night-settle-rig.ts`): asked once, silent for a
 * week, asked again, silent for a month, then monthly; and nothing sorted without a yes. The answers are in
 * `night-settle-answers.test.ts`.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { SETTLE_ASKED_KEY } from "../../src/adapters/mcp/night-settle.js";
import { claudeAiSettleLine } from "../../src/adapters/mcp/server-words.js";
import { rig } from "./night-settle-rig.js";

const QUESTION = claudeAiSettleLine({ who: "the person" });

const row = async (r: Awaited<ReturnType<typeof rig>>): Promise<unknown> => JSON.parse((await r.read((s) => s.counterpart.store.getMeta(SETTLE_ASKED_KEY))) ?? "null");

describe("someone who never answers", () => {
  test("a chat a day for 70 days: asked on days 1, 8, 38 and 68, and on no other; a second chat that day isn't asked; no night ever runs, and nothing is set", async () => {
    const r = await rig();
    const asked: number[] = [];
    for (let day = 1; day <= 70; day += 1) {
      const c = await r.chatOn(day);
      if (c.said === "settle") {
        asked.push(day);
        assert.equal(c.text.split(QUESTION).length, 2, "said once");
        const again = await r.call("wake");
        assert.equal(again.text.includes(QUESTION), false, "a second chat that day");
      } else {
        assert.equal(c.said, "nothing", `day ${String(day)}`);
        // A quiet day claims nothing: it's still free for their routine, or their word.
        assert.equal(await r.read((s) => s.counterpart.store.dreamAsk(s.counterpart.store.today())), undefined);
      }
    }
    assert.deepEqual(asked, [1, 8, 38, 68]);
    assert.equal(await r.dreams(), 0);
    assert.equal(await r.setting(), undefined);
    assert.deepEqual(await row(r), { asks: 4, last: "2026-05-09" });
  });

  test("away when the week is up: asked at the first chat back that owes a night, and the month counts from there", async () => {
    const r = await rig();
    assert.equal((await r.chatOn(1)).said, "settle");
    assert.equal((await r.chatOn(20)).said, "settle");
    assert.equal((await r.chatOn(27)).said, "nothing");
    assert.equal((await r.chatOn(49)).said, "nothing");
    assert.equal((await r.chatOn(50)).said, "settle");
  });

  test("a paused place: nothing asked and nothing counted; back on, it's asked", async () => {
    const r = await rig();
    await r.keepThree();
    await r.to(1);
    assert.equal(await r.due(), true);
    assert.equal((await r.call("scope", { mode: "pause" })).isError, false);
    const paused = await r.call("wake");
    assert.match(paused.text, /paused/);
    assert.equal(paused.text.includes(QUESTION), false);
    assert.equal(await row(r), null);
    await r.call("scope", { mode: "resume" });
    assert.equal((await r.call("wake")).text.includes(QUESTION), true);
    assert.deepEqual(await row(r), { asks: 1, last: "2026-03-03" });
  });

  test("the hooks door's wake: carried, but counted only once the hook says it was delivered", async () => {
    const r = await rig();
    await r.keepThree();
    await r.to(1);
    const hook = (commit: boolean): Promise<string> =>
      r.read((s) => {
        const w = s.hookWake();
        if (commit) w.commit();
        return JSON.stringify(w.result.content);
      });
    assert.equal(JSON.parse(await hook(false))[0].text.includes(QUESTION), true);
    assert.equal(await row(r), null);
    assert.equal(JSON.parse(await hook(true))[0].text.includes(QUESTION), true, "a wake nobody got is asked again");
    assert.deepEqual(await row(r), { asks: 1, last: "2026-03-03" });
    assert.equal(JSON.parse(await hook(true))[0].text.includes(QUESTION), false);
  });

  test("Gemini, whose chat can't run a night: not told one \"will run\", and not counted as asked; claude.ai that day is asked", async () => {
    const r = await rig();
    assert.equal((await r.chatOn(1, await r.connect("Gemini"))).said, "nothing");
    assert.equal(await row(r), null);
    const claude = await r.call("wake", {}, await r.connect("claude-ai"));
    assert.equal(claude.text.includes(QUESTION), true);
  });
});
