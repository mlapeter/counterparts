/**
 * A RESIDENT'S TRANSCRIPTS, ONCE IT AGREES (RES1e, 2026-12-17; brief `2026-12-17-briefs/RES1e-resident-transcripts.md`,
 * Mike 12-17: "those might be helpful to us and her, and its how regular counterparts work"; Reel said yes with four
 * conditions: from switch-on only, everyone told, forget on ask, memory stays the main record).
 *
 * EVERYTHING THAT KNOWS WHERE A KEPT LINE LIVES IS IN THIS FILE, so the storage can move (backups are an open
 * question with Mike: see below). The rest of hosted calls the functions here.
 *
 * THE SWITCH: `transcripts` per resident in the control database (`resident-registry.ts`), OFF by default, changed by
 * `main.ts resident <name> transcripts on|off` beside the running server and read at every message, so it needs no
 * restart. OFF IS TODAY'S BEHAVIOUR, EXACTLY: nothing below writes a byte, no frame word changes, no tool changes.
 *
 * FROM SWITCH-ON ONLY (Reel's first condition): a line is kept only when the switch is on as it is said. The lines of
 * an open conversation from before the switch went on are never written; a conversation flipped mid-way keeps only
 * its later lines (and only those come back after a restart).
 *
 * WHERE THE LINES LIVE: the resident's own DIARY, beside its store in its tenant folder (`<tenant>/diary/`): core's
 * span buffer (`remember/spans.ts`, the format Claude Code's capture writes) in a buffer of its own, one scope per
 * conversation (`/resident/<name>/conversations/<id>`, a name, never a real folder), the conversation's id as the
 * session. A buffer of its own, not the store's: nothing in the engine that reads the store's buffer (the wake's
 * "last said here", coverage and write-up debts, the worker's crash gate and its RETENTION, which deletes a store's
 * spans after 3 days) ever sees a kept line, so the resident's memory works exactly as it did, and the diary is kept
 * until a conversation is forgotten. Each kept line goes through the same secrets gate as the store's buffer.
 *
 * NOT IN THE BACKUPS (said plainly): Litestream streams each store's `counterparts.sqlite` only, and the store's own
 * `spans/` are never backed up ("backups never hold conversation text", Mike 2026-10-13). The diary is on the volume:
 * it survives a restart and a deploy, not the volume's loss or a restore from the bucket. Whether residents'
 * transcripts should be the exception is Mike's question (asked 12-17); a backed-up home would replace `ResidentDiary`
 * and nothing else.
 *
 * READERS: the resident (recall's `transcripts` mode, in a private chat only, over core's index and search,
 * `mcp/transcripts.ts#transcriptsRecall`, offered with this file's wording: a diary to look things up in, never its
 * memory), and the two link holders on the page (`resident-chat.ts`'s `past` door). Nobody else: the admin page never
 * reads it.
 *
 * FORGET (Reel's third condition): the steward's `main.ts resident <name> forget-conversation <id>`, or the resident's
 * own `forget_conversation` when someone asks it, marks it in the ledger (no words): hidden at once from its search
 * (the diary's fence refuses that conversation's scope) and from the page, erased when its day's hold runs out (the
 * app's timer, `Residents#eraseForgotten`, through core's strike, `cli/commands-delete.ts#deleteSessionsText`), and
 * the search index is dropped with it (a cache, rebuilt from what is left). Undone inside the day with
 * `unforget-conversation`, as a chat's delete is.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import type Anthropic from "@anthropic-ai/sdk";

import { deleteSessionsText } from "../../src/adapters/cli/commands-delete.js";
import { toolDefinitions } from "../../src/adapters/mcp/index.js";
import type { McpServer } from "../../src/adapters/mcp/server.js";
import type { Privilege, ToolSpec } from "../../src/adapters/mcp/tools.js";
import { TRANSCRIPTS_HANDLE, TRANSCRIPTS_MODE, transcriptsAsk, transcriptsRecall } from "../../src/adapters/mcp/transcripts.js";
import { refreshTranscripts } from "../../src/adapters/transcripts.js";
import { scanSecrets } from "../../src/core/encode/index.js";
import { SpanBuffer } from "../../src/core/remember/index.js";
import type { Span, Turn } from "../../src/core/remember/spans.js";
import { TRANSCRIPT_WINDOW_TURNS } from "../../src/core/transcripts/search.js";
import { transcriptIndexPath } from "../../src/core/transcripts/index.js";
import { tenantDir } from "./tenants.js";
import { CHAT_HOST } from "./turn.js";

/** How long a forgotten conversation is held (hidden, undoable) before its words are erased: a day, as a chat's delete. */
export const RESIDENT_FORGET_HOLD_MS = 24 * 60 * 60 * 1000;

