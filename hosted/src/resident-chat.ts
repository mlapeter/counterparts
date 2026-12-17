/**
 * A PRIVATE CHAT WITH A RESIDENT (RES1c, 2026-12-17; brief `2026-12-17-briefs/RES1c-private-chat.md`, Mike 12-17:
 * "token in url etc to keep it private for just me and you to use").
 *
 * Two people, one link each, per resident: Mike and Étienne (`RESIDENT_CHAT_HOLDERS`). The site's page
 * (`counterparts.ai/r/<name>/#k=<token>`, the site's lane) talks to three doors here, JSON, POST only:
 *
 *   POST /resident/<name>/state   {k}          who this link is, the open conversation's lines and steps, the panel
 *                                              (recent memories, its page, last night's dream and reflection), the spend
 *   POST /resident/<name>/turn    {k, text}    one message, as its holder: opens a conversation when none is open
 *   POST /resident/<name>/close   {k}          "end conversation": the lines go now, then the close runs
 *
 * THE TOKEN: 32 random bytes (256 bits), base64url, made by the CLI only (`main.ts resident <name> chat-link
 * mike|etienne [--rotate]`) and printed there once; only its SHA-256 is kept, in the control database
 * (`resident_chat_links`). It travels in the URL's FRAGMENT, which a browser never sends, and the page posts it in
 * the BODY (`k`) or a header (`x-counterparts-key`), never a path or a query, so no access log sees it. The Origin
 * check (`RESIDENT_ORIGINS`, exact origins only) is the CSRF guard beside it, never a way in. Nothing here
 * writes it anywhere: no log, event, error or answer.
 *
 * THE SAME 404 BY CONSTRUCTION: a missing, malformed, wrong or rotated token, another resident's token, a token only
 * in the query, a page from another origin, a resident that doesn't exist, and residents off (no key) all return
 * `false` from the route, so the server's own 404 answers, word for word what an unknown path gets. So does a
 * preflight while residents are off. That 404 carries no CORS headers: to the page it reads as a failed fetch.
 *
 * WHAT THE RESIDENT KNOWS: the conversation is named in its frame for the holder who opened it, with both holders
 * named (`residents.ts#residentChatWith`), and EVERY message starts with who wrote it (`[From Étienne]`), so either
 * may write in the same conversation. The engine's `saidBy` can't name a person (owner, itself, inferred), so the
 * frame asks it to say whose words a memory holds in the memory itself. Its tools are memory tools only
 * (`RESIDENT_TOOLS.chat`: remember, which also settles; recall; delete_memory; self_page): no phone, no work files.
 *
 * NO TRANSCRIPT (RES1 decision 3): the page's lines live in this process's memory only while the conversation is
 * open, and go when it ends: "end conversation" drops them at once (before the close runs), and an idle conversation
 * is closed by the app's 10-minute timer (`sweep`, `RESIDENT_IDLE_CLOSE_MS`), whatever `RESIDENT_SCHEDULE` says (the
 * schedule still gates nights and beats). The resident's own history (what its close writes up from) is the frame's
 * (`Residents`), kept only until its close has run. ONE store, no copies: the resident's own.
 *
 * SPEND: the resident's own pot and cap (RES1a): resting at the cap (no new conversation), a conversation that
 * crosses it finishes and is told, the ceiling stops a reply. The page shows the month's spend as one line.
 */
import type { IncomingMessage, ServerResponse } from "node:http";

import type { McpServer } from "../../src/adapters/mcp/server.js";
import type { Accounts } from "./accounts.js";
import { demoSteps } from "./demo.js";
import type { DemoStep } from "./demo.js";
import { NO_USAGE } from "./model.js";
import { RESIDENT_CHAT_HOLDERS, RESIDENT_NAME, chatTokenHash } from "./resident-registry.js";
import { RESIDENT_CEILING_SHARE, RESIDENT_IDLE_CLOSE_MS, RESIDENT_SLOW_SHARE, RESIDENT_WORDS, ResidentRefused, monthTurns, residentChatWith } from "./residents.js";
import type { ResidentPace, ResidentReply, Residents } from "./residents.js";
import type { ToolCall } from "./turn.js";
import { RateLimit } from "./web.js";

