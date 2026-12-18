/**
 * Board card 221: the fox icon. `/favicon.ico`, `/apple-touch-icon.png` and `/icon-512.png` answer 200 with the
 * right type, a long cache and no sign-in, through the real app on a socket (a temp root, no mail, no worker);
 * the pages that have a `<head>` link them; the page CSP lets the icon load from our own origin.
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { createApp } from "../src/app.js";
import { memoryMailer } from "../src/egress.js";
import { freePort, tempRoot } from "./helpers.js";

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("favicon");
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

async function origin(): Promise<string> {
  const port = await freePort();
  const base = `http://127.0.0.1:${String(port)}`;
  const app = createApp({ dataRoot: join(tmp.root, "data"), publicOrigin: base, mailer: memoryMailer(), embedder: null, spawner: () => ({ pid: 1 }) });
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

describe("the fox icon", () => {
  test("each icon path answers 200, typed, cached, with the nearby security headers", async () => {
    const base = await origin();
    const cases: [string, string, number[]][] = [
      ["/favicon.ico", "image/x-icon", [0, 0, 1, 0]],
      ["/apple-touch-icon.png", "image/png", [0x89, 0x50, 0x4e, 0x47]],
      ["/icon-512.png", "image/png", [0x89, 0x50, 0x4e, 0x47]],
    ];
    for (const [path, type, magic] of cases) {
      const res = await fetch(base + path);
      assert.equal(res.status, 200, path);
      assert.equal(res.headers.get("content-type"), type, path);
      assert.match(res.headers.get("cache-control") ?? "", /public, max-age=\d{5,}/, path);
      assert.equal(res.headers.get("x-content-type-options"), "nosniff", path);
      const bytes = new Uint8Array(await res.arrayBuffer());
      assert.deepEqual([...bytes.slice(0, 4)], magic, path);
      assert.ok(bytes.length > 200, path);
      const head = await fetch(base + path, { method: "HEAD" });
      assert.equal(head.status, 200, `${path} HEAD`);
    }
    assert.equal((await fetch(`${base}/favicon.ico`, { method: "POST" })).status, 405);
  });

  test("a page with a head links the icons, and its CSP allows our own images", async () => {
    const base = await origin();
    const res = await fetch(`${base}/login`);
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /<link rel="icon" href="\/favicon\.ico"/);
    assert.match(html, /<link rel="apple-touch-icon" href="\/apple-touch-icon\.png">/);
    assert.match(res.headers.get("content-security-policy") ?? "", /img-src 'self'/);
  });
});
