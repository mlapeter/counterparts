/**
 * THE STANDING QUESTION, ANSWERED (2026-12-23, `src/adapters/mcp/night-settle.ts`), through the hosted server's real
 * /mcp socket, days passing: yes, no, just this once, "ask me each day", a mind changed, someone asked daily by the
 * version before this one, and back again. The days with no answer are in `night-settle.test.ts`.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { SETTLE_ASKED_KEY } from "../../src/adapters/mcp/night-settle.js";
import { rig, runNight } from "./night-settle-rig.js";

const set = async (r: Awaited<ReturnType<typeof rig>>, session: string, value: string): Promise<void> => {
  const a = await r.call("dream", { phase: "setting", session, value });
  assert.equal(a.isError, false, a.text);
};

describe("an answer settles it", () => {
  test("yes: that night runs, and each later day's first chat runs its own, unasked", async () => {
    const r = await rig();
    const c = await r.chatOn(1);
    assert.equal(c.said, "settle");
    assert.equal(await r.dreams(), 0, "nothing before the yes");
    await set(r, c.session, "auto");
    await runNight(r, c.session);
    for (const day of [2, 3, 9, 40]) {
      const next = await r.chatOn(day);
      assert.equal(next.said, "runs", `day ${String(day)}`);
      await runNight(r, next.session);
    }
    assert.equal(await r.dreams(), 5);
  });

  test("no: never asked again, past the week and the month, and a launch is refused; \"dreams on\" brings it back", async () => {
    const r = await rig();
    const c = await r.chatOn(1);
    await set(r, c.session, "off");
    let last = c.session;
    for (const day of [2, 8, 9, 39, 70]) {
      await r.to(day - 1);
      await r.keepThree();
      await r.to(day);
      const woke = await r.call("wake");
      last = String(woke.out["session"]);
      assert.doesNotMatch(woke.text, /by myself from now on|dreaming asks first|call the dream tool/, `day ${String(day)}`);
    }
    const launch = await r.call("dream", { phase: "launch", session: last });
    assert.equal(launch.out["reason"], "dreaming-off");
    assert.equal(await r.dreams(), 0);
    await set(r, last, "auto");
    assert.equal((await r.chatOn(71)).said, "runs");
  });

  test("just this once: that night runs and nothing is set, so it comes back in a week, not the next day", async () => {
    const r = await rig();
    await runNight(r, (await r.chatOn(1)).session);
    assert.equal(await r.setting(), undefined);
    assert.equal((await r.chatOn(2)).said, "nothing");
    assert.equal((await r.chatOn(8)).said, "settle");
  });

  test("a yes that comes days later, on a quiet day, works the same", async () => {
    const r = await rig();
    await r.chatOn(1);
    const c = await r.chatOn(4);
    assert.equal(c.said, "nothing");
    await set(r, c.session, "auto");
    await runNight(r, c.session);
    assert.equal((await r.chatOn(5)).said, "runs");
  });

  test("a mind changed: yes, then \"ask first\" is asked each day; then \"no dreams\"; then on again. The standing question never returns", async () => {
    const r = await rig();
    await set(r, (await r.chatOn(1)).session, "auto");
    const two = await r.chatOn(2);
    assert.equal(two.said, "runs");
    await set(r, two.session, "ask");
    assert.equal((await r.chatOn(3)).said, "daily");
    const four = await r.chatOn(4);
    assert.equal(four.said, "daily");
    await set(r, four.session, "off");
    await r.to(5);
    const five = await r.call("wake");
    assert.doesNotMatch(five.text, /by myself from now on|dreaming asks first|call the dream tool/);
    await set(r, String(five.out["session"]), "auto");
    assert.equal((await r.chatOn(40)).said, "runs");
  });

  test("their own routine runs the night with no answer given, as before, and that day's chat isn't asked", async () => {
    const r = await rig();
    await r.keepThree();
    await r.to(1);
    await runNight(r, String((await r.call("wake", { night: true })).out["session"]));
    assert.doesNotMatch((await r.call("wake")).text, /by myself from now on/);
    assert.equal(await r.read((s) => s.counterpart.store.getMeta(SETTLE_ASKED_KEY)), undefined);
  });

  test("a night they said yes to once and that was cut off is offered to finish in the daily words, not as the standing question", async () => {
    const r = await rig();
    const c = await r.chatOn(1);
    assert.equal((await r.call("dream", { phase: "launch", session: c.session })).isError, false);
    await r.to(1 + 1 / 24);
    assert.match((await r.call("wake")).text, /dreaming asks first\. After you answer the person, ask once, in one plain sentence of your own/);
  });
});

describe("someone already on ask when this ships", () => {
  test("asked each day before, never chose: the standing question at the next night due, then the week. Its one row, dropped or kept, changes no setting, so the version before asks daily as it did", async () => {
    const r = await rig();
    // The version before: the option off, on this very store.
    const daily = (on: boolean): Promise<void> => r.read((s) => void ((s as unknown as { settleNight: boolean }).settleNight = !on));
    await daily(true);
    for (const day of [1, 2, 3]) assert.equal((await r.chatOn(day)).said, "daily");
    await daily(false);
    assert.equal((await r.chatOn(4)).said, "settle");
    assert.equal((await r.chatOn(5)).said, "nothing");
    // Rolled back: as it was. Forward again: the week still counts from day 4.
    await daily(true);
    assert.equal((await r.chatOn(6)).said, "daily");
    assert.equal(await r.setting(), undefined);
    await daily(false);
    assert.equal((await r.chatOn(7)).said, "nothing");
    assert.equal((await r.chatOn(11)).said, "settle");
  });
});
