/**
 * Shared test helpers for the hosted package. Every test makes its own temp
 * root and removes it (CLAUDE.md: tests are hermetic); nothing here names a
 * real store or a home directory. Written for `node:test` so the same files
 * run under Node (production's runtime) and under `bun test`.
 */
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomInt } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import { createServer as createTlsServer } from "node:https";
import type { AddressInfo } from "node:net";
import { createServer as createNetServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { scriptArgs } from "../../src/adapters/runtime.js";
import { RecoverySealer, generateRecoveryKey, recoveryOpenerFromText } from "../src/keys.js";
import type { RecoveryOpener } from "../src/keys.js";

// THE GUARD, armed here: Node has no test/preload.ts.
process.env["COUNTERPARTS_REQUIRE_EXPLICIT_DIR"] = "1";

/**
 * A THROWAWAY RECOVERY KEYPAIR for this test process (WB1): made here, at
 * import, held only in memory, never written anywhere. `publicText` is what
 * `HOSTED_RECOVERY_PUBKEY` takes; `privateText` is what `recover-keys` reads.
 */
export interface TestRecovery {
  readonly sealer: RecoverySealer;
  readonly opener: RecoveryOpener;
  readonly publicText: string;
  readonly privateText: string;
  readonly fingerprint: string;
}

export function testRecovery(): TestRecovery {
  const k = generateRecoveryKey();
  const opener = recoveryOpenerFromText(k.privateText);
  if ("refusal" in opener) throw new Error(opener.refusal);
  return { sealer: new RecoverySealer(Buffer.from(k.publicText, "base64")), opener, publicText: k.publicText, privateText: k.privateText, fingerprint: k.fingerprint };
}

export const RECOVERY: TestRecovery = testRecovery();

export function tempRoot(label: string): { root: string; remove: () => void } {
  const root = realpathSync(mkdtempSync(join(tmpdir(), `counterparts-hosted-${label}-`)));
  return { root, remove: () => rmSync(root, { recursive: true, force: true }) };
}

export async function listen(server: Server): Promise<{ base: string; close: () => Promise<void> }> {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  const { port } = server.address() as AddressInfo;
  return {
    base: `http://127.0.0.1:${String(port)}`,
    close: () =>
      new Promise<void>((r) => {
        server.close(() => r());
        server.closeAllConnections?.();
      }),
  };
}

let nextId = 1;

export interface RpcAnswer {
  status: number;
  body: Record<string, unknown>;
  headers: Headers;
}

/** One JSON-RPC POST, as a real client sends it. */
export async function rpc(url: string, method: string, params?: Record<string, unknown>, headers: Record<string, string> = {}): Promise<RpcAnswer> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers },
    body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, ...(params === undefined ? {} : { params }) }),
    // A server that never answers fails the test, never hangs the run.
    signal: AbortSignal.timeout(60_000),
  });
  const text = await res.text();
  let body: Record<string, unknown> = {};
  try {
    body = text.length === 0 ? {} : (JSON.parse(text) as Record<string, unknown>);
  } catch {
    body = { text };
  }
  return { status: res.status, body, headers: res.headers };
}

/** A tool call's structured result (throws when the call was not a 200 result). */
export async function tool(url: string, name: string, args: Record<string, unknown>, headers: Record<string, string>): Promise<Record<string, unknown>> {
  const out = await rpc(url, "tools/call", { name, arguments: args }, headers);
  if (out.status !== 200) throw new Error(`tools/call ${name}: HTTP ${String(out.status)}`);
  const result = out.body["result"] as Record<string, unknown> | undefined;
  if (result === undefined) throw new Error(`tools/call ${name}: ${JSON.stringify(out.body)}`);
  const structured = result["structuredContent"] as Record<string, unknown>;
  // A FIELD SENT ONCE (DIR3b, `server.ts#resultOnce`): claude.ai's launch
  // `prompt` and a question's `answer` ride in the text alone; the text is the
  // whole payload, so a test reads that, as the host does.
  if (typeof structured["inText"] === "string") {
    const field = structured["inText"];
    for (const item of result["content"] as { type: string; text: string }[]) {
      try {
        const payload = JSON.parse(item.text) as Record<string, unknown>;
        if (payload !== null && typeof payload === "object" && field in payload) return { ...payload, ...structured };
      } catch {
        /* a line a decoration added, not the payload */
      }
    }
    throw new Error(`tools/call ${name}: ${field} is in neither copy`);
  }
  return structured;
}

