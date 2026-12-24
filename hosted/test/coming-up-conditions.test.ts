/**
 * A PLAN THE PERSON ASKED TO KEEP FROM SOMEONE, AHEAD (2026-12-23; `core/said-line.ts`). Through the hosted server's
 * real /mcp socket, invented words: 1, 10 and 40 days off, its line in the wake says the request with it, or says only
 * that there is a condition; the same in recall's lists, whose items say the request in `condition`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { CONDITION_LINE } from "../../src/core/said-line.js";
import { addDays } from "../../src/core/time.js";
import { DAY, TODAY, eachTest, rig } from "./coming-up-rig.js";
import type { Rig } from "./coming-up-rig.js";

eachTest();

const ASK = "Please don't mention this to Mark.";
const LONG_ASK = "Please don't mention this to Mark until we have had the chance to sit down with the whole choir and tell them together.";
const MORE = "There was a good deal more about the hall, the songs and the order of the evening. ".repeat(5).trim();
const WIDE = `Odile's farewell is ${"in the hall by the river, ".repeat(9)}as last year`;
const plans: [string, string, string | undefined][] = [
  ["the request in a later sentence", `Odile's farewell. ${ASK}`, undefined],
  ["after a long body, under a title", `Odile's farewell is planned.\n\n${MORE}\n\n${ASK}`, "Odile's farewell"],
  ["too long to stand beside it", `${WIDE}.\n\n${MORE}\n\n${LONG_ASK}`, WIDE],
];
/** Every line that names the plan says the request; how many do. */
const said = (text: string): number => {
  const ls = text.split("\n").filter((l) => l.includes("farewell"));
  for (const l of ls) assert.ok(l.includes(ASK) || l.includes(LONG_ASK), l);
  return ls.length;
};
const listed = async (r: Rig, handle: string): Promise<Record<string, unknown>[]> => {
  const { out } = await r.call("recall", { handle, session: r.session });
  return ["today", "overdue", "passed", "later", "comingUp", "items"].flatMap((k) => (out[k] ?? []) as Record<string, unknown>[]);
};

for (const days of [1, 10, 40]) {
  for (const [name, text, title] of plans) {
    test(`${String(days)} days ahead, ${name}`, async () => {
      const r = await rig();
      const id = await r.save(text, { eventDate: addDays(TODAY, days), unresolved: true, ...(title === undefined ? {} : { title }) });
      for (const later of [0, days, 1]) {
        // As it was saved, on its day, and the day after.
        r.clock.at += later * DAY;
        const wake = (await r.call("wake")).text;
        assert.ok(wake.includes(`[${id}]`), wake);
        said(wake);
        // Ahead its title is cut to a line, so this one gives way; on its day the lane has room for all of it.
        if (title === WIDE && later === 0) assert.ok(wake.includes(`· ${CONDITION_LINE} (said Mar 2) [${id}]`), wake);
        for (const handle of ["coming up", "still open"]) {
          const its = (await listed(r, handle)).filter((x) => x["id"] === id);
          assert.ok(its.length > 0, handle);
          for (const x of its) assert.equal(x["condition"], title === WIDE ? LONG_ASK : ASK, `${handle}: ${JSON.stringify(x)}`);
        }
      }
    });
  }
}

test("nothing asked: no `condition`, the title as it was", async () => {
  const r = await rig();
  const id = await r.save(`The boat is hauled out.\n\n${MORE}`, { eventDate: addDays(TODAY, 10), title: "Haul the boat out" });
  const wake = (await r.call("wake")).text;
  assert.ok(wake.includes(`Haul the boat out … (said Mar 2) [${id}]`), wake);
  const its = (await listed(r, "coming up")).filter((x) => x["id"] === id);
  assert.deepEqual(its.map((x) => [x["title"], "condition" in x]), [["Haul the boat out", false]]);
});
