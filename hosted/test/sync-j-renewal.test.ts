/**
 * TWO PROGRAMS OF ONE COMPUTER RENEW ITS SIGN-IN AT ONCE, and the computer goes off in between (builder J): D's worker and
 * command (`src/adapters/sync/http-log.ts`) against B's own account server, where each was tried against an invented other
 * side before. Invented people and text. Hermetic.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";

import type { FetchLike } from "../../src/adapters/sync/http-log.js";
import { readSignIn, signInOf, writeSignIn } from "../../src/adapters/sync/sign-in-file.js";
import { ANN, cli, dirOf, holds, laterThanItsLease, on, otherOf, peek, r, remember, root, start, stop, worker } from "./sync-d-rig.js";

before(() => start("sync-j-renewal"));
after(stop);

const isRenewal = (url: string): boolean => new URL(url).pathname === "/oauth/token";
async function synced(name: string): Promise<void> {
  await cli(name, ["init"]);
  await remember(name);
  const said = await on(name);
  assert.equal(said.code, 0, said.text);
}
/** Its time is over, as after an hour. */
const ranOut = (name: string): void => void writeSignIn(dirOf(name), { ...readSignIn(dirOf(name))!, until: 0 });
/** So long ago that nobody is taken to be renewing it just now. */
const halfAMinuteOn = (): void => void r.app.oauth.store.db.run("UPDATE oidc SET consumed_at = consumed_at - 31 WHERE model = 'RefreshToken' AND consumed_at IS NOT NULL");
/** Still signed in, and a memory saved now reaches another computer. */
async function goesOn(name: string, other: string): Promise<void> {
  const id = await remember(name, `/work/${other}`, `The lantern of ${other} hangs by the gate.`);
  laterThanItsLease(name);
  const now = await cli(name, ["sync", "--now"]);
  assert.equal(now.code, 0, now.text);
  assert.equal(peek(name, (s) => signInOf(s).is), "in");
  await otherOf(ANN, other);
  assert.equal(holds(other, id), true);
}

test("at the same moment: one renews, the other tries again later, and the computer stays signed in", async () => {
  await synced("both");
  for (let i = 0; i < 5; i += 1) {
    ranOut("both");
    laterThanItsLease("both");
    const before = readSignIn(dirOf("both"))!.refresh;
    let waiting = 0;
    let go = (): void => undefined;
    const together = new Promise<void>((done) => (go = done));
    const answers: number[] = [];
    const f: FetchLike = async (url, init) => {
      if (!isRenewal(url) || answers.length + waiting >= 2) return await fetch(url, init);
      waiting += 1;
      // The second has to get past the first one's turn: that one's time ran out, as on a computer that slept.
      if (waiting === 1) laterThanItsLease("both");
      else go();
      await together;
      const res = await fetch(url, init);
      answers.push(res.status);
      waiting -= 1;
      return res;
    };
    const one = worker("both", undefined, f);
    for (let k = 0; k < 500 && waiting === 0; k += 1) await new Promise((next) => setTimeout(next, 5));
    assert.equal(waiting, 1);
    await Promise.all([one, worker("both", undefined, f)]);
    assert.deepEqual([...answers].sort(), [200, 503]);
    assert.notEqual(readSignIn(dirOf("both"))?.refresh, before);
    assert.equal(peek("both", (s) => signInOf(s).is), "in");
  }
  await goesOn("both", "both-other");
});

test("switched off after the server renewed it and before it was kept, with another program asking meanwhile: nobody has to sign in again", async () => {
  await synced("off");
  ranOut("off");
  laterThanItsLease("off");
  const before = readSignIn(dirOf("off"))!;
  // The worker in a process of its own, which is gone the moment the answer is there.
  const kid = join(root, "kid.mts");
  writeFileSync(
    kid,
    `import { runOnce } from ${JSON.stringify(new URL("../../src/adapters/claude-code/bin/runner.ts", import.meta.url).href)};
const f = async (url, init) => {
  const res = await fetch(url, init);
  if (new URL(url).pathname === "/oauth/token") { await res.text(); process.stdout.write(String(res.status), () => process.kill(process.pid, "SIGKILL")); await new Promise(() => setInterval(() => {}, 1000)); }
  return res;
};
await runOnce({ config: { dataDir: ${JSON.stringify(dirOf("off"))}, snapshots: { daily: false } }, embedder: null, now: () => Date.now(), sync: { fetch: f, only: true } });
`,
  );
  const hooks = "bun" in process.versions ? [] : ["--import", new URL("../../src/adapters/node-hooks.mjs", import.meta.url).href];
  const child = spawn(process.execPath, [...hooks, kid], { env: { ...process.env }, stdio: ["ignore", "pipe", "pipe"] });
  let said = "";
  child.stdout.on("data", (d) => (said += String(d)));
  child.stderr.on("data", (d) => (said += String(d)));
  await new Promise((done) => child.on("close", done));
  assert.equal(said, "200");
  assert.deepEqual(readSignIn(dirOf("off")), before);

  const statuses: number[] = [];
  const f: FetchLike = async (url, init) => {
    const res = await fetch(url, init);
    if (isRenewal(url)) statuses.push(res.status);
    return res;
  };
  // At once: that one may still be at it. The sign-in stays as it is.
  laterThanItsLease("off");
  await worker("off", undefined, f);
  assert.deepEqual(statuses, [503]);
  assert.deepEqual(readSignIn(dirOf("off")), before);
  assert.equal(peek("off", (s) => signInOf(s).is), "in");
  // Half a minute later it gets its own.
  halfAMinuteOn();
  laterThanItsLease("off");
  await worker("off", undefined, f);
  assert.deepEqual(statuses, [503, 200]);
  assert.notEqual(readSignIn(dirOf("off"))?.refresh, before.refresh);
  await goesOn("off", "off-other");
});