/** A fresh store id (the accounts table's shape). */
export function storeId(): string {
  return [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Below the ports systems hand to outgoing connections and `listen(0)` (Linux from 32768, macOS from 49152). */
const PORTS = { from: 20_000, to: 31_999 };
/** One file per port given to a test process on this machine, made exclusively, gone when that process ends. */
const CLAIMS = join(tmpdir(), "counterparts-test-ports");
const claimed: string[] = [];
process.on("exit", () => {
  for (const f of claimed) rmSync(f, { force: true });
});

/** This port is this process's from now on; false when a test process (this one too) has it. */
function claimPort(port: number): boolean {
  const file = join(CLAIMS, String(port));
  mkdirSync(CLAIMS, { recursive: true });
  try {
    writeFileSync(file, "", { flag: "wx" });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
    // Left by a process that was killed: cleared for a later pick, never taken over here (two could at once).
    const age = Date.now() - (statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? Date.now());
    if (age > 24 * 60 * 60 * 1000) rmSync(file, { force: true });
    return false;
  }
  claimed.push(file);
  return true;
}

/** Can a server listen here now? */
async function opens(port: number, host: string): Promise<boolean> {
  const s = createNetServer();
  const ok = await new Promise<boolean>((r) => {
    s.once("error", () => r(false));
    s.listen(port, host, () => r(true));
  });
  if (ok) await new Promise<void>((r) => s.close(() => r()));
  return ok;
}

/**
 * A port for a server that opens it later, and may close it and open it again. Asking the system for one
 * (`listen(0)`) and letting it go left a gap: it could give the same port to another test's connection meanwhile
 * (EADDRINUSE in CI, 2026-12-22). So: from a range the system never picks from, claimed against every other test
 * process, never given twice, and free now on both addresses our servers use (macOS lets one address be taken while
 * the other still opens).
 */
export async function freePort(): Promise<number> {
  for (let i = 0; i < 1000; i++) {
    const port = randomInt(PORTS.from, PORTS.to + 1);
    if (claimPort(port) && (await opens(port, "127.0.0.1")) && (await opens(port, "0.0.0.0"))) return port;
  }
  throw new Error(`no free port from ${String(PORTS.from)} to ${String(PORTS.to)} in 1000 tries (claims are in ${CLAIMS})`);
}

// ── a local S3 that enforces SSE-C (OL2b; over https too since R5) ─────────────

export interface Stored {
  body: Buffer;
  /** The SSE-C key's MD5 it was put under, or null. */
  keyMd5: string | null;
}

export interface S3StandIn {
  /** `http://127.0.0.1:<port>`: for a server run in the test's own process. */
  readonly base: string;
  /** `https://127.0.0.1:<port>` over the SAME objects, or null without `tls`: for a spawned `main.ts serve`, whose R2_ENDPOINT must be https. */
  readonly tlsBase: string | null;
  /** The self-signed certificate's path: a spawned process's NODE_EXTRA_CA_CERTS. */
  readonly ca: string | null;
  readonly objects: Map<string, Stored>;
  /** A status to answer instead (a request failed on purpose), or null to serve it. Set and cleared by the test. */
  fault: ((req: { method: string; key: string; prefix: string | null }) => number | null) | null;
  close(): Promise<void>;
}

/**
 * A self-signed certificate for 127.0.0.1, made with the `openssl` on PATH
 * (macOS and the CI runners have it), valid a day. Nothing is committed.
 */
export function tlsCertificate(dir: string): { key: string; cert: string } {
  const own = mkdtempSync(join(dir, "tls-")); // two stand-ins in one test each get their own
  const key = join(own, "key.pem");
  const cert = join(own, "cert.pem");
  const args = ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-keyout", key, "-out", cert, "-days", "1", "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1"];
  const made = spawnSync("openssl", args, { encoding: "utf8", timeout: 30_000 });
  if (made.status !== 0) throw new Error(`openssl couldn't make the test certificate: ${String(made.stderr ?? made.error).slice(0, 300)}`);
  return { key, cert };
}

const xmlError = (code: string): string => `<?xml version="1.0" encoding="UTF-8"?><Error><Code>${code}</Code></Error>`;

/**
 * Bucket `bkt` only: any other bucket answers 404 NoSuchBucket, as R2 does; a
 * missing object is 404 NoSuchKey. An object put under an SSE-C key is refused
 * to a GET without that key. With `tls`, the same objects are served over
 * https too, under a certificate made in `tls.dir`.
 */
export async function s3StandIn(opts: { tls?: { dir: string } } = {}): Promise<S3StandIn> {
  const objects = new Map<string, Stored>();
  let fault: S3StandIn["fault"] = null;
  const handle = (req: IncomingMessage, res: ServerResponse): void => {
    const url = new URL(req.url ?? "/", "http://x");
    const [, bucket, ...rest] = url.pathname.split("/");
    const key = rest.map(decodeURIComponent).join("/");
    const sseKey = req.headers["x-amz-server-side-encryption-customer-key"];
    const keyMd5 = typeof sseKey === "string" ? createHash("md5").update(Buffer.from(sseKey, "base64")).digest("base64") : null;
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      if (bucket !== "bkt") return void res.writeHead(404, { "content-type": "application/xml" }).end(xmlError("NoSuchBucket"));
      const listing = key.length === 0 && url.searchParams.get("list-type") === "2";
      const failed = fault?.({ method: req.method ?? "GET", key, prefix: listing ? (url.searchParams.get("prefix") ?? "") : null }) ?? null;
      if (failed !== null) return void res.writeHead(failed, { "content-type": "application/xml" }).end(xmlError("InternalError"));
      if (req.method === "PUT") {
        objects.set(key, { body: Buffer.concat(chunks), keyMd5 });
        return void res.writeHead(200).end();
      }
      if (req.method === "DELETE") {
        objects.delete(key);
        return void res.writeHead(204).end();
      }
      if (listing) {
        const prefix = url.searchParams.get("prefix") ?? "";
        const all = [...objects.keys()].filter((k) => k.startsWith(prefix)).sort();
        return void res.writeHead(200, { "content-type": "application/xml" }).end(`<ListBucketResult>${all.map((k) => `<Contents><Key>${k}</Key></Contents>`).join("")}<IsTruncated>false</IsTruncated></ListBucketResult>`);
      }
      const v = objects.get(key);
      if (v === undefined) return void res.writeHead(404, { "content-type": "application/xml" }).end(xmlError("NoSuchKey"));
      // SSE-C, as S3 and R2 enforce it: the same key, or nothing.
      if (v.keyMd5 !== keyMd5) return void res.writeHead(400).end("InvalidRequest: the SSE-C key does not match");
      res.writeHead(200).end(v.body);
    });
  };
  const plain = await listen(createServer(handle));
  let tlsBase: string | null = null;
  let ca: string | null = null;
  let closeTls = async (): Promise<void> => undefined;
  if (opts.tls !== undefined) {
    const files = tlsCertificate(opts.tls.dir);
    const secure = createTlsServer({ key: readFileSync(files.key), cert: readFileSync(files.cert) }, handle);
    await new Promise<void>((r) => secure.listen(0, "127.0.0.1", () => r()));
    tlsBase = `https://127.0.0.1:${String((secure.address() as AddressInfo).port)}`;
    ca = files.cert;
    closeTls = () =>
      new Promise<void>((r) => {
        secure.close(() => r());
        secure.closeAllConnections?.();
      });
  }
  return {
    base: plain.base,
    tlsBase,
    ca,
    objects,
    get fault() {
      return fault;
    },
    set fault(f) {
      fault = f;
    },
    close: async () => {
      await plain.close();
      await closeTls();
    },
  };
}

