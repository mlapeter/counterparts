/**
 * CARD AND SSN ON A HOSTED TENANT (2026-12-22). A card number and an SSN, through
 * the real `/mcp` door over a socket, into a real tenant's store: the memory
 * and the raw line keep the sentence, and no file of the tenant's holds
 * either. Hosted runs the same core, so the gate is the same one; this
 * proves the door.
 *
 * The local shape, and the other doors, are in `test/secrets-card-ssn.test.ts`.
 *
 * Hermetic: a temp root per test, removed after it.
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { createHostedServer } from "../src/server.js";
import type { Caller } from "../src/server.js";
import { Tenants, tenantDir } from "../src/tenants.js";
import { listen, storeId, tempRoot, tool } from "./helpers.js";

const CARD = "4111 1111 1111 1111";
const SSN = "123-45-6789";

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];

beforeEach(() => {
  tmp = tempRoot("card-ssn");
});

afterEach(async () => {
  for (const c of closers.splice(0).reverse()) await c();
  tmp.remove();
});

/** Every file under `at` that holds `needle`, as bytes. */
function filesHolding(at: string, needle: string): string[] {
  const out: string[] = [];
  const bytes = Buffer.from(needle, "utf8");
  const walk = (d: string): void => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (readFileSync(p).includes(bytes)) out.push(p);
    }
  };
  if (existsSync(at)) walk(at);
  return out;
}

describe("a hosted tenant's remember", () => {
  test("a card number and an SSN are stripped from the memory and the raw line, and the answer says so", async () => {
    const tenants = new Tenants({ root: join(tmp.root, "tenants"), embedder: null, spawner: () => ({ pid: 4242 }) });
    closers.push(() => tenants.closeAll());
    const caller: Caller = { personId: "person-a", storeId: storeId(), timeZone: "America/Denver" };
    const token = randomBytes(24).toString("base64url");
    const server = createHostedServer({
      tenants,
      publicOrigin: "https://app.counterparts.ai",
      authenticate: (t) => Promise.resolve(t === token ? caller : null),
    });
    const running = await listen(server);
    closers.push(() => running.close());
    const url = `${running.base}/mcp`;
    const headers = { authorization: `Bearer ${token}` };

    const out = await tool(
      url,
      "remember",
      { text: `Sam booked the lake cabin. The card is ${CARD} and the SSN on the form is ${SSN}, both for the deposit.` },
      headers,
    );
    assert.equal(out["stored"], true);
    assert.equal(out["removed"], "A card number and a Social Security number were removed before saving; the rest was kept.");

    const home = tenantDir(tenants.root, caller.storeId);
    const storeDir = join(home, "store");
    const spans = join(storeDir, "spans");
    const lines: string[] = [];
    for (const key of readdirSync(spans)) {
      const file = join(spans, key, "jots.jsonl");
      if (!existsSync(file)) continue;
      for (const line of readFileSync(file, "utf8").split("\n")) {
        if (line.length > 0) lines.push((JSON.parse(line) as { text: string }).text);
      }
    }
    assert.equal(lines.length, 1);
    assert.match(lines[0] ?? "", /The card is \[REDACTED:card-number\] and the SSN on the form is \[REDACTED:ssn\], both/);

    const read = await tool(url, "recall", { question: "Sam's lake cabin deposit", mode: "facts" }, headers);
    const text = JSON.stringify(read);
    assert.ok(text.includes("[REDACTED:card-number]"), "the memory says a card was there");
    assert.ok(!text.includes(CARD) && !text.includes(SSN));
    const titled = await tool(url, "remember", { text: "Sam keeps the cabin paperwork in the blue folder.", title: `Cabin card ${CARD}`, unresolved: true, settlesWhen: `the card ${CARD} clears` }, headers);
    assert.equal(titled["stored"], true, JSON.stringify(titled));
    assert.equal(titled["removed"], "A card number was removed before saving; the rest was kept.");
    // Refused outright: nothing of it stays either.
    const only = await tool(url, "remember", { text: CARD }, headers);
    assert.equal(only["stored"], false);
    assert.equal(only["removed"], "Nothing was saved: without a card number there was too little left to keep.");
    await tenants.closeAll();
    assert.deepEqual([...filesHolding(tmp.root, CARD), ...filesHolding(tmp.root, SSN)], []);
  });
});
