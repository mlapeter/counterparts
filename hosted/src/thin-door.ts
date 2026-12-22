/**
 * SPIKE, NEVER MERGED (two computers, 2026-12-22): the door a thin Claude Code client calls. The computer keeps no
 * store; its hooks and its tools are answered here, from the account's one hosted store, by the same code the local
 * install runs (`ClaudeCodeAdapter`, `McpServer`), inside the store's own queue.
 *
 *   POST /thin/hook  {v, event, session, folder, project?, prompt?, budgetMs, …}  → {v, turn?, stdout}
 *   POST /thin/mcp   {v, session?, folder, project?, request}                      → {v, response}
 *
 * What crosses: the prompt (stripped of secrets by the client), the folder, a hash naming the project, and at a Stop
 * two numbers (typed turns, bytes of talk). Never the transcript or the reply. A hooks key opens it.
 */
import type { IncomingMessage, ServerResponse } from "node:http";

import { ClaudeCodeAdapter, deliverTurn } from "../../src/adapters/claude-code/index.js";
import type { HookInput, HookName, HookResult, HostTurn } from "../../src/adapters/claude-code/index.js";
import { McpServer } from "../../src/adapters/mcp/index.js";
import type { Request as RpcRequest } from "../../src/adapters/mcp/protocol.js";
import { isLive, readSession } from "../../src/adapters/sessions.js";
import { joinProject } from "../../src/core/counterpart-projects.js";
import type { Store } from "../../src/core/store/index.js";
import type { Accounts } from "./accounts.js";
import type { HooksKeyCaller } from "./hooks-keys.js";
import type { Route } from "./server.js";
import type { Tenants } from "./tenants.js";
import { RateLimit } from "./web.js";

export const THIN_VERSION = 1;
const HOOK_BODY_MAX = 256 * 1024;
const MCP_BODY_MAX = 1024 * 1024;
const IN_FLIGHT = 8;
const PER_MINUTE = 240;

const EVENTS: Readonly<Record<string, HookName>> = {
  SessionStart: "session-start",
  UserPromptSubmit: "user-prompt-submit",
  Stop: "stop",
  SessionEnd: "session-end",
};

export interface ThinDoorOptions {
  readonly accounts: Accounts;
  readonly tenants: Tenants;
  /** One line per request: path, event, status, ms. Never a body. */
  readonly log?: (line: string) => void;
}

type GateRows = ReturnType<Store["gateRecords"]>;

const str = (v: unknown, max: number): string | undefined => (typeof v === "string" && v.length > 0 && v.length <= max ? v : undefined);

/**
 * WHICH FOLDER THIS IS, across computers. The same project (by its hash) at another path joins the first path's
 * project (`folder_projects`, which the store already has). A path another project already holds is another
 * computer's: it gets a name of its own, so two projects are never one. With no hash: the path, as local does.
 */
export function placeOf(store: Store, folder: string, project: string | undefined): string {
  if (project === undefined) return folder;
  const byFolder = `thin.folder:${folder}`;
  const held = store.getMeta(byFolder);
  if (held === undefined) store.setMeta(byFolder, project);
  const place = held === undefined || held === project ? folder : `${folder}#${project.slice(0, 8)}`;
  const byProject = `thin.project:${project}`;
  const first = store.getMeta(byProject);
  if (first === undefined) store.setMeta(byProject, place);
  else if (first !== place && store.projectOfFolder(place) === null) joinProject(store, { folder: place, project: first, by: "night" });
  return place;
}

