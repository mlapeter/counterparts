/**
 * OpenAI's domain check: `/.well-known/openai-apps-challenge` answers the token in `HOSTED_OPENAI_APPS_CHALLENGE` and
 * nothing else, over a real socket; without one the path is the 404 any unknown path is; no other path changes. One
 * test starts the real `main.ts serve`, so the variable's name is the one the server reads.
 * Hermetic: a temp data root per test, no mail, no worker, no backups.
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { createApp } from "../src/app.js";
import { memoryMailer } from "../src/egress.js";
import { opsEnv } from "../src/main.js";
import { freePort, spawnServe, tempRoot } from "./helpers.js";

const PATH = "/.well-known/openai-apps-challenge";
const TOKEN = "made-up_challenge.Token-123";

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("openai-challenge");
});
afterEach(async () => {
  for (const c of closers.splice(0).reverse()) {
    try {
      await c();
    } catch {
      /* closed */
    }
  }
  tmp.remove();
});

async function origin(name: string, openaiChallenge?: string): Promise<string> {
  const port = await freePort();
  const base = `http://127.0.0.1:${String(port)}`;
  const app = createApp({ dataRoot: join(tmp.root, name), publicOrigin: base, mailer: memoryMailer(), embedder: null, spawner: () => ({ pid: 1 }), ...(openaiChallenge === undefined ? {} : { openaiChallenge }) });
  closers.push(() => app.close());
  await app.start();
  await new Promise<void>((r) => app.server.listen(port, "127.0.0.1", () => r()));
  closers.push(
    () =>
      new Promise<void>((r) => {
        app.server.close(() => r());
        app.server.closeAllConnections?.();
      }),
  );
  return base;
}

describe("OpenAI's domain token", () => {
  test("set: GET is the token exactly, as plain text, never cached; HEAD is the same with no body; other methods are 405", async () => {
    const base = await origin("set", ` ${TOKEN}\n`);
    const res = await fetch(base + PATH);
    assert.equal(res.status, 200);
    assert.equal(await res.text(), TOKEN);
    assert.equal(res.headers.get("content-type"), "text/plain; charset=utf-8");
    assert.equal(res.headers.get("cache-control"), "no-store");
    assert.equal(res.headers.get("set-cookie"), null);
    const head = await fetch(base + PATH, { method: "HEAD" });
    assert.equal(head.status, 200);
    assert.equal(head.headers.get("content-length"), String(TOKEN.length));
    assert.equal(await head.text(), "");
    for (const method of ["POST", "PUT", "DELETE", "OPTIONS"]) {
      const other = await fetch(base + PATH, { method });
      assert.equal(other.status, 405, method);
      assert.equal(other.headers.get("allow"), "GET, HEAD", method);
      assert.ok(!(await other.text()).includes(TOKEN), method);
    }
  });

  test("unset, empty or blank: the same 404 as an unknown path, for every method", async () => {
    for (const [name, value] of [["unset", undefined], ["empty", ""], ["blank", "  \n"]] as const) {
      const base = await origin(name, value);
      for (const method of ["GET", "HEAD", "POST"]) {
        const res = await fetch(base + PATH, { method });
        const unknown = await fetch(`${base}/.well-known/no-such-thing`, { method });
        assert.equal(res.status, 404, `${name} ${method}`);
        assert.equal(await res.text(), await unknown.text(), `${name} ${method}`);
        assert.equal(res.headers.get("cache-control"), unknown.headers.get("cache-control"), `${name} ${method}`);
      }
    }
  });

  test("no other path changes: its neighbours are 404s, the sign-in metadata is as it is without a token", async () => {
    const on = await origin("on", TOKEN);
    const off = await origin("off");
    for (const p of [`${PATH}/`, `${PATH}X`, "/.well-known/", "/openai-apps-challenge", PATH.toUpperCase()]) {
      const res = await fetch(on + p);
      assert.equal(res.status, 404, p);
      assert.ok(!(await res.text()).includes(TOKEN), p);
    }
    for (const p of ["/.well-known/oauth-protected-resource/mcp", "/.well-known/oauth-authorization-server", "/healthz", "/login", "/mcp"]) {
      const [a, b] = [await fetch(on + p), await fetch(off + p)];
      assert.equal(a.status, b.status, p);
      const text = await a.text();
      if (p.startsWith("/.well-known/")) {
        assert.equal(a.status, 200, p);
        assert.equal(text.replaceAll(on, ""), (await b.text()).replaceAll(off, ""), p);
      }
    }
  });

  test("opsEnv: trimmed; blank is unset; a value that can't be one token is off, with a warning that doesn't echo it", () => {
    assert.deepEqual(opsEnv({ HOSTED_OPENAI_APPS_CHALLENGE: ` ${TOKEN}\n` }), { openaiChallenge: TOKEN, warnings: [] });
    assert.deepEqual(opsEnv({ HOSTED_OPENAI_APPS_CHALLENGE: "  " }), { warnings: [] });
    const bad = opsEnv({ HOSTED_OPENAI_APPS_CHALLENGE: "two words" });
    assert.equal(bad.openaiChallenge, undefined);
    assert.match(bad.warnings.join(), /HOSTED_OPENAI_APPS_CHALLENGE is malformed/);
    assert.doesNotMatch(bad.warnings.join(), /two words/);
  });

  test("the real server reads it from HOSTED_OPENAI_APPS_CHALLENGE", async () => {
    const port = await freePort();
    const base = `http://127.0.0.1:${String(port)}`;
    const served = await spawnServe({ HOME: tmp.root, PATH: process.env["PATH"] ?? "/usr/bin:/bin", COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1", MAIL: "log", HOSTED_DATA_ROOT: join(tmp.root, "volume"), PUBLIC_ORIGIN: base, PORT: String(port), BACKUPS: "off", HOSTED_OPENAI_APPS_CHALLENGE: TOKEN }, 60_000);
    closers.push(() => served.stop());
    assert.ok(served.up, served.stderr());
    const res = await fetch(base + PATH);
    assert.equal(res.status, 200);
    assert.equal(await res.text(), TOKEN);
    assert.ok(!served.stderr().includes(TOKEN), "the log never says it");
  });
});
