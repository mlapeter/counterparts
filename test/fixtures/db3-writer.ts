/**
 * A SECOND PROCESS that writes while a dashboard serves (DB3 review): puts one memory on a chat's hold and
 * removes another as the owner, then exits. `test/dashboard-memo.test.ts` spawns it, so the dashboard's kept
 * bodies are invalidated by another connection's commit, as a live session's would be.
 * Usage: bun test/fixtures/db3-writer.ts <dir> <heldId> <removedId>
 */
import { Counterpart } from "../../src/core/counterpart.js";
import { holdForRemoval } from "../../src/core/removal-hold.js";
import { ownerRemoval } from "../../src/adapters/cli/removal.js";

const [dir, heldId, goneId] = process.argv.slice(2) as [string, string, string];
const c = Counterpart.open({ dir });
try {
  holdForRemoval(c.store, heldId);
  ownerRemoval(c.store, { targetId: goneId, actor: "owner", reason: "db3 writer", requestedAt: 0 });
} finally {
  c.close();
}
console.log("wrote");
