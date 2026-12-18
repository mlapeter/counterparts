/**
 * ONE ASK OF THE MODEL, WITH THE ENGINE'S TOOLS ANSWERED IN-PROCESS until the model stops
 * calling them (DEMO D1, 2026-12-15; ported from the living journal's `server/src/turn.ts`
 * `runTurn`, 2026-11-12).
 *
 * GENERIC ON PURPOSE (ROADMAP 12-15): nothing here knows a demo, a cookie, a cap, a kind or
 * where chat text is kept. The caller names the tools offered, the rounds, the reply's token
 * cap and the system text, and runs each engine call in the store's own queue. A product's
 * frame (the /try/ demo, `demo.ts`; a resident later) sits around it. Spend is metered by
 * wrapping the `Model` (`spend.ts#MeteredModel`), not here.
 *
 * Left behind from the journal: its ask kinds and their tool tables, its app-only memory
 * label and its "reply is never only a receipt" rule. Its app tools stay (`AppTool`). The journal's
 * history of why each remains is in that repository.
 */
import type Anthropic from "@anthropic-ai/sdk";

import { toolDefinitions } from "../../src/adapters/mcp/index.js";
import { NO_USAGE, addUsage } from "./model.js";
import type { Model, Usage } from "./model.js";

/** The host whose tool descriptions the loop offers: a chat host with no hooks of its own. */
export const CHAT_HOST = "claude-ai";

const defsCache = new Map<string, Map<string, Anthropic.Tool>>();

/** The engine's own definitions of `names`, in that order, as one host words them. An unknown name is left out. */
export function engineTools(names: readonly string[], host: string = CHAT_HOST): Anthropic.Tool[] {
  let defs = defsCache.get(host);
  if (defs === undefined) {
    defs = new Map();
    for (const d of toolDefinitions(host) as { name: string; description: string; inputSchema: Record<string, unknown> }[]) {
      defs.set(d.name, { name: d.name, description: d.description, input_schema: d.inputSchema as Anthropic.Tool["input_schema"] });
    }
    defsCache.set(host, defs);
  }
  const out: Anthropic.Tool[] = [];
  for (const name of names) {
    const t = defs.get(name);
    if (t !== undefined) out.push(t);
  }
  return out;
}

export interface ToolCall {
  readonly name: string;
  readonly input: Record<string, unknown>;
  readonly ok: boolean;
  readonly result: string;
  /** The engine's structured answer, when it gave one (a `remember`'s id). */
  readonly structured: Record<string, unknown> | null;
}

export interface TurnResult {
  /** The model's LAST message only: what it said before a tool call is never shown. */
  readonly text: string;
  readonly calls: readonly ToolCall[];
  readonly usage: Usage;
  /** Why the loop ended: the model's last stop reason (`end_turn`, `max_tokens`, `refusal`, ...), or `rounds` when it was cut off. */
  readonly ended: string;
}

/**
 * A tool the product answers itself, beside the engine's (the journal's look-back; a resident's phone or work
 * files later). Offered first, so the engine's tools stay last and the cache breakpoint on the final tool holds.
 */
export interface AppTool {
  readonly def: Anthropic.Tool;
  run(input: Record<string, unknown>): string | Promise<string>;
}

export interface TurnInput {
  readonly model: Model;
  readonly modelId: string;
  readonly effort: "low" | "medium" | "high";
  /** The engine tools offered, by name (`engineTools`). Empty: none. */
  readonly tools: readonly string[];
  /** The product's own tools, answered by `run`, never by the engine. */
  readonly appTools?: readonly AppTool[];
  /** Whose words the tool descriptions are in. Default `CHAT_HOST`. */
  readonly host?: string;
  /**
   * An engine tool's definition offered in place of the host's own, by name (RES1e: a resident's `recall` with its
   * diary's `transcripts` mode). Only tools named in `tools` are replaced; absent: the host's definitions, unchanged.
   */
  readonly toolDefs?: readonly Anthropic.Tool[];
  /**
   * One engine tool call. The caller runs each inside the store's own queue (hosted's
   * `target.serial`), one at a time, holding the store for the call only, never the turn.
   */
  readonly call: (name: string, args: Record<string, unknown>) => Promise<unknown>;
  /** The engine session every call is made under (the wake's); a session the model names is replaced by it. */
  readonly session: string;
  /** Errors that end the turn rather than being told to the model (a store locked for deletion, a spend cap). */
  readonly fatal?: (err: unknown) => boolean;
  /** Stable text first (cached), then per-conversation text (the wake). */
  readonly system: readonly { readonly text: string; readonly cache: boolean }[];
  readonly history: readonly { readonly role: "user" | "assistant"; readonly text: string }[];
  readonly user: string;
  /** The most model calls in one turn. */
  readonly maxRounds: number;
  /** The most tool calls answered in one turn; one past it is told it can't, and the model answers. Absent: no limit but the rounds. */
  readonly maxToolCalls?: number;
  /** Each call's cap on thinking plus reply. */
  readonly maxTokens: number;
}

