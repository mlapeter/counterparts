/**
 * EVERY CONNECTION THE HOSTED SERVER OPENS, IN ONE FILE (OL2; design §1, the
 * G6 row): the core is inbound-only and its guard (`test/claude-code.test.ts`)
 * says so of `src/`; the hosted server is not, so its egress is named here and
 * pinned by `hosted/test/accounts.test.ts` ("egress") — a new destination is a review event.
 *
 *   1. Resend's HTTP API, to send a login email, a delete's email (R9), or a new account's welcome and its one
 *      day-two nudge (EM1) (`resendMailer`).
 *   2. a client's CIMD document (`cimdFetch`): oidc-provider calls it with its own
 *      guard already applied — https only, no redirects, a 2.5 s timeout, a body
 *      limit, and (on Node) a dispatcher that refuses special-use addresses —
 *      and `oauth.ts` adds https-on-443 only.
 *   3. Cloudflare R2, through its S3 API (`r2ObjectStore`), signed with
 *      `aws4fetch` (SigV4; pinned, zero dependencies): the per-store wrapped
 *      keys under `keys/`, and the delete of a store's Litestream prefix. The
 *      Litestream sidecar is a separate process and talks to R2 itself.
 *   4. the Litestream sidecar's own metrics, on LOOPBACK only (`localMetrics`, LS1):
 *      read by `main.ts litestream-ops` inside the container, never by the server.
 *   5. AI Phone's HTTP API (`phoneRequest`, RES1b): a resident's own phone number, with its own `cp_` key in the
 *      Authorization header only, to `RESIDENT_PHONE_ORIGIN` (https; plain http on loopback only, for tests). JSON
 *      only, no redirects, a timeout. Only when a resident has a key (`RESIDENT_PHONE_KEY_<NAME>`); never otherwise.
 *
 * Nothing here logs a token, an address or a message body.
 */
import { createHash } from "node:crypto";

import { AwsClient } from "aws4fetch";

export interface Mail {
  readonly to: string;
  readonly subject: string;
  readonly text: string;
  /** Optional HTML (OB1): sent as the styled part, with `text` always beside it as the plain alternative. */
  readonly html?: string;
  /** Optional Reply-To (EM1): where a reply goes, when it isn't the sender (`MAIL_FROM` is not read by a person). */
  readonly replyTo?: string;
  /** Optional extra headers (EM2: `List-Unsubscribe` and `List-Unsubscribe-Post` on the welcome and the nudge). */
  readonly headers?: Readonly<Record<string, string>>;
}

export interface Mailer {
  send(mail: Mail): Promise<void>;
}

export const RESEND_ENDPOINT = "https://api.resend.com/emails";

/** Resend, the phone project's provider. `fetchFn` is injectable so tests never reach the network. */
export function resendMailer(opts: { apiKey: string; from: string; fetchFn?: typeof fetch; timeoutMs?: number }): Mailer {
  const doFetch = opts.fetchFn ?? fetch;
  return {
    async send(mail: Mail): Promise<void> {
      const res = await doFetch(RESEND_ENDPOINT, {
        method: "POST",
        headers: { authorization: `Bearer ${opts.apiKey}`, "content-type": "application/json" },
        body: JSON.stringify({ from: opts.from, to: [mail.to], subject: mail.subject, text: mail.text, ...(mail.html === undefined ? {} : { html: mail.html }), ...(mail.replyTo === undefined ? {} : { reply_to: mail.replyTo }), ...(mail.headers === undefined ? {} : { headers: mail.headers }) }),
        signal: AbortSignal.timeout(opts.timeoutMs ?? 10_000),
      });
      if (!res.ok) throw new Error(`mail provider answered ${String(res.status)}`);
    },
  };
}

/** For tests and local runs: keeps what would have been sent. */
export function memoryMailer(): Mailer & { readonly sent: Mail[] } {
  const sent: Mail[] = [];
  return {
    sent,
    async send(mail: Mail): Promise<void> {
      sent.push(mail);
    },
  };
}