// ── the entry point as a process ─────────────────────────────────────────────

export const MAIN = fileURLToPath(new URL("../src/main.ts", import.meta.url));

export interface Spawned {
  /** It printed `serving`; false: it exited first (a refusal, `did not start`) or timed out. */
  readonly up: boolean;
  /** Its stderr so far. */
  stderr(): string;
  /** SIGTERM (when still running), then its whole stderr once it has exited. */
  stop(): Promise<string>;
}

/**
 * `main.ts serve` as its own process, under the runtime running the tests (bun
 * or Node), with exactly `env`: resolves when it says `serving` or exits.
 */
export async function spawnServe(env: Record<string, string>, ms = 30_000): Promise<Spawned> {
  // Its own process group, so whatever it leaves behind (a sidecar child that
  // inherited its stderr) is ended with it, and no test waits on a pipe forever.
  const child = spawn(process.execPath, [...scriptArgs(MAIN), "serve"], { env, stdio: ["ignore", "ignore", "pipe"], detached: true });
  let err = "";
  child.stderr!.on("data", (d: Buffer) => {
    err += d.toString("utf8");
  });
  const exited = new Promise<void>((r) => child.once("exit", () => r()));
  const closed = new Promise<void>((r) => child.once("close", () => r()));
  const killGroup = (signal: NodeJS.Signals): void => {
    try {
      if (child.pid !== undefined) process.kill(-child.pid, signal);
    } catch {
      /* gone */
    }
  };
  const settle = async (): Promise<string> => {
    killGroup("SIGKILL"); // after its exit: only what it left behind
    await Promise.race([closed, new Promise((r) => setTimeout(r, 2000))]);
    return err;
  };
  const serving = (): boolean => err.includes("[hosted] serving ");
  const up = await new Promise<boolean>((resolveUp) => {
    const t = setTimeout(() => {
      killGroup("SIGKILL"); // never left running behind a failed assertion
      resolveUp(false);
    }, ms);
    child.stderr!.on("data", () => {
      if (serving()) {
        clearTimeout(t);
        resolveUp(true);
      }
    });
    void exited.then(() => {
      clearTimeout(t);
      resolveUp(serving());
    });
  });
  return {
    up,
    stderr: () => err,
    stop: async () => {
      if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM");
      const t = setTimeout(() => killGroup("SIGKILL"), 20_000);
      await exited;
      clearTimeout(t);
      return settle();
    },
  };
}