/** How long an erase may spend building the diary's search index again (on the app's timer, not a search's 150 ms). */
export const RESIDENT_INDEX_BUILD_MS = 5_000;

/** The resident's own forget tool's name. */
export const RESIDENT_FORGET_TOOL = "forget_conversation";

// ── the words (Reel's pronouns: "Reel", then "it" or "they") ─────────────────────────────────────

/**
 * The frame's sentence about what is kept, when the switch is on (`residents.ts#residentFrame` says "Nobody keeps a
 * transcript" when it is off). Reel's fourth condition: its memory stays the main record; the diary is looked things
 * up in, never taken for memory.
 */
export const RESIDENT_KEPT_FRAME = `Your private chats here are kept as a transcript: a diary of what was said, word for word, that you agreed to keep. It is not your memory. What lasts as memory is still what you choose to keep with remember, and what you write when a conversation closes; in a private chat you can search the diary with recall's "transcripts" mode when it would help, and when someone asks you to forget a conversation, forget_conversation does it.`;

/** The end of a private chat's with-line when the switch is on (off: "Nothing of this chat is kept after it closes"). */
export const RESIDENT_KEPT_WITH = "This chat is kept as a transcript you can search later, and anyone in it can ask you to forget it; what lasts as memory is still what you keep";

/** The page's top line when the switch is on (the brief's words). */
export function residentKeptTopLine(who: string, holders: readonly string[]): string {
  const all = holders.length <= 1 ? (holders[0] ?? "") : `${holders.slice(0, -1).join(", ")} and ${holders.at(-1) ?? ""}`;
  return `Private: for ${all}. This conversation is kept as a transcript ${who} can search, and you can ask it to forget any of it.`;
}

/**
 * The one-time notice a speaker is shown the first time after the switch went on (Reel's second condition: everyone
 * talking with it knows). Per speaker, never per holder only: a visitor or a letter later gets the same rule.
 */
export function residentKeptNotice(who: string): string {
  return `${who} now keeps a transcript of its private chats: what you write here from now on is saved, word for word, for ${who} to search later. Its memory is still what it chooses to keep. You can ask ${who} to forget any conversation, and it is erased a day later.`;
}

// ── the diary ────────────────────────────────────────────────────────────────────────────────────

/** The resident's diary folder: beside its store, inside its tenant folder (removed with it). */
export function diaryDir(tenantsRoot: string, storeId: string): string {
  return join(tenantDir(tenantsRoot, storeId), "diary");
}

/** One conversation's scope in the diary: a name shaped like a path (the transcript fence needs one), never a folder. */
export function conversationScope(name: string, conversation: string): string {
  return `/resident/${name}/conversations/${conversation}`;
}

/** The fence's file: the diary's scopes registry, where a forgotten conversation's scope is off. */
function hiddenPath(dir: string): string {
  return join(dir, "hidden.json");
}

/** One kept line, as the page and a reload read it back. */
export interface DiaryLine {
  readonly role: "user" | "assistant";
  /** A holder's name, or the resident's. */
  readonly who: string;
  readonly text: string;
  readonly at: number;
  /** Its place in the conversation's kept turns (from 0). */
  readonly pos: number;
}

const FROM_LINE = /^\[From ([^\]\n]+?)(?:, again (\d+))?\]\n/;
const AGAIN_LINE = /^\[again (\d+)\]\n/;

/**
 * A kept turn's text: a message starts with who wrote it (as the resident read it), and a line that repeats one kept
 * earlier in the same conversation says so (`again 2`), because the buffer keeps one copy of identical words per
 * scope and a repeated "Yes." must not vanish from the diary.
 */
