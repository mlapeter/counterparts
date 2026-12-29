/**
 * EVERY ANSWER `/mcp` AND ITS SIGN-IN GIVE, WORD FOR WORD: status, headers and body of each request, over the real
 * route, for claude.ai, ChatGPT and a Gemini custom app, each on a temp store of its own. Two runs are the same
 * bytes, so a change that must not reach `/mcp` can be shown not to (`gemini-address.test.ts` compares the Gemini
 * address off and on), and one commit compared with another:
 *
 *   UNKNOWN=yes node --import ./src/adapters/node-hooks.mjs hosted/test/mcp-capture.ts <file>
 *
 * `GEMINI=on` turns the Gemini address on; `UNKNOWN=yes` asks at its paths too, which answer as unknown ones while it is off.
 *
 * How two runs agree: the store's clock is the scenario's, and the randomness of `node:crypto` and `crypto` is drawn
 * from a fixed seed, so ids, codes and tokens repeat. What is still replaced, and nothing else: this run's address, the
 * `Date` header, a cookie's `expires`, `client_id_issued_at`, and the JSON-RPC `id` the test client counts up.
 */
import nodeCrypto from "node:crypto";
import { writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";

import type { AppOptions } from "../src/app.js";
import { days, world } from "./chatgpt-listing-scenario.js";
import type { Ai, Caller, Json, World } from "./chatgpt-listing-scenario.js";
import { rpc, tempRoot } from "./helpers.js";
import { bearer } from "./oauth-rig.js";

export interface Heard {
  readonly step: string;
  readonly request: string;
  readonly status: number;
  readonly headers: readonly string[];
  readonly body: string;
}

/** Run `fn` with every random draw of this process taken from `seed`, in order. */
async function seeded<T>(seed: string, fn: () => Promise<T>): Promise<T> {
  let n = 0;
  let left = Buffer.alloc(0);
  const digest = nodeCrypto.createHash;
  const draw = (size: number): Buffer => {
    while (left.length < size) left = Buffer.concat([left, digest("sha256").update(`${seed} ${String(n++)}`).digest()]);
    const out = Buffer.from(left.subarray(0, size));
    left = left.subarray(size);
    return out;
  };
  const uuid = (): string => {
    const b = draw(16);
    b[6] = ((b[6] as number) & 0x0f) | 0x40;
    b[8] = ((b[8] as number) & 0x3f) | 0x80;
    return b.toString("hex").replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
  };
  const fill = <A extends NodeJS.ArrayBufferView>(a: A): A => {
    Buffer.from(a.buffer, a.byteOffset, a.byteLength).set(draw(a.byteLength));
    return a;
  };
  const was = { bytes: nodeCrypto.randomBytes, uuid: nodeCrypto.randomUUID, fillSync: nodeCrypto.randomFillSync, webFill: globalThis.crypto.getRandomValues, webUuid: globalThis.crypto.randomUUID };
  const c = nodeCrypto as unknown as Record<string, unknown>;
  const web = globalThis.crypto as unknown as Record<string, unknown>;
  c["randomBytes"] = (size: number, cb?: (e: null, b: Buffer) => void) => (cb === undefined ? draw(size) : void cb(null, draw(size)));
  c["randomUUID"] = uuid;
  c["randomFillSync"] = fill;
  web["getRandomValues"] = fill;
  web["randomUUID"] = uuid;
  syncBuiltinESMExports();
  try {
    return await fn();
  } finally {
    Object.assign(c, { randomBytes: was.bytes, randomUUID: was.uuid, randomFillSync: was.fillSync });
    Object.assign(web, { getRandomValues: was.webFill, randomUUID: was.webUuid });
    syncBuiltinESMExports();
  }
}

/** Refusals and odd calls the days don't make. */
async function refusals(w: World, me: Caller): Promise<void> {
  // Before any chat has woken: calls that name no session, and have none to go with.
  const early = String((await me.call("remember", { title: "Gate code", text: "The garden gate sticks when it rains.", about: "world" })).structuredContent["id"]);
  await me.call("delete_memory", { id: early });
  await me.call("recall", { question: "the garden gate", mode: "facts" });
  await me.call("delete_memory", { id: early });
  await me.call("recall", { question: "the garden gate", mode: "facts" });
  await me.call("delete_memory", { id: early, undo: true });
  const s = String((await me.call("wake")).structuredContent["session"]);
  const kept = String((await me.call("remember", { session: s, title: "Shed key", text: "The shed key hangs behind the pantry door.", about: "world" })).structuredContent["id"]);
  const now = String((await me.call("remember", { session: s, title: "Shed key", text: "The shed key now hangs by the back step.", updates: kept, how: "changed" })).structuredContent["id"]);
  await me.call("remember", { session: s });
  await me.call("remember", { session: s, text: "ok" });
  await me.call("remember", { session: s, title: "Card", text: "Sam's card number is 4111 1111 1111 1111, for the paint order." });
  await me.call("remember", { session: "00000000-0000-4000-8000-000000000000", text: "Sam keeps bees behind the shed." });
  await me.call("recall", { session: s });
  await me.call("recall", { session: s, question: "the shed key" });
  await me.call("recall", { session: s, question: "the shed key", mode: "facts" });
  await me.call("recall", { session: s, ids: ["drm_000000000000"] });
  await me.call("delete_memory", { session: s, id: "mem_000000000000" });
  await me.call("delete_memory", { session: s });
  await me.call("delete_memory", { session: s, id: kept });
  await me.call("delete_memory", { session: s, id: now });
  await me.call("delete_memory", { session: s, id: now, undo: true });
  await me.call("scope", { session: s, mode: "pause" });
  await me.call("recall", { session: s, question: "the shed key", mode: "facts" });
  await me.call("scope", { session: s, mode: "resume" });
  await me.call("session_end", { session: s, memories: [] });
  const at = `${w.r.origin}/mcp`;
  const headers = bearer(me.connected.access);
  await rpc(at, "tools/call", { name: "search_memories", arguments: { query: "shed" } }, headers);
  await rpc(at, "tools/call", { name: "save_memory", arguments: { text: "shed" } }, headers);
  await rpc(at, "prompts/list", {}, headers);
  await rpc(at, "resources/list", {}, headers);
  await rpc(at, "ping", {}, headers);
  await fetch(at, { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: "not json" });
  await fetch(at, { method: "POST", headers: { ...headers, "content-type": "text/plain" }, body: "{}" });
  await fetch(at, { headers });
  await rpc(at, "tools/list", {}, bearer("not-a-token-we-gave-out"));
}

/** Discovery, and a refresh: the sign-in itself is `connect`'s, heard as it goes. */
async function signIn(w: World, me: Caller, resource?: string): Promise<void> {
  for (const path of ["/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/mcp", "/.well-known/oauth-protected-resource/mcp/", "/.well-known/oauth-authorization-server", "/.well-known/openid-configuration"]) await fetch(`${w.r.origin}${path}`);
  await fetch(`${w.r.origin}/oauth/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: me.connected.refresh, client_id: me.connected.clientId, ...(resource === undefined ? {} : { resource }) }).toString(),
  });
}

/** The paths the Gemini address uses, and one nobody uses, each way a client could ask. */
export const GEMINI_PATHS = ["/mcp/gemini/v1", "/mcp/gemini/v1/", "/.well-known/oauth-protected-resource/mcp/gemini/v1", "/.well-known/oauth-protected-resource/mcp/gemini/v1/"] as const;
async function unknownAddresses(w: World, me: Caller): Promise<void> {
  for (const path of [...GEMINI_PATHS, "/mcp/nobody/v1", "/.well-known/oauth-protected-resource/mcp/nobody/v1"]) {
    for (const headers of [{}, bearer(me.connected.access)] as Record<string, string>[]) {
      await rpc(`${w.r.origin}${path}`, "tools/list", {}, headers);
      for (const method of ["GET", "HEAD", "OPTIONS", "DELETE"]) await fetch(`${w.r.origin}${path}`, { method, headers });
      await fetch(`${w.r.origin}${path}`, { headers: { ...headers, accept: "text/html" } });
    }
  }
  // Asking to sign in for the address, by a client that is already registered.
  await fetch(`${w.r.origin}/oauth/authorize?${new URLSearchParams({ client_id: me.connected.clientId, redirect_uri: "https://claude.ai/api/mcp/auth_callback", response_type: "code", scope: "memory", resource: `${w.r.origin}/mcp/gemini/v1`, code_challenge: "x".repeat(43), code_challenge_method: "S256", state: "s" }).toString()}`, { redirect: "manual" });
}

/** All of it, for one AI on its own store. `unknown` adds the addresses that answer as unknown while the switch is off. */
async function one(ai: Ai, client: string | undefined, extra: Partial<AppOptions>, unknown: boolean): Promise<Heard[]> {
  const tmp = tempRoot("mcp-capture");
  const heard: Heard[] = [];
  const real = globalThis.fetch;
  let origin = "";
  const plain = (s: string): string =>
    (origin === "" ? s : s.split(origin).join("<origin>").split(encodeURIComponent(origin)).join("<origin%>")).replace(/("client_id_issued_at":)\d+/, "$1<now>").replace(/^(\{"jsonrpc":"2\.0","id":)\d+/, "$1<n>");
  let step = `${ai}: sign in`;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const res = await real(input, init);
    const url = new URL(input instanceof Request ? input.url : String(input));
    const headers = [...res.headers].filter(([k]) => k !== "date").map(([k, v]) => `${k}: ${plain(v).replace(/expires=[^;]+/gi, "expires=<date>")}`);
    heard.push({ step, request: `${init?.method ?? "GET"} ${plain(url.pathname + url.search)} ${plain(typeof init?.body === "string" ? init.body : "")}`, status: res.status, headers, body: plain(await res.clone().text()) });
    return res;
  }) as typeof fetch;
  const w = await world(tmp.root, extra);
  origin = w.r.origin;
  try {
    const me = await w.as(ai, client);
    step = `${ai}: the list`;
    await me.rpc("tools/list", {} as Json);
    step = `${ai}: refusals`;
    await refusals(w, me);
    step = `${ai}: the days`;
    await days(w, me);
    if (unknown) {
      step = `${ai}: unknown addresses`;
      await unknownAddresses(w, me);
    }
    step = `${ai}: discovery and refresh`;
    await signIn(w, me);
  } finally {
    globalThis.fetch = real;
    await w.r.close();
    tmp.remove();
  }
  return heard;
}

async function capture(opts: { extra: Partial<AppOptions>; unknown: boolean }): Promise<Heard[]> {
  const out: Heard[] = [];
  const clients: Partial<Record<Ai, string>> = { "claude-ai": "Anthropic/ClaudeAI", chatgpt: "openai-mcp", gemini: "Gemini" };
  for (const ai of ["claude-ai", "chatgpt", "gemini"] as const) out.push(...(await seeded(ai, () => one(ai, clients[ai], opts.extra, opts.unknown))));
  return out;
}

const file = process.argv[2];
if (process.argv[1]?.endsWith("mcp-capture.ts") === true && file !== undefined) {
  const extra = process.env["GEMINI"] === "on" ? ({ gemini: true } as Partial<AppOptions>) : {};
  writeFileSync(file, `${JSON.stringify(await capture({ extra, unknown: process.env["UNKNOWN"] === "yes" }), null, 1)}\n`);
}
