/**
 * SPIKE: the hosted server on this machine, with one invented account and the thin door. Everything from argv:
 *   bun server.ts <data root> <port> <setup file>
 * First run: signs the account up through the real sign-in link (kept in memory, no email), makes a key per computer
 * and writes them to the setup file. Later runs on the same data root serve the same account. Logs to stderr.
 */
import { existsSync, writeFileSync } from "node:fs";

import { openEmbedder } from "../../src/adapters/claude-code/index.js";
import { withEmbedderDefault } from "../../src/adapters/config.js";
import { createApp } from "../../hosted/src/app.js";
import { memoryMailer } from "../../hosted/src/egress.js";
import { callLine } from "../../hosted/src/main.js";
import { errorLine } from "../../hosted/src/server.js";
import { thinDoor } from "../../hosted/src/thin-door.js";
import { Browser, signInByLink } from "../../hosted/test/oauth-rig.js";
import type { Rig } from "../../hosted/test/oauth-rig.js";

const [dataRoot, portText, setupFile] = process.argv.slice(2) as [string, string, string];
if (dataRoot === undefined || !dataRoot.includes("two-computers-") || !(process.env["HOME"] ?? "").includes("two-computers-")) throw new Error("this spike runs only under its own temp folder and HOME");
const port = Number(portText);
const origin = `http://127.0.0.1:${portText}`;
const mail = memoryMailer();
const log = (line: string): void => void process.stderr.write(`[${new Date().toISOString()}] ${line.trimEnd()}\n`);
const app = createApp({
  dataRoot,
  publicOrigin: origin,
  mailer: mail,
  embedder: openEmbedder(withEmbedderDefault({})),
  cimdFetch: async () => new Response("no", { status: 404 }),
  onCall: (r) => log(callLine(r)),
  onError: (where, store, err) => log(errorLine(where, store, err)),
  spikeRoutes: (d) => [thinDoor({ ...d, log, perMinute: 10_000 })],
});
await app.start();
await new Promise<void>((r) => app.server.listen(port, "127.0.0.1", () => r()));
if (!existsSync(setupFile)) {
  const browser = new Browser(origin);
  await signInByLink({ app, origin, mail } as unknown as Rig, browser, "robin@example.com", "", "/account");
  const person = app.accounts["db"].get<{ id: string }>("SELECT id FROM people LIMIT 1");
  if (person === undefined) throw new Error("no account");
  const keys = ["computer A", "computer B"].map((label) => {
    const made = app.accounts.hooksKeys.issue(person.id, label);
    if (!made.ok) throw new Error(made.reason);
    return made;
  });
  writeFileSync(setupFile, JSON.stringify({ person: person.id, a: keys[0], b: keys[1] }), { mode: 0o600 });
}
log("ready");
process.once("SIGTERM", () => {
  void (async () => {
    app.server.close();
    app.server.closeAllConnections();
    await app.close();
    process.exit(0);
  })();
});