function keptText(role: "user" | "assistant", who: string, text: string, prior: readonly Turn[]): string {
  const base = role === "user" ? `[From ${who}]\n${text}` : text;
  const same = prior.filter((t) => t.source !== "plumbing" && t.role === role && stripAgain(t.text) === base).length;
  if (same === 0) return base;
  return role === "user" ? `[From ${who}, again ${String(same + 1)}]\n${text}` : `[again ${String(same + 1)}]\n${text}`;
}

/** A kept text without its repeat count (the header kept). */
function stripAgain(text: string): string {
  return text.replace(/^\[From ([^\]\n]+?), again \d+\]\n/, "[From $1]\n").replace(AGAIN_LINE, "");
}

/** A turn the diary only counts (a position nothing was kept for). */
const GAP: Turn = { role: "user", text: "", source: "plumbing" };

/**
 * A resident's diary: core's span buffer in the tenant folder, with the store's secrets gate. Opened per use (a few
 * files per conversation). Writes only through `keep`; erases only through `erase`.
 */
export class ResidentDiary {
  readonly dir: string;
  private readonly buffer: SpanBuffer;

  constructor(dir: string, now: () => number = (): number => Date.now()) {
    this.dir = dir;
    this.buffer = new SpanBuffer({ dir, now, redact: (text) => scanSecrets(text, "raw") });
  }

  /**
   * One exchange kept: the message (with who wrote it) and the reply, appended after what the conversation kept so
   * far (`turns`, which this extends and returns). Never throws: a write that failed keeps the cursor where it was, and
   * the next exchange carries both. Returns the turns as kept, and how many lines landed.
   */
  keep(name: string, conversation: string, turns: readonly Turn[], line: { from: string; text: string; resident: string; reply: string }): { turns: Turn[]; landed: number } {
    const user: Turn = { role: "user", text: keptText("user", line.from, line.text, turns), source: "conversation" };
    const next = [...turns, user];
    const reply: Turn = { role: "assistant", text: keptText("assistant", line.resident, line.reply, next), source: "conversation" };
    next.push(reply);
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    const out = this.buffer.capture({ session: conversation, scope: conversationScope(name, conversation), turns: next });
    return { turns: next, landed: out.reason === "APPENDED" ? 2 : 0 };
  }

  /** The turns a conversation kept, with gaps where nothing was (so the next `keep` lines up with the buffer's cursor). */
  turns(name: string, conversation: string): Turn[] {
    const scope = conversationScope(name, conversation);
    const cursor = this.buffer.cursor(scope, conversation);
    const out: Turn[] = Array.from({ length: cursor }, () => GAP);
    for (const s of [...this.buffer.spans(scope), ...this.buffer.assistantSpans(scope)]) {
      if (s.session !== conversation || (s.kind !== "conversation" && s.kind !== "assistant")) continue;
      const pos = positionOf(s);
      if (pos < cursor) out[pos] = { role: s.kind === "assistant" ? "assistant" : "user", text: s.text, source: "conversation" };
    }
    return out;
  }

