/** For free-port.test.ts: asks for `argv[2]` ports at once, opens each as a server would, says them, and holds them until its stdin ends. */
import { createServer } from "node:net";

import { freePort } from "../helpers.js";

const ports = await Promise.all(Array.from({ length: Number(process.argv[2]) }, () => freePort()));
// An EADDRINUSE here is an uncaught error: this process ends without its line.
await Promise.all(ports.map((port) => new Promise<void>((r) => createServer().listen(port, "0.0.0.0", () => r()))));
process.stdout.write(`${JSON.stringify(ports)}\n`);
process.stdin.resume();
process.stdin.once("end", () => process.exit(0));