/** The hidden fields of the first `<form method="post" action="<action>">` on a page, as served. */
export function formFields(html: string, action: string): Record<string, string> | null {
  const at = html.indexOf(`<form method="post" action="${action}">`);
  if (at < 0) return null;
  const body = html.slice(at, html.indexOf("</form>", at));
  const out: Record<string, string> = {};
  for (const m of body.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)) {
    out[m[1]!] = m[2]!.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  }
  return out;
}

/**
 * OPEN AN EMAILED LINK, THEN PRESS ITS BUTTON (11-25: a GET never spends a link). `browser`
 * is any of the tests' cookie jars. A page with no sign-in form (the link can't be used)
 * comes back as it was served; otherwise the press's answer.
 */
export async function pressLink(browser: { go(target: string, init?: RequestInit): Promise<Response> }, link: string): Promise<Response> {
  const opened = await browser.go(link);
  const html = await opened.text();
  const fields = opened.status === 200 ? formFields(html, "/login/link") : null;
  if (fields === null) return new Response(html, { status: opened.status, headers: opened.headers });
  return browser.go("/login/link", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(fields).toString() });
}

/** Where a page's `<meta http-equiv="refresh">` sends the browser, or null (GM1: how an OAuth sign-in hands back). */
export function refreshTarget(html: string): string | null {
  const m = /<meta http-equiv="refresh" content="0;url=([^"]+)">/.exec(html);
  return m === null ? null : m[1]!.replaceAll("&amp;", "&");
}

/**
 * Carry an OAuth Allow/Deny answer on, as a browser does (GM1): a 200 page with a meta refresh is
 * followed to its target (the library's resume, a 303); any other answer comes back as it was.
 */
export async function followRefresh(browser: { go(target: string, init?: RequestInit): Promise<Response> }, res: Response): Promise<Response> {
  if (res.status !== 200) return res;
  const to = refreshTarget(await res.clone().text());
  return to === null ? res : browser.go(to);
}