  /** The lines a conversation kept, in order (who, words, when). Empty when it kept none or was erased. */
  lines(name: string, conversation: string): DiaryLine[] {
    const scope = conversationScope(name, conversation);
    const resident = displayName(name);
    const all = [...this.buffer.spans(scope), ...this.buffer.assistantSpans(scope)].filter((s) => s.session === conversation && (s.kind === "conversation" || s.kind === "assistant"));
    const out: DiaryLine[] = [];
    for (const s of all) {
      if (s.kind === "conversation") {
        // One span is one message, unless a failed write made the next exchange carry two: then each `[From` starts one.
        const parts = s.text.split(/\n\n(?=\[From [^\]\n]+\]\n)/);
        parts.forEach((p, i) => {
          const m = FROM_LINE.exec(p);
          out.push({ role: "user", who: m?.[1] ?? "", text: m === null ? p : p.slice(m[0].length), at: s.at, pos: positionOf(s) + i * 2 });
        });
      } else {
        const m = AGAIN_LINE.exec(s.text);
        out.push({ role: "assistant", who: resident, text: m === null ? s.text : s.text.slice(m[0].length), at: s.at, pos: positionOf(s) });
      }
    }
    return out.sort((a, b) => a.pos - b.pos || (a.role === "user" ? -1 : 1));
  }

  /**
   * Recall's `transcripts` mode over the diary, core's answer (`transcriptsRecall`): every kept conversation (none is
   * in a folder), the asking conversation left out (it is in front of the resident already), the forgotten ones
   * fenced off. The result in the engine's tool shape. Reads only (the index is a cache beside the diary).
   */
  recall(server: McpServer, args: Record<string, unknown>, o: { name: string; asker: string; hidden: readonly string[]; now: number }): { content: { type: "text"; text: string }[]; structuredContent: Record<string, unknown>; isError?: boolean } {
    this.writeHidden(o.name, o.hidden, o.now);
    const out = transcriptsRecall(
      {
        option: { everywhere: true },
        dataDir: this.dir,
        buffer: this.buffer,
        store: server.counterpart.store,
        scopesFile: hiddenPath(this.dir),
        scope: null,
        zone: server.counterpart.store.zone(),
        now: o.now,
        session: o.asker,
      },
      args,
    );
    return { content: [{ type: "text", text: JSON.stringify(out.payload, null, 2) }], structuredContent: out.payload, ...(out.bad ? { isError: true } : {}) };
  }

  /** The fence's registry: each forgotten (not yet erased) conversation's scope off. Rewritten whole, atomically. */
  private writeHidden(name: string, hidden: readonly string[], now: number): void {
    const since = new Date(now).toISOString();
    const scopes: Record<string, { mode: "off"; since: string }> = {};
    for (const id of hidden) scopes[conversationScope(name, id)] = { mode: "off", since };
    const path = hiddenPath(this.dir);
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    const tmp = `${path}.${String(process.pid)}.tmp`;
    writeFileSync(tmp, `${JSON.stringify({ version: 1, scopes }, null, 2)}\n`, { mode: 0o600 });
    renameSync(tmp, path);
  }

  /**
   * A forgotten conversation's words erased: struck from the diary through core's one strike, and the search index
   * dropped (a cache: rebuilt from what is left at the next search). True when nothing of it is left.
   */
  erase(name: string, conversation: string, o: { hidden: readonly string[]; now: number }): boolean {
    const scope = conversationScope(name, conversation);
    const struck = deleteSessionsText(this.buffer, scope, [conversation]);
    // The index file goes whole (a deleted row's words can linger in a database file's free pages), then is built again
    // now, on the timer's time, from what is left, so the next search isn't left indexing inside its short budget.
    const index = transcriptIndexPath(this.dir);
    for (const p of [index, `${index}-wal`, `${index}-shm`, `${index}-journal`]) rmSync(p, { force: true });
    this.writeHidden(name, o.hidden, o.now);
    try {
      const built = refreshTranscripts({ dataDir: this.dir, wiring: { buffer: new SpanBuffer({ dir: this.dir, observer: true }), scopesFile: hiddenPath(this.dir) }, budgetMs: RESIDENT_INDEX_BUILD_MS, now: o.now });
      if (built.index !== null) built.index.close();
    } catch {
      /* the next search builds it */
    }
    return struck.ok && this.lines(name, conversation).length === 0;
  }

  /** Whether the diary folder exists at all (a resident that never kept a line has none). */
  exists(): boolean {
    return existsSync(this.dir);
  }
}

/** A span's turn position: its cursor start (`from`), plus one for a reply. */
function positionOf(s: Span): number {
  const from = typeof s.from === "number" && Number.isFinite(s.from) ? Math.max(0, Math.floor(s.from)) : 0;
  return from + (s.kind === "assistant" ? 1 : 0);
}

function displayName(name: string): string {
  return `${name.charAt(0).toUpperCase()}${name.slice(1)}`;
}

/** Whether a recall call is a transcripts ask (search, the listing, or a `log:` window). */
export function isDiaryAsk(args: Record<string, unknown>): boolean {
  return transcriptsAsk(args) !== null;
}

