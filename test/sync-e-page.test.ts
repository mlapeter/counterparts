/**
 * THE SELF PAGE WRITTEN ON MORE THAN ONE COMPUTER (`core/sync/page.ts`, builder E): on real stores, through the memory
 * server's own `self_page`. Invented words only. Hermetic: fresh folders per test, no network.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { FakeLog } from "../src/core/sync/fake-log.js";
import { pagesApart } from "../src/core/sync/page.js";
import { computer } from "./sync-d-fixture.js";
import type { Computer } from "./sync-d-fixture.js";

const NOON = Date.UTC(2026, 11, 1, 12);
const HOUR = 3_600_000;

let root: string;
let log: FakeLog;
let open: Computer[];
let clock: number;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "counterparts-sync-page-"));
  clock = NOON;
  log = new FakeLog(() => clock);
  open = [];
});
afterEach(() => {
  for (const c of open) c.server.counterpart.close();
  rmSync(root, { recursive: true, force: true });
});

async function add(name: string): Promise<Computer> {
  const c = await computer(root, name, log, clock);
  open.push(c);
  return c;
}
function pass(ms: number): void {
  clock += ms;
  for (const c of open) c.now = clock;
}
async function meet(...cs: Computer[]): Promise<void> {
  for (let i = 0; i < 2; i += 1) {
    for (const c of cs) await c.receive();
    for (const c of cs) await c.send();
  }
  for (const c of cs) await c.receive();
}
const sc = (r: { structuredContent?: Record<string, unknown> }): Record<string, unknown> => r.structuredContent ?? {};
async function page(c: Computer, body: string): Promise<void> {
  await c.server.call("self_page", {});
  const r = sc(await c.server.call("self_page", { body, reason: "kept up" }));
  if (r["stored"] !== true) throw new Error(JSON.stringify(r));
}
const body = (c: Computer): string | null => c.server.counterpart.self.page()?.body ?? null;
const history = (c: Computer): string[] => c.server.counterpart.self.pageVersions().map((v) => v.body ?? "");

describe("one page on two computers", () => {
  test("a page written on one is the other's too, with who wrote it, why and when", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    await page(a, "I keep the garden notes.");
    await meet(a, b);
    expect(body(b)).toBe("I keep the garden notes.");
    const [mine, theirs] = [a, b].map((c) => c.server.counterpart.self.page()!);
    expect(theirs).toMatchObject({ by: mine!.by, reason: "kept up", revisedOn: mine!.revisedOn });
    expect(b.store.row(theirs!.id)?.protected).toBe(1);
  });

  test("each change in turn, whichever computer made it, and nothing is left apart", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    await page(a, "I keep the garden notes.");
    await meet(a, b);
    pass(HOUR);
    await page(b, "I keep the garden notes, and the gate.");
    await page(b, "I keep the garden notes, the gate and the shed.");
    await meet(a, b);
    for (const c of [a, b]) {
      expect(body(c)).toBe("I keep the garden notes, the gate and the shed.");
      expect(history(c)).toEqual(["I keep the garden notes, and the gate.", "I keep the garden notes."]);
      expect(pagesApart(c.store)).toEqual([]);
    }
  });

  test("written on both before either heard: the later one stands on both, and the other is kept, in the history and for the night", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    await page(a, "I keep the garden notes.");
    await meet(a, b);
    pass(HOUR);
    await page(b, "I keep the garden notes. Ines taught me to prune.");
    pass(HOUR);
    await page(a, "I keep the garden notes. Odile likes them short.");
    await page(a, "I keep the garden notes. Odile likes them short and dated.");
    await meet(a, b);
    for (const c of [a, b]) {
      expect(body(c)).toBe("I keep the garden notes. Odile likes them short and dated.");
      expect(history(c)).toContain("I keep the garden notes. Ines taught me to prune.");
      expect(pagesApart(c.store).map((p) => ({ body: p.body, here: p.here }))).toEqual([{ body: "I keep the garden notes. Ines taught me to prune.", here: c === b }]);
      expect(c.store.syncRead((t) => t.clashes())?.some((x) => x.what === "page.apart")).toBe(true);
    }
    // A page written by somebody who had read the one that stands doesn't bring them together by itself.
    await page(b, "I keep the garden notes. Odile likes them short, dated, and kind.");
    await meet(a, b);
    for (const c of [a, b]) expect(pagesApart(c.store)).toHaveLength(1);
  });

  test("two counterparts that each had a page before they met: neither page is lost", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    await page(a, "I keep the garden notes.");
    pass(HOUR);
    await page(b, "I keep the kitchen accounts.");
    await meet(a, b);
    for (const c of [a, b]) {
      expect(body(c)).toBe("I keep the kitchen accounts.");
      expect(pagesApart(c.store).map((p) => p.body)).toEqual(["I keep the garden notes."]);
    }
  });

  test("the person clears it: it is clear everywhere, its history kept, and nothing waits for a night", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    await page(a, "I keep the garden notes.");
    await meet(a, b);
    pass(HOUR);
    await page(b, "I keep the garden notes, and the gate.");
    pass(HOUR);
    a.server.counterpart.self.clearPage({ reason: "starting over" });
    await meet(a, b);
    for (const c of [a, b]) {
      expect(body(c)).toBe(null);
      expect(history(c)).toContain("I keep the garden notes, and the gate.");
      expect(pagesApart(c.store)).toEqual([]);
    }
  });
});