/** The longest message (a letter fits: Étienne's first message is one). */
export const RESIDENT_CHAT_MAX_CHARS = 40_000;
/** The largest body a door reads. */
export const RESIDENT_CHAT_MAX_BODY_BYTES = 256 * 1024;
/** Per link: messages and closes an hour, and state reads an hour (loose; tighten on a real issue). */
export const RESIDENT_CHAT_TURNS_PER_HOUR = 60;
export const RESIDENT_CHAT_READS_PER_HOUR = 600;
/** How many recent memories the panel lists. */
export const RESIDENT_CHAT_MEMORIES = 20;
/** The header a page may carry the token in, instead of the body. */
export const RESIDENT_CHAT_KEY_HEADER = "x-counterparts-key";
/** A token's shape: 32 bytes, base64url, no padding. */
export const RESIDENT_CHAT_TOKEN = /^[A-Za-z0-9_-]{43}$/;
/** An origin the doors may answer: exact, `scheme://host[:port]`. Never a wildcard, `null` or a path. */
export const RESIDENT_ORIGIN = /^https?:\/\/[A-Za-z0-9.-]+(:\d{1,5})?$/;

/** The steward among the holders (named so in the frame). */
const STEWARD = "mike";

/** "Reel" from `reel`. */
export function residentDisplayName(name: string): string {
  return `${name.charAt(0).toUpperCase()}${name.slice(1)}`;
}

/** What the page is told when nothing could start or go through (for a person, never the operator's commands). */
export const RESIDENT_CHAT_WORDS = {
  busy: (who: string): string => `${who} is busy just now (another conversation, its night, or closing the last one). Try again in a few minutes.`,
  resting: (who: string, turns: string): string => `${who} has used this month's budget and rests until ${turns}.`,
  paused: (who: string): string => `${who} is paused just now.`,
  gone: (who: string): string => `${who} can't be reached just now.`,
  failed: "That didn't go through. Try again in a moment.",
  tooLong: `That message is too long (at most ${String(RESIDENT_CHAT_MAX_CHARS)} characters).`,
  slowDown: "Too many messages for now. Try again in a little while.",
} as const;

export interface ResidentChatOptions {
  /** Browser origins the doors answer (CORS, and the Origin every POST must carry): `RESIDENT_ORIGINS`, else the site's. Only exact ones are kept. */
  readonly origins: readonly string[];
  readonly turnsPerHour?: number;
  readonly readsPerHour?: number;
}

export interface ResidentChatDeps {
  readonly residents: Residents;
  readonly accounts: Accounts;
  /** Whether residents are on (their key is set). Off: every door answers as an unknown path. */
  readonly on: () => boolean;
  readonly now?: () => number;
  /** Told an error that became a 500 (never the token: nothing here puts it in an error). */
  readonly onError?: (err: unknown) => void;
}

/** A step the panel shows: the demo's (`demo.ts#demoSteps`), and the page's own read or rewrite. */
export type ResidentChatStep = DemoStep | { readonly tool: "self_page"; readonly ok: boolean; readonly summary: string };

interface ChatLine {
  readonly role: "user" | "assistant";
  /** Who wrote it: a holder's name, or the resident's. */
  readonly who: string;
  readonly text: string;
  readonly turn: number;
  readonly at: number;
}

/** An open conversation's page side, in memory only: dropped the moment the conversation ends. */
interface Open {
  readonly conversation: string;
  readonly lines: ChatLine[];
  readonly steps: { turn: number; steps: ResidentChatStep[] }[];
  turn: number;
  /** Its last message: past `RESIDENT_IDLE_CLOSE_MS` its lines go at the next sweep, whatever its close does. */
  lastAt: number;
  /** A message is being answered now: never idle, whatever `lastAt` says (it is set when the reply lands). */
  inFlight: boolean;
}

class BadBody extends Error {}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const type = req.headers["content-type"];
  if (typeof type !== "string" || !/^application\/json\s*(;|$)/i.test(type)) throw new BadBody();
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const b = chunk as Buffer;
    size += b.length;
    if (size > RESIDENT_CHAT_MAX_BODY_BYTES) throw new BadBody();
    chunks.push(b);
  }
  if (size === 0) return {};
  try {
    const v = JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
    if (v === null || typeof v !== "object" || Array.isArray(v)) throw new BadBody();
    return v as Record<string, unknown>;
  } catch {
    throw new BadBody();
  }
}

const dollars = (micros: number): string => `$${(micros / 1e6).toFixed(2)}`;