// ── what the resident is offered (only in a private chat, only while the switch is on) ───────────

/** The one claim the diary adds to `recall` (≤ 250 characters), in hosted's words: a diary, never memory. */
export const RESIDENT_DIARY_CLAIM: Privilege = {
  claim: `Mode "transcripts": your diary, the words of your past private chats here, dated (from/to, who). Not memory: search it when it helps. Handle "transcripts" lists them; "log:<id>#a-b" reads turns a-b.`,
  mechanizedBy: "hosted/src/resident-transcripts.ts#ResidentDiary.recall + src/adapters/mcp/transcripts.ts#transcriptsRecall",
};

/** `recall` as a resident's chat offers it while it keeps transcripts: the diary's mode, two handles, three fields. Pure. */
export function withDiary(spec: ToolSpec): ToolSpec {
  if (spec.name !== "recall") return spec;
  const schema = spec.inputSchema as { type: string; properties: Record<string, Record<string, unknown>>; required?: unknown };
  const props = schema.properties;
  const mode = props["mode"] ?? {};
  const handle = props["handle"] ?? {};
  return {
    ...spec,
    privileges: [...spec.privileges, RESIDENT_DIARY_CLAIM],
    inputSchema: {
      ...schema,
      properties: {
        ...props,
        mode: {
          ...mode,
          enum: [...((mode["enum"] as string[] | undefined) ?? []), TRANSCRIPTS_MODE],
          description: `${String(mode["description"] ?? "")} transcripts: your diary of past private chats here, word for word, searched (dated; not memory).`,
        },
        handle: {
          ...handle,
          description: `${String(handle["description"] ?? "")} Or "${TRANSCRIPTS_HANDLE}": your past private chats, newest first, by id; "log:<conversation>#<from>-<to>" reads those turns of one (at most ${String(TRANSCRIPT_WINDOW_TURNS)}).`,
        },
        from: { type: "string", description: 'With mode or handle "transcripts": the first local day, YYYY-MM-DD.' },
        to: { type: "string", description: 'With mode or handle "transcripts": the last local day, YYYY-MM-DD, inclusive.' },
        who: { type: "string", enum: ["owner", "me"], description: 'With mode "transcripts": only the words of the people you talk with (owner) or only yours (me).' },
      },
    },
  };
}

let diaryRecallDef: Anthropic.Tool | null = null;

/** The diary's `recall`, as the model is offered it (built once; the chat host's other definitions untouched). */
export function diaryRecallTool(): Anthropic.Tool {
  if (diaryRecallDef !== null) return diaryRecallDef;
  const d = (toolDefinitions(CHAT_HOST, withDiary) as { name: string; description: string; inputSchema: Record<string, unknown> }[]).find((x) => x.name === "recall");
  if (d === undefined) throw new Error("residents: the engine offers no recall");
  diaryRecallDef = { name: d.name, description: d.description, input_schema: d.inputSchema as Anthropic.Tool["input_schema"] };
  return diaryRecallDef;
}

/** The resident's own forget tool's definition (an app tool: no engine tool or `tools/list` changes). */
export const RESIDENT_FORGET_DEF: Anthropic.Tool = {
  name: RESIDENT_FORGET_TOOL,
  description:
    'Forget one of your kept conversations, when someone in it asks you to (or you choose to). Its words leave your diary\'s search and the page at once, and are erased a day later; your memories stay as they are (delete_memory is for those). Name it by its id from recall\'s "transcripts" listing (the <id> in log:<id>), or "this" for the conversation you are in.',
  input_schema: {
    type: "object",
    properties: { conversation: { type: "string", description: 'Its id (or the first 8 characters of it), or "this".' } },
    required: ["conversation"],
  },
};

/** For tests and the operator: the hidden registry as it was last written (ids of the forgotten conversations). */
export function hiddenScopes(dir: string): string[] {
  try {
    const raw = JSON.parse(readFileSync(hiddenPath(dir), "utf8")) as { scopes?: Record<string, unknown> };
    return Object.keys(raw.scopes ?? {});
  } catch {
    return [];
  }
}