function resultOf(res: unknown): { text: string; isError: boolean; structured: Record<string, unknown> | null } {
  const r = res as { content?: { type?: string; text?: string }[]; isError?: boolean; structuredContent?: unknown };
  const text = (r.content ?? []).map((c) => (c.type === "text" ? (c.text ?? "") : "")).join("\n");
  const s = r.structuredContent;
  return { text, isError: r.isError === true, structured: s !== null && typeof s === "object" && !Array.isArray(s) ? (s as Record<string, unknown>) : null };
}

export const NO_MORE_CALLS = "No more tool calls this turn. Answer the person now, with what you have.";

/** The calls a turn had answered when it threw (`runTurn` attaches them to the error it rethrows), or none. */
const CALLS_SO_FAR = Symbol("turn.callsSoFar");

/**
 * What a turn that threw had already done (TRY3 review): its answered calls, attached to the error. A product that
 * keeps track of what its tools changed (the demo's panel, a forget's words) reads them here, so a model call that
 * fails after a delete still has its delete seen.
 */
export function callsBeforeThrow(err: unknown): readonly ToolCall[] {
  if (err === null || typeof err !== "object") return [];
  const calls = (err as { [CALLS_SO_FAR]?: unknown })[CALLS_SO_FAR];
  return Array.isArray(calls) ? (calls as ToolCall[]) : [];
}

export async function runTurn(input: TurnInput): Promise<TurnResult> {
  const calls: ToolCall[] = [];
  try {
    return await runTurnInto(input, calls);
  } catch (err) {
    if (err !== null && typeof err === "object" && calls.length > 0) {
      try {
        Object.defineProperty(err, CALLS_SO_FAR, { value: [...calls], enumerable: false, configurable: true });
      } catch {
        /* a frozen error carries none */
      }
    }
    throw err;
  }
}

async function runTurnInto(input: TurnInput, calls: ToolCall[]): Promise<TurnResult> {
  const mine = new Map((input.appTools ?? []).map((t) => [t.def.name, t]));
  const replaced = new Map((input.toolDefs ?? []).map((t) => [t.name, t]));
  const tools = [...(input.appTools ?? []).map((t) => t.def), ...engineTools(input.tools, input.host ?? CHAT_HOST).map((t) => replaced.get(t.name) ?? t)];
  const allowed = new Set(tools.map((t) => t.name));
  const messages: Anthropic.MessageParam[] = [...input.history.map((h) => ({ role: h.role, content: h.text })), { role: "user" as const, content: input.user }];
  let usage = NO_USAGE;
  let text = "";
  for (let round = 0; round < input.maxRounds; round++) {
    const res = await input.model.create({
      model: input.modelId,
      effort: input.effort,
      system: input.system,
      tools,
      messages,
      maxTokens: input.maxTokens,
    });
    usage = addUsage(usage, res.usage);
    const said = res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n").trim();
    // The last message only, as `TurnResult.text` says: words before a tool call are never shown, even when the
    // last message has none (the frame then says its own fixed line).
    text = said;
    const uses = res.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
    if (res.stopReason !== "tool_use" || uses.length === 0) return { text, calls, usage, ended: res.stopReason ?? "end_turn" };
    // The whole content goes back unchanged (thinking blocks included), then every result in one user message.
    messages.push({ role: "assistant", content: res.content as Anthropic.ContentBlockParam[] });
    const results: Anthropic.ToolResultBlockParam[] = [];
    for (const use of uses) {
      const args = { ...(use.input as Record<string, unknown>) };
      // Always the turn's own session: a session id the model names (an older one, a made-up one) would be refused.
      args["session"] = input.session;
      let out: { text: string; isError: boolean; structured: Record<string, unknown> | null };
      if (!allowed.has(use.name)) out = { text: `No tool named ${use.name} is offered here.`, isError: true, structured: null };
      else if (input.maxToolCalls !== undefined && calls.length >= input.maxToolCalls) out = { text: NO_MORE_CALLS, isError: true, structured: null };
      else {
        const own = mine.get(use.name);
        try {
          out = own !== undefined ? { text: await own.run(use.input as Record<string, unknown>), isError: false, structured: null } : resultOf(await input.call(use.name, args));
        } catch (err) {
          if (input.fatal?.(err) === true) throw err;
          out = { text: `The tool failed: ${err instanceof Error ? err.message : String(err)}`, isError: true, structured: null };
        }
        calls.push({ name: use.name, input: args, ok: !out.isError, result: out.text, structured: out.structured });
      }
      results.push({ type: "tool_result", tool_use_id: use.id, content: out.text, ...(out.isError ? { is_error: true } : {}) });
    }
    messages.push({ role: "user", content: results });
  }
  return { text, calls, usage, ended: "rounds" };
}