/** The CIMD fetch oidc-provider uses (its `fetch` option). It arrives with the library's options (signal, dispatcher, manual redirect) and passes them on unchanged. */
export type CimdFetch = (input: string | URL, init?: RequestInit) => Promise<Response>;
export const cimdFetch: CimdFetch = (input, init) => fetch(input, init);

/** What `phoneRequest` answers: the status and the parsed JSON body (null when the body was not JSON). */
export interface PhoneAnswer {
  readonly status: number;
  readonly body: unknown;
}

/** The phone's origin as configured: https, or http on loopback (a test's stand-in). Thrown otherwise. */
export function phoneOrigin(origin: string): string {
  const u = new URL(origin);
  const loopback = u.hostname === "127.0.0.1" || u.hostname === "localhost" || u.hostname === "[::1]";
  if (u.protocol !== "https:" && !(u.protocol === "http:" && loopback)) throw new Error("RESIDENT_PHONE_ORIGIN is https (http only on loopback)");
  if (u.pathname !== "/" || u.search !== "" || u.hash !== "" || u.username !== "" || u.password !== "") throw new Error("RESIDENT_PHONE_ORIGIN is an origin only (scheme, host, port)");
  return u.origin;
}

/**
 * One request to AI Phone's HTTP API (`/phone/api/...`) with a resident's key (RES1b). The key goes in the
 * Authorization header only, never in a URL. JSON in and out; no redirects followed (a redirect answers as its status);
 * a 15 s timeout by default; a body past 512 KB is refused. Throws only when the phone didn't answer.
 */
export async function phoneRequest(opts: { origin: string; key: string; method: "GET" | "POST"; path: string; body?: unknown; timeoutMs?: number }): Promise<PhoneAnswer> {
  if (!opts.path.startsWith("/phone/api/")) throw new Error("not a phone API path");
  let res: Response;
  try {
    res = await fetch(`${phoneOrigin(opts.origin)}${opts.path}`, {
      method: opts.method,
      headers: { authorization: `Bearer ${opts.key}`, accept: "application/json", ...(opts.body === undefined ? {} : { "content-type": "application/json" }) },
      ...(opts.body === undefined ? {} : { body: JSON.stringify(opts.body) }),
      redirect: "manual",
      signal: AbortSignal.timeout(opts.timeoutMs ?? 15_000),
    });
  } catch (err) {
    throw new Error(`the phone didn't answer: ${err instanceof Error ? err.name : "error"}`);
  }
  const text = await res.text();
  if (text.length > 512 * 1024) return { status: res.status, body: null };
  try {
    return { status: res.status, body: JSON.parse(text) as unknown };
  } catch {
    return { status: res.status, body: null };
  }
}

/** What the hosted server needs of an object store. Keys are `/`-separated paths, never starting with `/`. */
/** `ObjectStore.readableWith`'s answer: it opens; the key doesn't open it; the token is refused (403); the object is gone. */
export type SseCheck = "ok" | "wrong-key" | "denied" | "missing" | "other";

export interface ObjectStore {
  put(key: string, body: string): Promise<void>;
  get(key: string): Promise<string | null>;
  delete(key: string): Promise<void>;
  list(prefix: string): Promise<string[]>;
  /** Every object under `prefix`; returns how many were deleted. */
  deletePrefix(prefix: string): Promise<number>;
  /**
   * Does this object open under this SSE-C key (base64)? One ranged GET with the
   * key's headers: true on 200/206, false when the store refuses the key (or the
   * object is gone). WB1: `recover-keys` proves a sealed key against the store's
   * own replica before adopting it. Absent: the store can't tell (a test's memory).
   */
  readableWith?(key: string, sseKeyBase64: string): Promise<SseCheck>;
}

export interface R2Options {
  /** `https://<account>.r2.cloudflarestorage.com` */
  readonly endpoint: string;
  readonly bucket: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
  /** Injectable so tests reach a local stand-in, never the network. */
  readonly fetchFn?: (request: Request) => Promise<Response>;
  readonly timeoutMs?: number;
}

