/**
 * WHICH NIGHTS LOSE THEIR WORDS WITH A MEMORY (2027-01-01). A dream that was
 * shown the memory or changed it always does; one that only reads like it goes
 * by `core/likeness.ts`, asked here through the erase itself. No dream below was
 * shown the memory: it is saved after they began.
 */
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Counterpart } from "../src/core/counterpart.js";
import { CUT_MARK } from "../src/core/cut-night.js";
import { chaseRemoved } from "../src/core/store/owner-op-seam.js";

let dir: string;
let c: Counterpart;
let day = 12;
const at = (): number => Date.UTC(2026, 7, day, 12);
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "counterparts-erase-quoted-"));
  day = 12;
  c = Counterpart.open({ dir, identity: { name: "Mike" }, now: at, timeZone: "UTC" });
  for (let d = 1; d <= 12; d += 1) c.store.advanceClock(`2026-08-${String(d).padStart(2, "0")}`);
  for (const body of ["The kiln must cool for two hours.", "Batch jobs share a disk with the backups.", "The ferry leaves at seven on Fridays."]) put(body);
});
afterEach(() => {
  c.close();
  rmSync(dir, { recursive: true, force: true });
});

function put(body: string, title?: string): string {
  const born = c.store.livedDay();
  return c.store.put({ type: "memory", kind: "fact", body, ...(title === undefined ? {} : { title }), salience: { relevance: 0.5, emotional: 0, predictive: 0.5 }, physics: { birthDay: born, lastUsedDay: born } });
}
/** A night of its own, each on the next day. */
function dreamt(text: string): () => string | null {
  day += 1;
  c.store.advanceClock(`2026-08-${String(day)}`);
  for (const what of ["kiln", "ferry", "backup"]) put(`The ${what} was checked on day ${String(day)}.`);
  const session = `s-${String(Math.random())}`;
  const begun = c.dreams.begin({ session });
  if (!begun.ok) throw new Error(begun.reason);
  c.dreams.journal({ dream: begun.bundle.dream, session, title: "A night", text });
  return () => c.store.dream(begun.bundle.dream)?.journal ?? null;
}
function erase(id: string): void {
  for (const stage of ["requested", "dark"] as const) c.store.appendRemovalRecord({ memoryId: id, stage, actor: "owner", reason: "test" });
  chaseRemoved(c.store, id);
}

test("a night that quotes it loses the sentence, one that shares a phrase several other memories have keeps them", () => {
  const quoted = dreamt("Rain on glass. I heard that Ottilie sold her wedding ring to pay the vet, and a door shut.");
  const changed = dreamt("In the dream Ottilie has sold the wedding ring to pay for the vet, only I was told.");
  const everyday = dreamt("At the end of the day I had to carry the whole crate alone.");
  for (const what of ["soup", "silence", "the radio"]) put(`At the end of the day I like ${what}. At the end of the day I had it again.`);
  const id = put("Ottilie sold her wedding ring to pay the vet and told only me. At the end of the day I like to say nothing.");
  erase(id);
  expect(quoted()).toBe(`Rain on glass.\n\n${CUT_MARK}`);
  expect(changed()).toContain("redacted"); // one sentence is all it had
  expect(everyday()).toContain("the whole crate");
});

test("a title that several other memories have too is everybody's; one that is this memory's own is not", () => {
  const gate = dreamt("We walked past the garden gate and the swifts were out.");
  const job = dreamt("It was all about Tamsin's job, and the oven was cold.");
  for (const body of ["The garden gate needs paint.", "Someone left the garden gate open.", "The garden gate squeaks in the wind."]) put(body);
  erase(put("Jory broke the latch and blamed the boy next door.", "The garden gate"));
  erase(put("She was let go by the bakery.", "Tamsin's job"));
  expect(gate()).toContain("swifts");
  expect(job()).toContain("redacted");
});

test("the same title among two others is still found, and erasing them one by one leaves no night with it", () => {
  const gate = dreamt("We walked past the garden gate and the swifts were out.");
  const ids = ["It needs paint.", "It was left open.", "It squeaks.", "Jory broke it."].map((body) => put(body, "The garden gate"));
  erase(ids[0] as string);
  expect(gate()).toContain("swifts");
  erase(ids[1] as string);
  expect(gate()).toContain("redacted");
});