/** The steps of one turn: the demo's for remember, recall and delete_memory; the page's own in fixed words. */
export function chatSteps(calls: readonly ToolCall[], session: string | null): ResidentChatStep[] {
  const out: ResidentChatStep[] = [];
  for (const c of calls) {
    if (c.name === "self_page") {
      const wrote = typeof c.input["body"] === "string" || typeof c.input["short"] === "string";
      out.push({ tool: "self_page", ok: c.ok, summary: !c.ok ? "its page: that didn't work" : wrote ? "rewrote its page" : "read its page" });
      continue;
    }
    out.push(...demoSteps({ text: "", calls: [c], usage: NO_USAGE, ended: "end_turn" }, session));
  }
  return out;
}

export class ResidentChat {
  private readonly deps: ResidentChatDeps;
  private readonly origins: ReadonlySet<string>;
  private readonly now: () => number;
  private readonly turns: RateLimit;
  private readonly reads: RateLimit;
  /** The page side of each resident's open private-chat conversation, by resident name. */
  private readonly open = new Map<string, Open>();

  constructor(deps: ResidentChatDeps, opts: ResidentChatOptions) {
    this.deps = deps;
    this.origins = new Set(opts.origins.filter((o) => RESIDENT_ORIGIN.test(o)));
    this.now = deps.now ?? ((): number => Date.now());
    this.turns = new RateLimit(opts.turnsPerHour ?? RESIDENT_CHAT_TURNS_PER_HOUR, 60 * 60 * 1000, this.now);
    this.reads = new RateLimit(opts.readsPerHour ?? RESIDENT_CHAT_READS_PER_HOUR, 60 * 60 * 1000, this.now);
    // A conversation that ends anywhere (this door's close, the sweep, its close's last try) takes its lines with it.
    deps.residents.onEnded((conversation) => {
      for (const [name, o] of this.open) if (o.conversation === conversation) this.open.delete(name);
    });
  }

  /**
   * The app's timer: an idle chat's lines dropped first (so a close that then fails, or waits on the ceiling, never
   * keeps them on the page), then idle private-chat conversations closed (and a failed close tried again), whatever
   * the schedule says. Never throws.
   */
  async sweep(): Promise<number> {
    for (const [name, o] of this.open) if (!o.inFlight && this.now() - o.lastAt >= RESIDENT_IDLE_CLOSE_MS) this.open.delete(name);
    if (!this.deps.on()) return 0;
    try {
      return await this.deps.residents.sweepConversations({ chatOnly: true });
    } catch {
      return 0;
    }
  }

  /** Open conversations with page lines, for a status line and tests. */
  openChats(): number {
    return this.open.size;
  }

  /**
   * RES1e: at start, the open conversations that kept their lines come back (`Residents#reopenKept`) with their page
   * lines, so the page shows them and "end conversation" still writes up. Never throws. Returns how many came back.
   */
  async reload(): Promise<number> {
    if (!this.deps.on()) return 0;
    try {
      const holders = Object.values(RESIDENT_CHAT_HOLDERS);
      const steward = RESIDENT_CHAT_HOLDERS[STEWARD] ?? "Mike";
      const back = await this.deps.residents.reopenKept((opener) => ({ withWhom: residentChatWith(opener, holders, steward), keptWithWhom: residentChatWith(opener, holders, steward, true) }));
      for (const b of back) {
        const lines: ChatLine[] = [];
        let turn = 0;
        for (const l of b.lines) {
          if (l.role === "user") turn += 1;
          lines.push({ role: l.role, who: l.who, text: l.text, turn: Math.max(1, turn), at: l.at });
        }
        this.open.set(b.name, { conversation: b.conversation, lines, steps: [], turn, lastAt: this.now(), inFlight: false });
      }
      return back.length;
    } catch {
      return 0;
    }
  }