function objectKey(key: string): string {
  if (key.length === 0 || key.startsWith("/") || key.includes("..") || key.length > 512) throw new Error("not an object key");
  return key.split("/").map(encodeURIComponent).join("/");
}

/** R2 over its S3 API, path-style, region `auto`. */
export function r2ObjectStore(opts: R2Options): ObjectStore {
  const client = new AwsClient({ accessKeyId: opts.accessKeyId, secretAccessKey: opts.secretAccessKey, service: "s3", region: "auto" });
  const base = `${opts.endpoint.replace(/\/+$/, "")}/${encodeURIComponent(opts.bucket)}`;
  const send = async (url: string, init: RequestInit): Promise<Response> => {
    const signed = await client.sign(url, { ...init, signal: AbortSignal.timeout(opts.timeoutMs ?? 15_000) });
    try {
      return await (opts.fetchFn ?? fetch)(signed);
    } catch (err) {
      // Said plainly: a boot that stops here should name the bucket, not "fetch failed".
      throw new Error(`the object store (R2_ENDPOINT) didn't answer: ${err instanceof Error ? err.message : String(err)}`);
    }
  };
  const store: ObjectStore = {
    async put(key, body) {
      const res = await send(`${base}/${objectKey(key)}`, { method: "PUT", body, headers: { "content-type": "application/octet-stream" } });
      if (!res.ok) throw new Error(`object store PUT answered ${String(res.status)}`);
    },
    async get(key) {
      const res = await send(`${base}/${objectKey(key)}`, { method: "GET" });
      if (res.status === 404) {
        // A wrong R2_BUCKET answers 404 too (NoSuchBucket). That is not "no such
        // object": a start must not read a missing bucket as an empty one (R5).
        if (/<Code>NoSuchBucket<\/Code>/.test(await res.text())) throw new Error("the object store says the bucket (R2_BUCKET) doesn't exist");
        return null;
      }
      if (!res.ok) throw new Error(`object store GET answered ${String(res.status)}`);
      return res.text();
    },
    async delete(key) {
      const res = await send(`${base}/${objectKey(key)}`, { method: "DELETE" });
      // Like GET (the #658 review): a delete in a bucket that doesn't exist deleted nothing, and must not read as done.
      if (res.status === 404 && /<Code>NoSuchBucket<\/Code>/.test(await res.text())) throw new Error("the object store says the bucket (R2_BUCKET) doesn't exist");
      if (!res.ok && res.status !== 404) throw new Error(`object store DELETE answered ${String(res.status)}`);
    },
    async list(prefix) {
      const keys: string[] = [];
      let token: string | null = null;
      for (let page = 0; page < 1000; page++) {
        const q = new URLSearchParams({ "list-type": "2", prefix, ...(token === null ? {} : { "continuation-token": token }) });
        const res = await send(`${base}?${q.toString()}`, { method: "GET" });
        if (!res.ok) throw new Error(`object store LIST answered ${String(res.status)}`);
        const xml = await res.text();
        for (const m of xml.matchAll(/<Key>([^<]*)<\/Key>/g)) keys.push(decodeXml(m[1]!));
        const truncated = /<IsTruncated>true<\/IsTruncated>/.test(xml);
        token = truncated ? decodeXml(/<NextContinuationToken>([^<]*)<\/NextContinuationToken>/.exec(xml)?.[1] ?? "") : null;
        if (token === null || token.length === 0) break;
      }
      return keys;
    },
    async deletePrefix(prefix) {
      if (prefix.length === 0 || !prefix.endsWith("/")) throw new Error("a prefix delete names a directory-like prefix ending in /");
      const keys = await store.list(prefix);
      for (const k of keys) await store.delete(k);
      return keys.length;
    },
    async readableWith(key, sseKeyBase64) {
      const raw = Buffer.from(sseKeyBase64, "base64");
      const res = await send(`${base}/${objectKey(key)}`, {
        method: "GET",
        headers: {
          range: "bytes=0-0",
          "x-amz-server-side-encryption-customer-algorithm": "AES256",
          "x-amz-server-side-encryption-customer-key": sseKeyBase64,
          "x-amz-server-side-encryption-customer-key-md5": createHash("md5").update(raw).digest("base64"),
        },
      });
      const body = await res.text().catch(() => "");
      // 200/206: it opens. 403: the token is refused (never "a wrong key": a bad or revoked token says nothing of the key).
      // 404: the object is gone. A 400 that is the store's SSE-C refusal (R2 and S3 answer InvalidRequest / InvalidArgument,
      // naming the customer key): the key doesn't open it. Any other 4xx (a 416, say) is "other": not a key's verdict.
      if (res.status === 200 || res.status === 206) return "ok";
      if (res.status === 403) return "denied";
      if (res.status === 404) return "missing";
      if (res.status === 400 && (/<Code>(InvalidRequest|InvalidArgument)<\/Code>/.test(body) || /SSE-C|customer[- ]?(provided )?key|encryption key/i.test(body))) return "wrong-key";
      if (res.status >= 400 && res.status < 500) return "other";
      throw new Error(`object store GET answered ${String(res.status)}`);
    },
  };
  // Every call holds the process open until it settles: its signing, the request and the body read.
  return {
    put: (key, body) => held(() => store.put(key, body)),
    get: (key) => held(() => store.get(key)),
    delete: (key) => held(() => store.delete(key)),
    list: (prefix) => held(() => store.list(prefix)),
    deletePrefix: (prefix) => held(() => store.deletePrefix(prefix)),
    readableWith: (key, sseKeyBase64) => held(() => store.readableWith!(key, sseKeyBase64)),
  };
}

