/** A card two computers each made before anybody wrote in it: the first birth stands, and so it does where the word of it comes under the card's own id, from a store that had taken the earlier one. Real stores; an invented name. Builder B. */
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { asWritten } from "../src/core/sync/as-written.js";
import { FakeLog } from "../src/core/sync/fake-log.js";
import { computer } from "./sync-d-fixture.js";

const NOON = Date.UTC(2026, 11, 1, 12);
const HOUR = 3_600_000;
const born = (day: number): string => `# Marisol\n\nBorn by mention on lived day ${String(day)}. Asserts nothing yet.\n`;

for (const [what, theirs, stands] of [["earlier", NOON, 2], ["later", NOON + 2 * HOUR, 3]] as const)
  test(`a birth ${what} than this computer's own, told under its own card's id`, async () => {
    const root = mkdtempSync(join(tmpdir(), "counterparts-sync-b-birth-"));
    const log = new FakeLog(() => NOON + 9 * HOUR);
    const [own, other] = [await computer(root, "own", log, NOON + HOUR), await computer(root, "other", log, NOON + 3 * HOUR)];
    try {
      const id = own.store.put({ type: "schema", kind: "entity", title: "Marisol", body: born(3), subjectKind: "person", meta: { role: "entity", name: "Marisol", aliases: [] } });
      const memory = { ...asWritten(own.store, id)!, body: born(2) };
      const { title, learnedOn, happenedOn, eventDate, occurredOn, saidBy, status, model, meta } = memory;
      const was = { title, learnedOn, happenedOn, eventDate, occurredOn, saidBy, status, model, meta, body: born(3), writtenAt: NOON + HOUR, archivedAt: NOON + 3 * HOUR, reason: "sync-joined" };
      other.did(() => undefined, () => [{ kind: "card.save", at: theirs, payload: { memory, name: "Marisol", aliases: [], earlier: [was] } }]);
      await other.send();
      await own.receive();
      expect(own.store.syncRead((t) => [...t.aside(), ...t.waiting()])).toEqual([]);
      expect(own.store.readProse(id).body).toBe(born(stands));
    } finally {
      for (const c of [own, other]) c.server.counterpart.close();
      rmSync(root, { recursive: true, force: true });
    }
  });
