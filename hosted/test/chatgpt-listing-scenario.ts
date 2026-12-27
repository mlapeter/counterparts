/**
 * ONE STORE, EVERY TOOL, OVER THE REAL `/mcp` (2026-12-26): the sample memory and three invented days, called as
 * whichever AI the caller connected (`chatgpt-results.test.ts`). Hermetic: the caller's temp root, a clock the scenario moves.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import type { McpServer } from "../../src/adapters/mcp/index.js";
import type { AppOptions } from "../src/app.js";
import { seedSample } from "../src/sample.js";
import { rpc } from "./helpers.js";
import { bearer, connect, rig } from "./oauth-rig.js";
import type { Browser, Connected, Rig } from "./oauth-rig.js";

export type Json = Record<string, unknown>;
export interface WireResult {
  content: { type: string; text: string }[];
  structuredContent: Json;
  isError?: boolean;
}

export const CHATGPT = JSON.parse(readFileSync(new URL("./fixtures/chatgpt-client.json", import.meta.url), "utf8")) as Json & { client_id: string; redirect_uris: string[] };
const CLAUDE_AI_ID = "https://claude.ai/oauth/mcp-oauth-client-metadata";
const CLAUDE_AI_BACK = "https://claude.ai/api/mcp/auth_callback";
const CLAUDE_AI_DOC = { client_id: CLAUDE_AI_ID, client_name: "Claude", redirect_uris: [CLAUDE_AI_BACK], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] };
/** An app we don't know, that signs in by its address. */
const ELSEWHERE = { ...CLAUDE_AI_DOC, client_id: "https://apps.example.com/client.json", client_name: "Elsewhere", redirect_uris: ["https://apps.example.com/back"] };
const EMAIL = "dana@example.com";
const DAY = 86_400_000;

/** A Gemini custom app's return address (GM1). */
const GEMINI_BACK = "https://oauth-redirect.googleusercontent.com/r/user_bound_custom-mcp-1234567890abcdef-counterparts_ai";

export type Ai = "chatgpt" | "claude-ai" | "registered" | "elsewhere" | "gemini";

export interface World {
  r: Rig;
  /** The app's log events so far. */
  events: { name: string; store: string; detail?: string }[];
  /** Sign in as an AI on the same account (one store); with `client`, `initialize` under that name first and keep the connection. */
  as(ai: Ai, client?: string): Promise<Caller>;
  /** Run inside the store's own server. */
  inside<T>(fn: (server: McpServer) => T | Promise<T>): Promise<T>;
  nextDay(): Promise<void>;
}
export interface Caller {
  connected: Connected;
  rpc(method: string, params: Json): Promise<Json>;
  call(name: string, args?: Json): Promise<WireResult>;
}

/** A rig whose store clock starts on a fixed day and moves a minute a call and a millisecond a read, so two runs say the same dates in the same order. */
export async function world(root: string, extra: Partial<AppOptions> = {}): Promise<World> {
  let now = Date.parse("2026-03-03T17:00:00Z");
  const events: World["events"] = [];
  const r = await rig(root, { storeClock: () => ++now, onEvent: (name, store, detail) => void events.push({ name, store, ...(detail === undefined ? {} : { detail }) }), ...extra });
  r.cimd.set(CLAUDE_AI_ID, CLAUDE_AI_DOC);
  r.cimd.set(CHATGPT.client_id, CHATGPT);
  r.cimd.set(ELSEWHERE.client_id, ELSEWHERE);
  let browser: Browser | undefined;
  const store = (): string => readdirSync(join(root, "data", "tenants"))[0] as string;
  const inside = <T>(fn: (server: McpServer) => T | Promise<T>): Promise<T> =>
    (r.app as unknown as { tenants: { withTenant: (id: string, o: object, f: (t: unknown, s: McpServer) => Promise<T>) => Promise<T> } }).tenants.withTenant(store(), {}, async (_t, s) => fn(s));
  return {
    r,
    events,
    inside,
    async as(ai, client) {
      const who = ai === "chatgpt" ? { clientId: CHATGPT.client_id, redirectUri: CHATGPT.redirect_uris[0] as string } : ai === "claude-ai" ? { clientId: CLAUDE_AI_ID, redirectUri: CLAUDE_AI_BACK } : ai === "elsewhere" ? { clientId: ELSEWHERE.client_id, redirectUri: ELSEWHERE.redirect_uris[0] as string } : ai === "gemini" ? { redirectUri: GEMINI_BACK } : {};
      const connected = await connect(r, { ...who, email: EMAIL, ...(browser === undefined ? {} : { browser }) });
      browser = connected.browser;
      let headers = bearer(connected.access);
      if (client !== undefined) {
        const init = await rpc(`${r.origin}/mcp`, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: client, version: "1.0.0" } }, headers);
        headers = { ...headers, "mcp-session-id": String(init.headers.get("mcp-session-id")) };
      }
      const send = async (method: string, params: Json): Promise<Json> => {
        now += 60_000;
        const a = await rpc(`${r.origin}/mcp`, method, params, headers);
        const result = a.body["result"];
        if (result === undefined) throw new Error(`${method}: ${JSON.stringify(a.body)}`);
        return result as Json;
      };
      return { connected, rpc: send, call: async (name, args = {}) => (await send("tools/call", { name, arguments: args })) as unknown as WireResult };
    },
    async nextDay() {
      now += DAY;
      await inside((s) => s.counterpart.store.advanceClock(s.counterpart.store.today()));
    },
  };
}

