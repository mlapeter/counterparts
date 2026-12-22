/** `helpers.ts#freePort`: many test processes asking at once, beside ports already in use, each get ports nobody has. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { createServer } from "node:net";
import type { Server } from "node:net";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { scriptArgs } from "../../src/adapters/runtime.js";

const ASK = fileURLToPath(new URL("./fixtures/ask-ports.ts", import.meta.url));

test("8 processes asking for 50 ports each at once, with 100 of the range in use: 400 different ports, none in use, all of them opened; a process that has ended holds nothing", async () => {
  // In use by something that claimed nothing: every 60th port, on one address or the other.
  const busy = new Map<number, Server>();
  const children: ChildProcess[] = [];
  try {
    await Promise.all(
      Array.from({ length: 100 }, (_, i) => 20_000 + i * 60).map(
        (port, i) =>
          new Promise<void>((r) => {
            const s = createServer();
            s.once("error", () => r()); // someone else's: in use all the same
            s.listen(port, i % 2 === 0 ? "127.0.0.1" : "0.0.0.0", () => r());
            busy.set(port, s);
          }),
      ),
    );
    const given = await Promise.all(
      Array.from({ length: 8 }, () => {
        const c = spawn(process.execPath, [...scriptArgs(ASK), "50"], { stdio: ["pipe", "pipe", "pipe"] });
        children.push(c);
        return new Promise<number[]>((resolve, reject) => {
          let out = "";
          let err = "";
          c.stderr.on("data", (d: Buffer) => (err += d.toString()));
          c.stdout.on("data", (d: Buffer) => {
            out += d.toString();
            if (out.includes("\n")) resolve(JSON.parse(out) as number[]);
          });
          c.once("close", (code) => reject(new Error(`ended with ${String(code)}: ${err}`)));
        });
      }),
    );
    const ports = given.flat();
    assert.equal(ports.length, 400);
    assert.equal(new Set(ports).size, 400, "no port given twice");
    assert.deepEqual(ports.filter((p) => busy.has(p)), []);
    assert.ok(ports.every((p) => p >= 20_000 && p < 26_000));
    // Killed, so nothing of theirs tidies up: each port's claim (6000 above it) opens again.
    await Promise.all(children.map((c) => new Promise<void>((r) => (c.once("exit", () => r()), c.kill("SIGKILL")))));
    for (const p of ports) {
      const s = createServer();
      await new Promise<void>((r, no) => (s.once("error", no), s.listen(p + 6000, "127.0.0.1", () => r())));
      await new Promise<void>((r) => s.close(() => r()));
    }
  } finally {
    for (const c of children) c.kill("SIGKILL");
    for (const s of busy.values()) s.close();
  }
});
