/**
 * A release ships the store format it carries: refused while
 * `SHIPPED_STORE_FORMAT` and `SCHEMA_VERSION` differ (`store/operational.ts`).
 *
 * Run by `npm publish` from a folder (`prepublishOnly`) and by CI's release job
 * before it packs: `npm publish <tarball>`, the way a release goes out, runs
 * no scripts, so the release job is the gate that counts.
 */
import { shippedFormatMismatch } from "../../src/core/store/operational.js";

const said = shippedFormatMismatch();
if (said !== null) {
  console.error(said);
  process.exit(1);
}