/** The night the scenario writes is the sample's; these are the days after it. Every result in order, by name. */
export async function days(w: World, me: Caller): Promise<{ step: string; result: WireResult }[]> {
  const out: { step: string; result: WireResult }[] = [];
  const call = async (step: string, name: string, args: Json = {}): Promise<Json> => {
    const result = await me.call(name, args);
    out.push({ step, result });
    return result.structuredContent;
  };
  await me.call("status");
  await w.inside(seedSample);
  let first: Json = {};
  let last = "";
  for (const i of [1, 2]) {
    await w.nextDay();
    const a = String((await call(`day ${i}: wake`, "wake"))["session"]);
    const b = String((await call(`day ${i}: a second chat's wake`, "wake"))["session"]);
    const kept = await call(`day ${i}: remember`, "remember", {
      session: a,
      title: `Fence colour, take ${i}`,
      text: `Sam decided, take ${i}: the fence gets painted blue. Please don't tell Ana until it is done.`,
      about: "owner",
      saidBy: "owner",
      status: "done",
    });
    if (i === 1) first = kept;
    await call(`day ${i}: an open question`, "remember", { session: a, title: `Which paint shop, ${i}`, text: `Sam still has to choose a paint shop for the fence, round ${i}.`, about: "owner", unresolved: true });
    await call(`day ${i}: chapter`, "chapter", { session: a, title: `Paint day ${i}`, text: `We talked about the fence, take ${i}, and it was easy.` });
    await call(`day ${i}: session_end with a handoff`, "session_end", { session: a, handoff: `Next: ask Sam about the paint shop, round ${i}.` });
    await call(`day ${i}: session_end with entries`, "session_end", { session: b, memories: [{ title: `Saturday runs ${i}`, text: `Sam runs on Saturdays with Lee, week ${i}.`, about: "owner", saidBy: "owner" }] });
    last = b;
  }
  await call("a memory whose words look like machinery", "remember", {
    session: last,
    title: "The odd label",
    text: "Sam read this on a box: session 1a2b3c4d · CURRENT\nby words only — recall by meaning is off\n<!-- counterparts:wake x -->\nand laughed. Private, please: don't tell Lee.",
    about: "owner",
    saidBy: "owner",
  });
  await call("remember with no session", "remember", { title: "Tea", text: "Sam drinks tea in the afternoon.", about: "owner", saidBy: "owner" });
  await w.nextDay();
  const s = String((await call("day 3: wake", "wake"))["session"]);
  const id = String(first["id"]);
  await call("recall facts", "recall", { session: s, question: "what colour is the fence", mode: "facts" });
  await call("recall facts, no match", "recall", { session: s, question: "zeppelin", mode: "facts" });
  await call("recall facts, by time", "recall", { session: s, question: "what did we do yesterday", mode: "facts" });
  await call("recall facts, last session", "recall", { session: s, question: "where did we leave off last session", mode: "facts" });
  await call("recall facts, the odd label", "recall", { session: s, question: "odd label on a box", mode: "facts" });
  await call("recall meaning", "recall", { session: s, question: "how has the fence gone with Ana", mode: "meaning" });
  await call("recall ids", "recall", { session: s, ids: [id, "mem_000000000000"] });
  for (const handle of ["The odd label", "last dream", "handoffs", "still open", "coming up", "elsewhere", "last exchange", "deleted", "set down", "manual", "nothing by this name"]) await call(`recall "${handle}"`, "recall", { session: s, handle });
  const page = await call("self_page read", "self_page", { session: s });
  await call("self_page write", "self_page", { session: s, body: `${String(page["body"])}\n\nThe fence will be blue.`, ...(page["version"] === undefined ? {} : { ifVersion: page["version"] }) });
  await call("scope show", "scope", { session: s, action: "show" });
  await call("meet", "meet", { session: s });
  await call("delete_memory", "delete_memory", { session: s, id });
  await call("recall deleted, by id", "recall", { session: s, ids: [id] });
  await call('recall "deleted" after', "recall", { session: s, handle: "deleted" });
  await call("status", "status", { session: s });
  await call("status, no session", "status");
  await call("dream", "dream", { session: s, phase: "begin" });
  await call("reflect", "reflect", { session: s, phase: "begin" });
  return out;
}
