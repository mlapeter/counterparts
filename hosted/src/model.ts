/**
 * THE MODEL BEHIND AN INTERFACE (DEMO D1, 2026-12-15; ported from the living journal's
 * `server/src/model.ts`, 2026-11-12). The loop (`turn.ts`) talks to a `Model`, so tests
 * script one (`ScriptedModel`, no network) and the paid one is swapped in by configuration.
 *
 * Nothing here knows the demo: no cap, no cookie, no kind. A product on hosted (the /try/
 * demo, a resident later) builds its frame around `runTurn` and hands in a `Model`.
 *
 * THE KEY: `AnthropicModel` takes its API key as an argument, never from the zero-argument
 * client, so one server can hold two products' keys (the demo's, a resident's) and neither
 * picks up the other's, or a developer's `ant auth login` profile.
 */
import Anthropic from "@anthropic-ai/sdk";

export interface ModelRequest {
  readonly model: string;
  readonly effort: "low" | "medium" | "high";
  /** Stable text first (cached), then per-conversation text. */
  readonly system: readonly { readonly text: string; readonly cache: boolean }[];
  readonly tools: readonly Anthropic.Tool[];
  readonly messages: readonly Anthropic.MessageParam[];
  /** A hard cap on thinking plus reply text together. */
  readonly maxTokens: number;
  /** False: no breakpoint on the conversation (an ask that is one call, whose cache write nothing reads). */
  readonly cacheConversation?: boolean;
  /** A short call raced against a clock (the crisis check): its own timeout, and no retries. */
  readonly timeoutMs?: number;
  /** "disabled": no extended thinking (a one-word classifier). Accepted on Haiku 5.5 at effort high or below. */
  readonly thinking?: "disabled";
}

export interface Usage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  calls: number;
}

export const NO_USAGE: Usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, calls: 0 };

export function addUsage(a: Usage, b: Usage): Usage {
  return { input: a.input + b.input, output: a.output + b.output, cacheRead: a.cacheRead + b.cacheRead, cacheWrite: a.cacheWrite + b.cacheWrite, calls: a.calls + b.calls };
}

export interface ModelResponse {
  readonly content: readonly Anthropic.ContentBlock[];
  readonly stopReason: string | null;
  readonly usage: Usage;
  /** The model that answered (a server-side fallback can answer for the one asked). Absent: the one asked. */
  readonly servedBy?: string;
}

export interface Model {
  readonly name: string;
  create(req: ModelRequest): Promise<ModelResponse>;
}

/**
 * Models whose refusals the API can rescue server-side (`fallbacks: "default"`, beta
 * `server-side-fallback-2026-07-01`; claude-api skill, cached 2026-11-03). Haiku 5.5 has
 * none: a refusal there comes back as `stop_reason: "refusal"`, and the frame says a fixed line.
 */
export const FALLBACK_MODELS: ReadonlySet<string> = new Set(["claude-opus-5-5", "claude-opus-5", "claude-sonnet-5-5", "claude-fable-5-2", "claude-fable-5-1"]);

/**
 * PRICES, in US dollars per million tokens (claude-api skill's table, cached 2026-11-03;
 * cache reads 0.1x input except where the table says, cache writes 1.25x input for the
 * 5-minute cache). Haiku 5.5's are its rates up to 100K prompt tokens; nothing here sends
 * a prompt near that. A model not listed is priced as Opus 5.5, the dearest one this
 * server would name, so an unknown id over-counts rather than under-counts.
 */
export interface Price {
  readonly input: number;
  readonly output: number;
  readonly cacheRead: number;
  readonly cacheWrite: number;
}