  /**
   * RES1e: "Past conversations", for a link's holder only (the route's gate): the kept ones listed (date, who, a line
   * count), or one of them read-only with `id`. Never a forgotten or erased one. A resident that never kept one lists
   * none, whatever its switch says.
   */
  private async pastBody(name: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
    const kept = this.deps.residents.keeps(name);
    const id = typeof body["id"] === "string" ? body["id"] : null;
    if (id === null) return { resident: name, transcripts: kept, conversations: this.deps.residents.pastConversations(name) };
    let lines: Awaited<ReturnType<Residents["pastConversation"]>> = null;
    try {
      lines = /^[0-9a-f-]{36}$/.test(id) ? await this.deps.residents.pastConversation(name, id) : null;
    } catch (err) {
      if (!(err instanceof ResidentRefused)) throw err;
    }
    if (lines === null) return { resident: name, transcripts: kept, conversation: null };
    return { resident: name, transcripts: kept, conversation: { id, lines: lines.map((l) => ({ role: l.role, who: l.who, text: l.text, at: l.at })) } };
  }

  // ── the doors ─────────────────────────────────────────────────────────────

  private headers(req: IncomingMessage): Record<string, string> {
    const from = req.headers["origin"];
    return {
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      Vary: "Origin",
      ...(typeof from === "string" && this.origins.has(from) ? { "Access-Control-Allow-Origin": from } : {}),
    };
  }

  private json(req: IncomingMessage, res: ServerResponse, status: number, body: Record<string, unknown>): void {
    if (res.headersSent) return;
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", ...this.headers(req) });
    res.end(`${JSON.stringify(body)}\n`);
  }