export function thinDoor(opts: ThinDoorOptions): Route {
  const minute = new RateLimit(PER_MINUTE, 60_000, () => Date.now());
  const flying = new Map<string, number>();
  /** Per session: the last turn answered, and what the session had been shown before it. */
  const turns = new Map<string, { id: string; before: GateRows }>();
  /** The newest session of each computer in each place, for a tool call that names none. */
  const newest = new Map<string, string>();
  const servers = new Map<string, { over: McpServer; server: McpServer }>();
  let turnNo = 0;

  const send = (res: ServerResponse, status: number, body: unknown): void => {
    if (res.destroyed || res.headersSent) return;
    res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(JSON.stringify(body));
  };

  const read = async (req: IncomingMessage, max: number): Promise<Record<string, unknown> | null> => {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const c of req as AsyncIterable<Buffer>) {
      size += c.length;
      if (size <= max) chunks.push(c);
    }
    if (size > max) return null;
    try {
      const o = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
      return o !== null && typeof o === "object" && o["v"] === THIN_VERSION ? o : null;
    } catch {
      return null;
    }
  };

  const adapterFor = (server: McpServer): ClaudeCodeAdapter => {
    const life = server["lifecycleOpts"];
    // No `nightArgs`: a night is never started here (the server has no model).
    return new ClaudeCodeAdapter({ counterpart: server.counterpart, ...life, config: life.config ?? {} });
  };

  const hook = (server: McpServer, caller: HooksKeyCaller, body: Record<string, unknown>): { turn?: string; stdout: string } => {
    const name = EVENTS[String(body["event"])]!;
    const store = server.counterpart.store;
    const session = str(body["session"], 128)!;
    const scope = placeOf(store, str(body["folder"], 1024)!, str(body["project"], 64));
    const key = `${caller.storeId}|${session}`;
    newest.set(`${caller.keyId}|${scope}`, session);
    const adapter = adapterFor(server);
    const prompt = str(body["prompt"], HOOK_BODY_MAX);
    const source = str(body["source"], 32);
    const entrypoint = str(body["entrypoint"], 32);
    const input: HookInput = {
      sessionId: session,
      scope,
      at: store.today(),
      ...(prompt === undefined ? {} : { prompt }),
      ...(source === undefined ? {} : { source }),
      ...(entrypoint === undefined ? {} : { entrypoint }),
      ...(body["reFired"] === true ? { reFired: true } : {}),
    };
    const payload = { hook_event_name: body["event"], session_id: session, ...(source === undefined ? {} : { source }) };

    if (name === "session-end") {
      server.counterpart.boundary({ session, scope, kind: "session-end" });
      adapter.noteSession("end", input);
      adapter.spawnWorker(input);
      turns.delete(key);
      return { stdout: "" };
    }
    if (name === "stop") {
      // Two numbers stand in for the talk: the pacer counts typed turns and bytes, and reads nothing else.
      const n = Math.min(5_000, Math.max(0, Number(body["typed"]) || 0));
      const bytes = Math.min(8_000_000, Math.max(0, Number(body["bytes"]) || 0));
      const talk: HostTurn[] = [];
      for (let i = 0; i < n; i++) talk.push({ role: "user", text: "", entry: i } as HostTurn);
      talk.push({ role: "assistant", text: "x".repeat(bytes) } as HostTurn);
      const withTalk = { ...input, turns: talk };
      server.counterpart.boundary({ session, scope, kind: "stop" });
      adapter.noteSession("boundary", input);
      const ask = adapter["askAtStop"](withTalk);
      adapter.spawnWorker(input);
      return { stdout: deliverTurn(name, { injection: null, ask }, payload, null, adapter, input).stdout };
    }
    let turn: string | undefined;
    if (name === "user-prompt-submit") {
      // DELIVERED BUT DROPPED: the last answer never reached the computer, so what it "showed" is taken back,
      // or this session would never be shown those memories again.
      const last = turns.get(key);
      if (last !== undefined && body["got"] !== last.id) {
        store["ops"].run("DELETE FROM gate_session WHERE session_id = ?", session);
        store.setGateRecords(last.before.map((r) => ({ sessionId: r.session_id, kind: r.kind, ref: r.ref, turn: r.turn, tier: r.tier, trains: r.trains === null ? null : r.trains === 1, value: r.value, lastDay: r.last_day })) as Parameters<Store["setGateRecords"]>[0]);
      }
      turn = `t${String(++turnNo)}-${String(Date.now())}`;
      turns.set(key, { id: turn, before: store.gateRecords(session) });
      if (turns.size > 2_000) turns.delete(turns.keys().next().value!);
    }
    const result: HookResult = adapter.hook(name, input);
    return { ...(turn === undefined ? {} : { turn }), stdout: deliverTurn(name, result, payload, name === "session-start" ? [] : null, adapter, input).stdout };
  };

  const mcp = async (server: McpServer, caller: HooksKeyCaller, body: Record<string, unknown>): Promise<unknown> => {
    const request = body["request"] as RpcRequest;
    const store = server.counterpart.store;
    const place = placeOf(store, str(body["folder"], 1024)!, str(body["project"], 64));
    const args = (request.params?.["arguments"] ?? {}) as Record<string, unknown>;
    const named = str(args["session"], 128) ?? newest.get(`${caller.keyId}|${place}`);
    const record = named === undefined ? null : readSession(store.dir, named);
    const live = record !== null && isLive(record, Date.now()) ? record : null;
    const scope = live?.scope ?? place;
    const id = `${caller.storeId}|${scope}|${live?.sessionId ?? ""}`;
    let held = servers.get(id);
    if (held === undefined || held.over !== server) {
      const embedder = server["embedderGiven"];
      held = {
        over: server,
        server: new McpServer({
          counterpart: server.counterpart,
          scope,
          env: {},
          manifestVersion: () => null,
          lifecycle: server["lifecycleOpts"],
          ...(embedder === null ? {} : { embedder }),
          ...(live === null ? {} : { session: live.sessionId }),
        }),
      };
      servers.set(id, held);
      if (servers.size > 200) servers.delete(servers.keys().next().value!);
    }
    return held.server.handle(request);
  };

  return async (req, res, url) => {
    const isHook = url.pathname === "/thin/hook";
    if (!isHook && url.pathname !== "/thin/mcp") return false;
    const began = performance.now();
    let what = "?";
    let status = 500;
    let who: string | null = null;
    const answer = (code: number, body: unknown): true => {
      status = code;
      send(res, code, body);
      return true;
    };
    try {
      const bearer = /^Bearer (cph_[A-Za-z0-9_-]{43})$/.exec(req.headers["authorization"] ?? "")?.[1];
      const caller = bearer === undefined || req.headers["origin"] !== undefined ? null : opts.accounts.hooksKeys.caller(bearer);
      if (caller === null || bearer === undefined) {
        req.resume();
        return answer(401, { v: THIN_VERSION, error: "key" });
      }
      const n = flying.get(caller.personId) ?? 0;
      if (req.method !== "POST" || n >= IN_FLIGHT || !minute.take(caller.keyId)) {
        req.resume();
        return answer(req.method !== "POST" ? 405 : 429, { v: THIN_VERSION, error: "busy" });
      }
      flying.set(caller.personId, n + 1);
      who = caller.personId;
      const body = await read(req, isHook ? HOOK_BODY_MAX : MCP_BODY_MAX);
      if (body === null || str(body["folder"], 1024) === undefined) return answer(400, { v: THIN_VERSION, error: "body" });
      if (isHook ? EVENTS[String(body["event"])] === undefined || !/^[A-Za-z0-9_-]{1,128}$/.test(String(body["session"])) : typeof (body["request"] as RpcRequest | undefined)?.method !== "string") {
        return answer(400, { v: THIN_VERSION, error: "body" });
      }
      what = isHook ? String(body["event"]) : "mcp";
      const budget = Math.min(30_000, Math.max(100, Number(body["budgetMs"]) || 1_500));
      const out = await opts.tenants.withTenant(caller.storeId, caller.timeZone === undefined ? {} : { timeZone: caller.timeZone }, (target, server) =>
        target.serial(async () => {
          // At its turn: the key still stands, and somebody is still waiting for the answer.
          if (opts.accounts.hooksKeys.caller(bearer) === null) return { code: 401 as const };
          if (performance.now() - began > budget) return { code: 503 as const };
          return { code: 200 as const, body: isHook ? hook(server, caller, body) : { response: await mcp(server, caller, body) } };
        }),
      );
      return answer(out.code, out.code === 200 ? { v: THIN_VERSION, ...out.body } : { v: THIN_VERSION, error: out.code === 401 ? "key" : "deadline" });
    } catch (err) {
      opts.log?.(`thin error ${err instanceof Error ? `${err.name} ${(err.stack ?? "").split("\n").slice(1, 5).map((l) => l.trim().replace(/\(.*\/(src|hosted)\//, "($1/")).join(" < ")}` : "?"}`);
      return answer(500, { v: THIN_VERSION, error: "failed" });
    } finally {
      if (who !== null) flying.set(who, Math.max(0, (flying.get(who) ?? 1) - 1));
      opts.log?.(`thin ${what} status=${String(status)} ms=${String(Math.round(performance.now() - began))}`);
    }
  };
}
