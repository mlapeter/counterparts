/**
 * TWO ERASES AT ONCE, EACH A REAL PROCESS (2027-01-01). They share one index and one note that it is owed something, and
 * the first to finish must not clear it for the other. What is asked each time: a memory said to be `complete` has no
 * word left in any file, and the next clean-up finishes the ones that aren't. Invented words, a temp folder; the two
 * wait for each other at files, never on a clock.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ownerRemoval, sweepHeldRemovals } from "../src/adapters/cli/removal.js";
import { CLAIM_LEASE_MS } from "../src/core/removal-hold.js";
import { Store, indexOwedSince } from "../src/core/store/index.js";

let root: string;
let procs: Bun.Subprocess[];
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "counterparts-two-erases-"));
  procs = [];
});
afterEach(async () => {
  for (const p of procs) p.kill("SIGKILL");
  await Promise.all(procs.map((p) => p.exited));
  rmSync(root, { recursive: true, force: true });
});

const embed = (text: string): number[] => {
  const v = Array.from({ length: 32 }, (_, i) => 0.01 * (i + 1));
  for (let i = 0; i < text.length; i++) v[i % 32]! += text.charCodeAt(i) / 1000;
  return v;
};
const store = (): Store => Store.open({ dir: join(root, "store"), snapshotsDir: join(root, "snaps"), timeZone: "UTC", embed });

interface Doomed {
  readonly id: string;
  readonly mark: string;
  readonly vectors: readonly Buffer[];
}

/** Nothing in common, or one's erase would blank the other's reflection too. */
const SAID: Record<string, string> = {
  amber: "The ladder behind the cider press belongs to",
  birch: "On market days somebody always parks across from",
  cedar: "Two kites were lost last August over at",
};

/** Each memory with a reflection that quotes it, whose own words and vector have to go as well. */
function made(names: readonly string[]): Doomed[] {
  const s = store();
  for (let i = 0; i < 30; i++) s.put({ type: "memory", kind: "fact", body: `Note number ${String(i)} about the orchard.` });
  const out = names.map((name, i): Doomed => {
    const mark = `${name}markvz`;
    const body = `${SAID[name]!} ${mark}.`;
    const id = s.put({ type: "memory", kind: "fact", body });
    const entry = s.put({ type: "memory", kind: "fact", title: `Reflected: ${name}`, body: `It came back to me. ${body}` });
    const rfl = `rfl_${String(i).padStart(12, "0")}`;
    s.openReflection({ id: rfl, day: s.livedDay(), questions: ["What stayed?"], shown: [id] });
    s.updateReflection(rfl, { state: "reflected", entry: `It came back to me. ${body}`, entryId: entry, cites: [id] });
    return { id, mark, vectors: [id, entry].map((x) => Buffer.from(s["cache"].get<{ vec: Uint8Array }>("SELECT vec FROM embeddings WHERE memory_id = ?", x)!.vec)) };
  });
  s.close();
  return out;
}

type Point = "dark" | "chased" | "indexing" | "indexed";

/** One erase in a process of its own, which stops at each of these points until it is let on. */
class Eraser {
  private readonly proc: Bun.Subprocess<"ignore", "pipe", "pipe">;
  private readonly what: Doomed;
  constructor(what: Doomed, stops: readonly Point[]) {
    this.what = what;
    const script = join(root, `${what.id}.ts`);
    const src = (p: string): string => JSON.stringify(join(import.meta.dir, "../src", p));
    writeFileSync(script, `
      import { existsSync, writeFileSync } from "node:fs";
      import { Store } from ${src("core/store/index.ts")};
      import { ownerRemoval } from ${src("adapters/cli/removal.ts")};
      const embed = ${embed.toString()};
      const nap = new Int32Array(new SharedArrayBuffer(4));
      const stop = (at) => {
        if (!${JSON.stringify(stops)}.includes(at)) return;
        writeFileSync(${JSON.stringify(join(root, what.id))} + ".at." + at, "");
        while (!existsSync(${JSON.stringify(join(root, what.id))} + ".go." + at)) Atomics.wait(nap, 0, 0, 5);
      };
      const s = Store.open({ dir: ${JSON.stringify(join(root, "store"))}, snapshotsDir: ${JSON.stringify(join(root, "snaps"))}, timeZone: "UTC", embed });
      const transaction = s.cache.transaction.bind(s.cache);
      const real = s.reindexSince.bind(s);
      s.reindexSince = function* (m) {
        // Every row read in one piece, and the index still this one's alone.
        s.pieceMs = Infinity;
        let depth = 0;
        s.cache.transaction = (fn) => transaction(() => { depth += 1; const r = fn(); depth -= 1; if (depth === 0) stop("indexing"); return r; });
        const r = yield* real(m);
        s.cache.transaction = transaction;
        stop("indexed");
        return r;
      };
      const out = ownerRemoval(s, { targetId: ${JSON.stringify(what.id)}, actor: "owner", reason: "asked", requestedAt: Date.now() }, {
        onEvent: (name, data) => { if (name === "cli.removal.stage") stop(data.stage); },
      });
      console.log(JSON.stringify(out.unchased));
      s.close();`);
    this.proc = Bun.spawn([process.execPath, script], { stdin: "ignore", stdout: "pipe", stderr: "pipe" });
    procs.push(this.proc);
  }
  async reached(at: Point): Promise<void> {
    while (!existsSync(join(root, `${this.what.id}.at.${at}`))) {
      if (this.proc.exitCode !== null) throw new Error(`ended before ${at}: ${await new Response(this.proc.stderr).text()}`);
      await Bun.sleep(5);
    }
  }
  go(at: Point): void {
    writeFileSync(join(root, `${this.what.id}.go.${at}`), "");
  }
  async done(): Promise<string[]> {
    const [out, err] = [await new Response(this.proc.stdout).text(), await new Response(this.proc.stderr).text()];
    await this.proc.exited;
    if (this.proc.exitCode !== 0) throw new Error(err);
    return JSON.parse(out) as string[];
  }
  async killed(): Promise<void> {
    this.proc.kill("SIGKILL");
    await this.proc.exited;
  }
}