  /** The route (`server.ts#Route`). `false` for anything that isn't a good link's request: the server's own 404 answers. */
  readonly route = async (req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> => {
    if (!url.pathname.startsWith("/resident/")) return false;
    if (!this.deps.on()) return false;
    const m = /^\/resident\/([^/]+)\/(state|turn|close|past)$/.exec(url.pathname);
    if (m === null || !RESIDENT_NAME.test(m[1] ?? "")) return false;
    const from = req.headers["origin"];
    if (typeof from !== "string" || !this.origins.has(from)) return false;
    if (req.method === "OPTIONS") {
      // A preflight carries no token: it says nothing about whether this resident exists.
      req.resume();
      res.writeHead(204, { ...this.headers(req), "Access-Control-Allow-Methods": "POST", "Access-Control-Allow-Headers": `content-type, ${RESIDENT_CHAT_KEY_HEADER}`, "Access-Control-Max-Age": "600" });
      res.end();
      return true;
    }
    if (req.method !== "POST") return false;
    let body: Record<string, unknown> | null;
    try {
      body = await readBody(req);
    } catch {
      body = null;
    }
    const name = m[1] as string;
    const holder = this.holderOf(req, body, name);
    if (holder === null) return false;
    if (body === null) return this.json(req, res, 400, { error: "body" }), true;
    const door = m[2] as "state" | "turn" | "close" | "past";
    try {
      if (!(door === "state" || door === "past" ? this.reads : this.turns).take(holder.hash)) return this.json(req, res, 429, { error: "slow-down", reply: RESIDENT_CHAT_WORDS.slowDown }), true;
      if (door === "past") this.json(req, res, 200, await this.pastBody(name, body));
      else if (door === "state") this.json(req, res, 200, await this.stateBody(name, holder.name));
      else if (door === "turn") await this.turn(req, res, name, holder.name, body);
      else await this.close(req, res, name);
    } catch (err) {
      try {
        this.deps.onError?.(err);
      } catch {
        /* a log, not a gate */
      }
      this.json(req, res, 500, { error: "failed", reply: RESIDENT_CHAT_WORDS.failed });
    }
    return true;
  };

  /** The link's holder, when the token (body `k`, else the header) is a live link to THIS resident; else null. */
  private holderOf(req: IncomingMessage, body: Record<string, unknown> | null, name: string): { name: string; hash: string } | null {
    const header = req.headers[RESIDENT_CHAT_KEY_HEADER];
    const k = typeof body?.["k"] === "string" ? body["k"] : typeof header === "string" ? header : null;
    if (k === null || !RESIDENT_CHAT_TOKEN.test(k)) return null;
    const hash = chatTokenHash(k);
    const link = this.deps.accounts.residents.chatLinkByHash(hash);
    if (link === null || link.name !== name || this.deps.accounts.residents.get(name) === null) return null;
    const holder = Object.hasOwn(RESIDENT_CHAT_HOLDERS, link.holder) ? RESIDENT_CHAT_HOLDERS[link.holder] : undefined;
    return holder === undefined ? null : { name: holder, hash };
  }

  /** The page side of the resident's open conversation, when the frame still has it open. */
  private openOf(name: string): Open | null {
    const o = this.open.get(name);
    if (o === undefined) return null;
    if (this.deps.residents.isOpen(o.conversation)) return o;
    this.open.delete(name);
    return null;
  }

  private spend(name: string, pace: ResidentPace): Record<string, unknown> {
    const b = this.deps.residents.budget(name);
    const used = b.spentMicros + b.reservedMicros;
    return {
      month: b.month,
      spent: dollars(used),
      cap: dollars(b.capMicros),
      pace,
      line: `${dollars(used)} of ${dollars(b.capMicros)} this month${pace === "slow" ? ` (past ${String(Math.round(RESIDENT_SLOW_SHARE * 100))}%)` : pace === "resting" ? ` (resting until ${monthTurns(this.now())})` : ""}; a conversation stops only at ${String(Math.round(RESIDENT_CEILING_SHARE * 100))}%.`,
    };
  }

  /** The panel, read from the resident's own store: recent memories, its page, last night's dream and reflection. */
  private async panel(name: string): Promise<Record<string, unknown>> {
    try {
      return await this.deps.residents.read(name, (server: McpServer) => {
        const c = server.counterpart;
        const store = c.store;
        const today = store.today();
        const since = new Date(Date.parse(`${today}T12:00:00Z`) - 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
        const recentIds = store.list({ type: "memory", archived: false, notSource: "told", learnedOnFrom: since });
        const ids = recentIds.length >= RESIDENT_CHAT_MEMORIES ? recentIds : store.list({ type: "memory", archived: false, notSource: "told" });
        // A memory it deleted is on a hold (undoable for a while): not listed, as the engine's own reads don't.
        const held = new Set(store.holds().map((h) => h.id));
        const memories = ids
          .flatMap((id) => {
            if (held.has(id)) return [];
            const r = store.row(id);
            return r === undefined ? [] : [r];
          })
          .sort((a, b) => (b.created_at ?? 0) - (a.created_at ?? 0) || (a.id < b.id ? 1 : -1))
          .slice(0, RESIDENT_CHAT_MEMORIES)
          .map((r) => ({ id: r.id, title: r.title, text: r.body, kind: r.kind, learnedOn: r.learned_on, saidBy: r.said_by ?? null }));
        const page = c.selfPage();
        const dream = store.dreams({ limit: 5 }).find((d) => d.state !== "undone" && d.journal !== null) ?? null;
        const reflection = store.reflections({ limit: 5 }).find((x) => x.entry !== null) ?? null;
        return {
          memories,
          page: page === null ? null : { body: page.body, revisedOn: page.revisedOn },
          night: {
            dream: dream === null ? null : { date: dream.date, title: dream.title, journal: dream.journal },
            reflection: reflection === null ? null : { date: reflection.date, entry: reflection.entry },
          },
        };
      });
    } catch (err) {
      if (err instanceof ResidentRefused) return { memories: [], page: null, night: { dream: null, reflection: null } };
      throw err;
    }
  }

  private async stateBody(name: string, you: string): Promise<Record<string, unknown>> {
    const pace = this.deps.residents.pace(name);
    const o = this.openOf(name);
    return {
      resident: name,
      name: residentDisplayName(name),
      you,
      pace,
      spend: this.spend(name, pace),
      open: o !== null,
      // A message is being answered now (the page can hold a resend).
      inFlight: o?.inFlight ?? false,
      lines: o === null ? [] : o.lines.map((l) => ({ role: l.role, who: l.who, text: l.text, turn: l.turn })),
      steps: o === null ? [] : (o.steps.at(-1)?.steps ?? []),
      allSteps: o === null ? [] : o.steps.flatMap((t) => t.steps.map((s) => ({ ...s, turn: t.turn }))),
      ...(await this.panel(name)),
    };
  }

  private refusal(req: IncomingMessage, res: ServerResponse, name: string, err: ResidentRefused): void {
    const who = residentDisplayName(name);
    if (err.reason === "busy" || err.reason === "closed") return this.json(req, res, 409, { error: "busy", reply: RESIDENT_CHAT_WORDS.busy(who) });
    if (err.reason === "resting") return this.json(req, res, 503, { error: "resting", reply: RESIDENT_CHAT_WORDS.resting(who, monthTurns(this.now())) });
    if (err.reason === "paused") return this.json(req, res, 503, { error: "paused", reply: RESIDENT_CHAT_WORDS.paused(who) });
    return this.json(req, res, 503, { error: "gone", reply: RESIDENT_CHAT_WORDS.gone(who) });
  }

  private async turn(req: IncomingMessage, res: ServerResponse, name: string, you: string, body: Record<string, unknown>): Promise<void> {
    const text = typeof body["text"] === "string" ? body["text"].replace(/\r\n?/g, "\n").trim() : "";
    if (text.length === 0) return this.json(req, res, 400, { error: "empty" });
    if (text.length > RESIDENT_CHAT_MAX_CHARS) return this.json(req, res, 400, { error: "too-long", reply: RESIDENT_CHAT_WORDS.tooLong });
    const residents = this.deps.residents;
    let o = this.openOf(name);
    let opened = false;
    if (o === null) {
      // Opened only when there is a message to send (its wake claims as it is composed: INTERFACE-GAPS).
      try {
        const holders = Object.values(RESIDENT_CHAT_HOLDERS);
        const steward = RESIDENT_CHAT_HOLDERS[STEWARD] ?? "Mike";
        // RES1e: the with-line it gets while the switch is on (read at each message), beside today's.
        const { conversation } = await residents.open(name, residentChatWith(you, holders, steward), { chat: true, keptWithWhom: residentChatWith(you, holders, steward, true) });
        o = { conversation, lines: [], steps: [], turn: 0, lastAt: this.now(), inFlight: false };
        this.open.set(name, o);
        opened = true;
      } catch (err) {
        if (err instanceof ResidentRefused) return this.refusal(req, res, name, err);
        throw err;
      }
    }
    let reply: ResidentReply;
    const answering = o;
    // A message while another is being answered is refused BEFORE the flag is touched, so only the turn that set
    // `inFlight` clears it (a refused second message must not let the sweep drop a conversation mid-answer).
    if (answering.inFlight) return this.refusal(req, res, name, new ResidentRefused("busy", RESIDENT_WORDS.busy));
    answering.inFlight = true;
    try {
      reply = await residents.say(o.conversation, text, { from: you });
    } catch (err) {
      // A conversation this message opened that has nothing in it is closed at once (no model call): never left busy.
      if (opened && o.lines.length === 0) await residents.close(o.conversation).catch(() => undefined);
      if (err instanceof ResidentRefused) return this.refusal(req, res, name, err);
      throw err;
    } finally {
      answering.inFlight = false;
    }
    const at = this.now();
    o.lastAt = at;
    o.turn += 1;
    const turn = o.turn;
    const who = residentDisplayName(name);
    const said = reply.reply.length === 0 ? "(no reply)" : reply.reply;
    o.lines.push({ role: "user", who: you, text, turn, at }, { role: "assistant", who, text: said, turn, at });
    const steps = chatSteps(reply.calls, null);
    o.steps.push({ turn, steps });
    const pace = residents.pace(name);
    const panel = await this.panel(name);
    this.json(req, res, 200, {
      reply: said,
      turn,
      steps,
      open: true,
      ...(reply.toldOverCap ? { overCap: true } : {}),
      ...(reply.ended === "ceiling" ? { ceiling: true } : {}),
      spend: this.spend(name, pace),
      memories: panel["memories"],
    });
  }

  /** "End conversation": the page's lines go first, then the close (its write-up) runs, however long it takes. */
  private async close(req: IncomingMessage, res: ServerResponse, name: string): Promise<void> {
    const o = this.openOf(name);
    if (o === null) return this.json(req, res, 200, { closed: false, open: false });
    this.open.delete(name);
    let wroteUp = false;
    try {
      const done = await this.deps.residents.close(o.conversation);
      wroteUp = !done.kept && done.ended !== "empty";
    } catch (err) {
      // Busy (a message mid-answer) leaves it open, with its lines. Any other failure keeps
      // the conversation for its write-up, which the sweep tries again (`Residents#close`).
      if (err instanceof ResidentRefused && err.reason === "busy") {
        if (this.deps.residents.isOpen(o.conversation)) this.open.set(name, o);
        return this.refusal(req, res, name, err);
      }
      if (!(err instanceof ResidentRefused)) {
        try {
          this.deps.onError?.(err);
        } catch {
          /* a log */
        }
      }
    }
    this.json(req, res, 200, { closed: true, open: false, wroteUp });
  }
}