export const PRICES: Readonly<Record<string, Price>> = {
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  "claude-sonnet-5": { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
};

export function priceOf(model: string): Price {
  const exact = PRICES[model];
  if (exact !== undefined) return exact;
  // A served model's id may carry a suffix (a snapshot date): the longest listed id it starts with.
  const prefix = Object.keys(PRICES)
    .filter((k) => model.startsWith(`${k}-`) || model.startsWith(`${k}@`))
    .sort((a, b) => b.length - a.length)[0];
  return PRICES[prefix ?? "claude-opus-5-5"] as Price;
}

/** What `usage` cost on `model`, in micro-dollars (whole numbers, so a ledger adds them exactly). Rounded up. */
export function costMicros(model: string, usage: Usage): number {
  const p = priceOf(model);
  // $ per million tokens is micro-dollars per token.
  return Math.ceil(usage.input * p.input + usage.output * p.output + usage.cacheRead * p.cacheRead + usage.cacheWrite * p.cacheWrite);
}

/**
 * The most a call could cost before it is made: every input token as an uncached one
 * (dearer than a cache write is not possible except on a write, so the write rate), and
 * the whole `maxTokens` out. `inputTokens` is the caller's estimate.
 */
export function worstCaseMicros(model: string, inputTokens: number, maxTokens: number): number {
  const p = priceOf(model);
  return Math.ceil(inputTokens * Math.max(p.input, p.cacheWrite) + maxTokens * p.output);
}

/**
 * A generous count of a request's input tokens without a call: three characters a token
 * for every word sent (system, tools, messages), plus a margin. Real English runs nearer
 * four; the estimate is only ever used to reserve, and the ledger settles the real count.
 */
export function estimateInputTokens(req: Pick<ModelRequest, "system" | "tools" | "messages">): number {
  let chars = 0;
  for (const s of req.system) chars += s.text.length;
  chars += JSON.stringify(req.tools).length;
  chars += JSON.stringify(req.messages).length;
  return Math.ceil(chars / 3) + 512;
}

export class AnthropicModel implements Model {
  readonly name = "anthropic-api";
  private readonly client: Anthropic;
  /** False: never the server-side fallback (the demo: a refusal gets its own fixed line, and the fallback bills at another rate). */
  private readonly serverFallback: boolean;

  /**
   * `apiKey`: the product's own key, read from its own environment variable by the entry point. Never the zero-arg
   * client. `timeoutMs` and `maxRetries`: each call's own clock and retries (the SDK's defaults are 10 minutes and 2,
   * too long for a person waiting on a reply). A request's own `timeoutMs` still wins for that call.
   */
  constructor(opts: { apiKey: string; client?: Anthropic; timeoutMs?: number; maxRetries?: number; serverFallback?: boolean }) {
    this.serverFallback = opts.serverFallback ?? true;
    this.client = opts.client ?? new Anthropic({ apiKey: opts.apiKey, ...(opts.timeoutMs === undefined ? {} : { timeout: opts.timeoutMs }), ...(opts.maxRetries === undefined ? {} : { maxRetries: opts.maxRetries }) });
  }

  async create(req: ModelRequest): Promise<ModelResponse> {
    // Breakpoints: the last tool (the tool list is the same for every call of one ask), each
    // system block that asks for it, and the last block of the conversation, so each round of
    // a tool loop reads the rounds before it from cache. Four in all, the API's limit.
    const tools = req.tools.map((t, i) => (i === req.tools.length - 1 ? { ...t, cache_control: { type: "ephemeral" as const } } : t));
    const system = req.system.map((s) => ({ type: "text" as const, text: s.text, ...(s.cache ? { cache_control: { type: "ephemeral" as const } } : {}) }));
    const messages = req.messages.map((m, i) => {
      if (i !== req.messages.length - 1 || req.cacheConversation === false) return m;
      const mark = { cache_control: { type: "ephemeral" as const } };
      if (typeof m.content === "string") return { ...m, content: [{ type: "text" as const, text: m.content, ...mark }] };
      const blocks = [...m.content];
      const last = blocks[blocks.length - 1];
      if (last !== undefined) blocks[blocks.length - 1] = { ...last, ...mark } as typeof last;
      return { ...m, content: blocks };
    });
    const body = {
      model: req.model,
      max_tokens: req.maxTokens,
      system,
      ...(tools.length === 0 ? {} : { tools }),
      messages,
      output_config: { effort: req.effort },
      ...(req.thinking === "disabled" ? { thinking: { type: "disabled" as const } } : {}),
    };
    const options = req.timeoutMs === undefined ? undefined : { timeout: req.timeoutMs, maxRetries: 0 };
    const useFallback = this.serverFallback && FALLBACK_MODELS.has(req.model);
    // The beta surface is typed apart from the stable one; the request shapes used here are the same on both.
    const res = (useFallback
      ? await this.client.beta.messages.create({ ...body, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" } as never, options)
      : await this.client.messages.create(body as never, options)) as unknown as Anthropic.Message;
    const u = res.usage;
    return {
      content: res.content,
      stopReason: res.stop_reason,
      usage: {
        input: u.input_tokens ?? 0,
        output: u.output_tokens ?? 0,
        cacheRead: u.cache_read_input_tokens ?? 0,
        cacheWrite: u.cache_creation_input_tokens ?? 0,
        calls: 1,
      },
      servedBy: typeof res.model === "string" ? res.model : req.model,
    };
  }
}

/**
 * Was the connection lost before any of the answer came? The SDK's `APIConnectionError` (thrown only while waiting for
 * the response to begin; a body cut off half-way is another error), and not its timeout subclass, an abort of ours, or
 * an error the API answered with a status.
 */
export function lostConnection(err: unknown): boolean {
  return err instanceof Anthropic.APIConnectionError && !(err instanceof Anthropic.APIConnectionTimeoutError);
}

/** One scripted step: what the model "says" given the request so far. */
export type ScriptedStep = (req: ModelRequest) => {
  readonly text?: string;
  readonly tool?: { readonly name: string; readonly input: Record<string, unknown> };
  readonly stopReason?: string;
  readonly usage?: Partial<Usage>;
};

/**
 * A scripted model for tests and for a local run with no key: each call takes the next
 * step; when the steps run out it answers with `fallbackText`. Never reaches a network.
 */
export class ScriptedModel implements Model {
  readonly name = "scripted";
  readonly requests: ModelRequest[] = [];
  private n = 0;
  private readonly steps: ScriptedStep[];
  private readonly fallbackText: string;

  constructor(steps: readonly ScriptedStep[] = [], fallbackText = "(scripted reply) I read that.") {
    this.steps = [...steps];
    this.fallbackText = fallbackText;
  }

  /** More steps, after the ones still waiting. */
  push(...steps: ScriptedStep[]): void {
    this.steps.push(...steps);
  }

  async create(req: ModelRequest): Promise<ModelResponse> {
    this.requests.push(req);
    const step = this.steps[this.n++];
    const out = step === undefined ? { text: this.fallbackText } : step(req);
    const content: unknown[] = [];
    if (out.text !== undefined) content.push({ type: "text", text: out.text, citations: null });
    if (out.tool !== undefined) content.push({ type: "tool_use", id: `toolu_scripted_${String(this.n)}`, name: out.tool.name, input: out.tool.input });
    return {
      content: content as Anthropic.ContentBlock[],
      stopReason: out.stopReason ?? (out.tool !== undefined ? "tool_use" : "end_turn"),
      usage: { input: 100, output: 20, cacheRead: 0, cacheWrite: 0, calls: 1, ...out.usage },
    };
  }
}