const files = (): { name: string; bytes: Buffer }[] =>
  (readdirSync(join(root, "store"), { recursive: true, withFileTypes: true }) as unknown as { name: string; parentPath: string; isFile(): boolean }[])
    .filter((f) => f.isFile())
    .map((f) => ({ name: f.name, bytes: readFileSync(join(f.parentPath, f.name)) }));
const left = (d: Doomed): string[] => files().flatMap((f) => [d.mark, ...d.vectors].filter((x) => f.bytes.includes(x)).map(() => f.name));

/** What a record says now, and that it is so; then the clean-up an hour later, after which nothing of any is left and each says so. */
function thenFinished(all: readonly Doomed[]): void {
  const s = store();
  const last = (d: Doomed): string => s.removalRecord(d.id).at(-1)!.stage;
  for (const d of all) if (last(d) === "complete" && !/unchased/.test(s.removalRecord(d.id).at(-1)!.reason ?? "")) expect([d.mark, left(d)]).toEqual([d.mark, []]);
  sweepHeldRemovals(s, { now: Date.now() + 2 * CLAIM_LEASE_MS });
  expect(all.map((d) => [d.mark, last(d), left(d)])).toEqual(all.map((d) => [d.mark, "complete", []]));
  expect(indexOwedSince(s)).toBeNull();
  expect(s.search("orchard", 50)).toHaveLength(30);
  s.close();
}

describe("two erases at once", () => {
  test("the second to begin finishes first, and the first is killed before the index", async () => {
    const [a, b] = made(["amber", "birch"]) as [Doomed, Doomed];
    const [A, B] = [new Eraser(a, ["dark", "chased"]), new Eraser(b, ["dark"])];
    await A.reached("dark");
    await B.reached("dark");
    B.go("dark");
    expect(await B.done()).toEqual([]);
    // Only now are the first one's words out of its row.
    A.go("dark");
    await A.reached("chased");
    await A.killed();
    thenFinished([a, b]);
  }, 30_000);

  test("the first has read every row when the second blanks its own; the second is killed waiting for the index", async () => {
    const [a, b] = made(["amber", "birch"]) as [Doomed, Doomed];
    const B = new Eraser(b, ["dark", "chased"]);
    await B.reached("dark");
    const A = new Eraser(a, ["indexing"]);
    await A.reached("indexing");
    B.go("dark");
    await B.reached("chased");
    await B.killed();
    A.go("indexing");
    expect(await A.done()).toEqual([]);
    expect(left(b)).not.toEqual([]);
    thenFinished([a, b]);
  }, 30_000);

  test("the same with nobody killed: the second can't have the index, gives up, and says so", async () => {
    const [a, b] = made(["amber", "birch"]) as [Doomed, Doomed];
    const B = new Eraser(b, ["dark"]);
    await B.reached("dark");
    const A = new Eraser(a, ["indexing"]);
    await A.reached("indexing");
    B.go("dark");
    expect(await B.done()).toContain("cache");
    A.go("indexing");
    await A.done();
    thenFinished([a, b]);
  }, 60_000);

  test("one blanks its row while the other is between the index and its end", async () => {
    const [a, b] = made(["amber", "birch"]) as [Doomed, Doomed];
    const A = new Eraser(a, ["indexed"]);
    await A.reached("indexed");
    const B = new Eraser(b, ["chased"]);
    await B.reached("chased");
    A.go("indexed");
    await A.done();
    await B.killed();
    thenFinished([a, b]);
  }, 30_000);
});

describe("three at once, their rows all blank before any has the index", () => {
  for (const order of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]] as const) {
    test(`finishing in the order ${order.map((i) => i + 1).join(", ")}, the last killed instead`, async () => {
      const all = made(["amber", "birch", "cedar"]);
      const P = all.map((d) => new Eraser(d, ["chased"]));
      for (const p of P) await p.reached("chased");
      for (const i of order.slice(0, 2)) {
        P[i]!.go("chased");
        expect(await P[i]!.done()).toEqual([]);
      }
      await P[order[2]]!.killed();
      thenFinished(all);
    }, 30_000);
  }
});

test("an erase with nobody beside it is a small one, and so is the one after it", () => {
  const all = made(["amber", "birch"]);
  const s = store();
  const whole: boolean[] = [];
  const real = s.reindexSince.bind(s);
  s.reindexSince = function* (m) {
    const r = yield* real(m);
    whole.push(r.rebuilt);
    return r;
  };
  for (const d of all) ownerRemoval(s, { targetId: d.id, actor: "owner", reason: "asked", requestedAt: Date.now() });
  expect([whole, indexOwedSince(s)]).toEqual([[false, false], null]);
  s.close();
});