/**
 * `fn()`, with the process held open until it settles. Nothing else may be
 * holding it: in a CLI command after its last child process has exited, an
 * object-store call can be the only work left, and under bun on Linux it did
 * not always keep the event loop alive. The loop then ran empty mid-call and the
 * process exited 0 with the command half done: `migrate-keys` stopped between
 * proving the control re-key and putting its key object, and printed nothing
 * (the WB1 tests' empty-stdout flake, CI 11-10 to 11-13). The traces point at
 * the signing (aws4fetch, WebCrypto): each stall came after the call began and
 * before its fetch did. That isn't proven in isolation; this holds the whole call.
 */
async function held<T>(fn: () => Promise<T>): Promise<T> {
  const hold = setInterval(() => undefined, 1 << 30);
  try {
    return await fn();
  } finally {
    clearInterval(hold);
  }
}

function decodeXml(s: string): string {
  return s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
}

/** For tests and local runs. */
export function memoryObjectStore(): ObjectStore & { readonly objects: Map<string, string> } {
  const objects = new Map<string, string>();
  return {
    objects,
    async put(key, body) {
      objects.set(key, body);
    },
    async get(key) {
      return objects.get(key) ?? null;
    },
    async delete(key) {
      objects.delete(key);
    },
    async list(prefix) {
      return [...objects.keys()].filter((k) => k.startsWith(prefix)).sort();
    },
    async deletePrefix(prefix) {
      const keys = [...objects.keys()].filter((k) => k.startsWith(prefix));
      for (const k of keys) objects.delete(k);
      return keys.length;
    },
  };
}

/**
 * The Litestream sidecar's metrics (egress 4, LS1): a GET of a loopback URL, 5 s at most. Anything not on
 * 127.0.0.1 is refused before a connection opens. The caller (`litestream-ops.ts`) reads aggregates only.
 */
export async function localMetrics(url: string, fetchFn: typeof fetch = fetch): Promise<Response> {
  if (new URL(url).hostname !== "127.0.0.1") throw new Error("localMetrics: loopback (127.0.0.1) only");
  return fetchFn(url, { signal: AbortSignal.timeout(5000), redirect: "error" });
}
