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
 * WHERE THE LINES LIVE (Mike 12-17 16:54: resident transcripts ARE backed up, an exception to "backups never hold
 * conversation text", for residents only): a table in the resident's own store database (`DIARY_TABLE` in
 * `counterparts.sqlite`), which Litestream already streams to R2 under that store's own key. Not the store's span
 * buffer: nothing goes to `spans/` (never backed up, and its readers, the wake, coverage, write-up debts and the
 * worker's 3-day retention, would act on it). Kept until deleted. Each kept text goes through the store's secrets gate.
 * A store moved in again (`import resident:<name>`) replaces the database, and the diary with it.
 *
 * READERS: the resident (recall's `transcripts` mode, in a private chat only), through core's index and search
 * (`mcp/transcripts.ts#transcriptsRecall`, the diary handed in as a host's own source, `TranscriptWiring.extra`),
 * offered with this file's wording: a diary to look things up in, never its memory. The two link holders read it on
 * the page (`resident-chat.ts`'s `past` door). Nobody else: the admin page never reads it.
 *
 * FORGET (Reel's third condition): the steward's `main.ts resident <name> forget-conversation <id>`, or the resident's
 * own `forget_conversation` when someone asks it, marks it in the ledger (no words): hidden at once from its search (the
 * fence refuses that conversation's folder) and from the page; undone with `unforget-conversation` inside a day; then
 * its rows are DELETED on the app's timer (`Residents#eraseForgotten`, with `secure_delete`), and the search index is
 * dropped and rebuilt. The deleted rows leave the R2 replica as any deleted row does: Litestream keeps snapshots 12 h,
 * taken every 12 h (`backup.ts#SNAPSHOT_HOURS`, the config at `backup.ts` ~L1257), the same bound behind the account
 * page's "purged from backups within 24 hours" (`pages.ts` AFTER_ERASE_WORDS). So: gone from the diary at once, erased a
 * day later, gone from the backups within a day after that (`RESIDENT_BACKUP_PURGE_WORDS`). No faster purge exists for
 * part of a store (an account delete removes its whole replica prefix). The host's own disk snapshots rotate on its
 * own schedule, as the account page says.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import type Anthropic from "@anthropic-ai/sdk";

import { toolDefinitions } from "../../src/adapters/mcp/index.js";
import type { McpServer } from "../../src/adapters/mcp/server.js";
import type { Privilege, ToolSpec } from "../../src/adapters/mcp/tools.js";
import { TRANSCRIPTS_HANDLE, TRANSCRIPTS_MODE, transcriptsAsk, transcriptsRecall } from "../../src/adapters/mcp/transcripts.js";
import { refreshTranscripts } from "../../src/adapters/transcripts.js";
import { scanSecrets } from "../../src/core/encode/index.js";
import { SpanBuffer } from "../../src/core/remember/index.js";
import { foldWal, openDb } from "../../src/core/store/db.js";
import type { Db } from "../../src/core/store/db.js";
import { DATABASE_FILE } from "../../src/core/store/paths.js";
import { TRANSCRIPT_WINDOW_TURNS } from "../../src/core/transcripts/search.js";
import { transcriptIndexPath } from "../../src/core/transcripts/index.js";
import type { TranscriptSession, TranscriptSource, TranscriptTurn } from "../../src/core/transcripts/index.js";
import { tenantDir } from "./tenants.js";
import { CHAT_HOST } from "./turn.js";
import { STREAMED_WAL_PAGES } from "./wal.js";

/** How long a forgotten conversation is held (hidden, undoable) before its words are erased: a day, as a chat's delete. */
export const RESIDENT_FORGET_HOLD_MS = 24 * 60 * 60 * 1000;

/** How long an erase may spend building the diary's search index again (on the app's timer, not a search's 150 ms). */
export const RESIDENT_INDEX_BUILD_MS = 5_000;

/** How long a forgotten conversation takes to leave the backups after it is erased (`backup.ts#SNAPSHOT_HOURS` 12 h + 12 h: the account page's bound). */
export const RESIDENT_BACKUP_PURGE_WORDS = "gone from the backups within a day after that";

/** The resident's own forget tool's name. */
export const RESIDENT_FORGET_TOOL = "forget_conversation";

// ── the words (Reel's pronouns: "Reel", then "it" or "they") ─────────────────────────────────────

/**
 * The frame's sentence about what is kept, when the switch is on (`residents.ts#residentFrame` says "Nobody keeps a
 * transcript" when it is off). Reel's fourth condition: its memory stays the main record; the diary is looked things
 * up in, never taken for memory.
 */
export const RESIDENT_KEPT_FRAME = `Your private chats here are kept as a transcript: a diary of what was said, word for word, that you agreed to keep. It is not your memory. What lasts as memory is still what you choose to keep with remember, and what you write when a conversation closes; in a private chat you can search the diary with recall's "transcripts" mode when it would help, and when someone asks you to forget a conversation, forget_conversation does it.`;

/**
 * The frame's sentence when the switch is OFF but conversations it kept earlier are still in its diary (the
 * coordinator's H3, 12-17): nothing new is kept; the earlier ones stay searchable and forgettable.
 */
export const RESIDENT_EARLIER_FRAME = `No transcript is kept of what is said here now. Private chats you agreed to keep earlier are still in your diary, word for word: it is not your memory, which is what you keep with remember and what you write when a conversation closes. In a private chat you can search the diary with recall's "transcripts" mode when it would help, and when someone asks you to forget one of those conversations, forget_conversation does it.`;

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
  return `${who} now keeps a transcript of its private chats: what you write here from now on is saved, word for word, and backed up, for ${who} to search later. Its memory is still what it chooses to keep. You can ask ${who} to forget any conversation: it's hidden at once, erased a day later, and ${RESIDENT_BACKUP_PURGE_WORDS}.`;
}

// ── the diary ────────────────────────────────────────────────────────────────────────────────────

/** The table the lines live in, inside the resident's own `counterparts.sqlite` (replicated by Litestream with it). */
export const DIARY_TABLE = "resident_transcript_lines";

const DIARY_SCHEMA = `
CREATE TABLE IF NOT EXISTS ${DIARY_TABLE} (
  conversation TEXT NOT NULL,
  pos INTEGER NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  who TEXT NOT NULL,
  text TEXT NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (conversation, pos)
);
`;

/** This source's id, on every turn and in the search index. */
export const DIARY_SOURCE = "resident";

/** The diary's cache folder: its search index and the fence's file, beside the store (rebuildable; never backed up). */
export function diaryDir(tenantsRoot: string, storeId: string): string {
  return join(tenantDir(tenantsRoot, storeId), "diary");
}

/** The resident's store database (the diary's home). */
export function diaryDatabase(tenantsRoot: string, storeId: string): string {
  return join(tenantDir(tenantsRoot, storeId), "store", DATABASE_FILE);
}

/** One conversation's folder as the transcript fence sees it: a name shaped like a path, never a real folder. */
export function conversationScope(name: string, conversation: string): string {
  return `/resident/${name}/conversations/${conversation}`;
}

/** The fence's file: a scopes registry where a forgotten conversation's folder is off. */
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
  /** Its place in the conversation's kept lines (from 0). */
  readonly pos: number;
}

interface Row {
  conversation: string;
  pos: number;
  role: string;
  who: string;
  text: string;
  at: number;
}

const lineOf = (r: Row): DiaryLine => ({ role: r.role === "assistant" ? "assistant" : "user", who: r.who, text: r.text, at: r.at, pos: r.pos });

/**
 * A resident's diary: a table in its own store database (so the store's Litestream replica, under its own key, holds
 * it: Mike's 12-17 exception, residents only), and a cache folder for the search index. Each kept text crosses the
 * store's secrets gate before it is written. Opened per use, in the store's queue (`Residents#inStore`).
 */
export class ResidentDiary {
  readonly dir: string;
  private readonly dbPath: string;
  private readonly now: () => number;

  constructor(dbPath: string, dir: string, now: () => number = (): number => Date.now()) {
    this.dbPath = dbPath;
    this.dir = dir;
    this.now = now;
  }

  private with<T>(fn: (db: Db) => T): T {
    // Never the one to make a store's database (a store that was never opened starts as a new store does).
    if (!existsSync(this.dbPath)) throw new Error("residents: no store database to keep a diary in");
    const db = openDb(this.dbPath, { busyTimeoutMs: 5_000, walPages: STREAMED_WAL_PAGES });
    try {
      // An erased line's bytes are zeroed in the file, not left in a free page for the next snapshot to copy.
      db.exec("PRAGMA secure_delete = ON");
      db.exec(DIARY_SCHEMA);
      return fn(db);
    } finally {
      db.close();
    }
  }

  /** One exchange kept: the message (with who wrote it) and the reply, after the conversation's last kept line. Returns the lines written. */
  keep(conversation: string, line: { from: string; text: string; resident: string; reply: string; sentAt?: number }): number {
    const at = this.now();
    const sentAt = line.sentAt ?? at;
    const clean = (t: string): string => scanSecrets(t, "raw").redacted;
    return this.with((db) =>
      db.transaction(() => {
        const next = (db.get<{ n: number | null }>(`SELECT max(pos) AS n FROM ${DIARY_TABLE} WHERE conversation = ?`, conversation)?.n ?? -1) + 1;
        db.run(`INSERT INTO ${DIARY_TABLE} (conversation, pos, role, who, text, at) VALUES (?, ?, 'user', ?, ?, ?)`, conversation, next, line.from, clean(line.text), sentAt);
        db.run(`INSERT INTO ${DIARY_TABLE} (conversation, pos, role, who, text, at) VALUES (?, ?, 'assistant', ?, ?, ?)`, conversation, next + 1, line.resident, clean(line.reply), at);
        return 2;
      }),
    );
  }

  /** The conversations with rows in the diary now (an erase re-checks these: a restore can bring rows back). */
  conversations(): string[] {
    return this.with((db) => db.all<{ conversation: string }>(`SELECT DISTINCT conversation FROM ${DIARY_TABLE}`).map((r) => r.conversation));
  }

  /** The lines a conversation kept, in order. Empty when it kept none or was erased. */
  lines(conversation: string): DiaryLine[] {
    return this.with((db) => db.all<Row>(`SELECT * FROM ${DIARY_TABLE} WHERE conversation = ? ORDER BY pos`, conversation).map(lineOf));
  }

  /**
   * The diary as a transcript source (core's interface, `core/transcripts/index.ts`), read whole when asked: a
   * resident's conversations are few. A message's text starts with who wrote it, as the resident read it.
   */
  source(name: string): TranscriptSource {
    const rows = this.with((db) => db.all<Row>(`SELECT * FROM ${DIARY_TABLE} ORDER BY conversation, pos`));
    const by = new Map<string, Row[]>();
    for (const r of rows) by.set(r.conversation, [...(by.get(r.conversation) ?? []), r]);
    const info = (id: string, rs: Row[]): TranscriptSession => {
      const ats = rs.map((r) => r.at);
      return { session: id, src: DIARY_SOURCE, folder: conversationScope(name, id), firstAt: Math.min(...ats), lastAt: Math.max(...ats), turns: rs.length, mark: `${String(rs.length)}:${String(rs.at(-1)?.pos ?? 0)}:${String(Math.max(...ats))}` };
    };
    const turn = (r: Row): TranscriptTurn => ({
      session: r.conversation,
      seq: r.pos,
      at: r.at,
      who: r.role === "assistant" ? "me" : "owner",
      ...(r.role === "assistant" ? {} : { said: "typed" as const }),
      text: r.role === "assistant" ? r.text : `[From ${r.who}]\n${r.text}`,
      src: DIARY_SOURCE,
    });
    return {
      id: DIARY_SOURCE,
      sessions(window) {
        return [...by.entries()]
          .filter(([, rs]) => rs.some((r) => (window?.since === undefined || r.at >= window.since) && (window?.until === undefined || r.at < window.until)))
          .map(([id, rs]) => info(id, rs))
          .sort((a, b) => a.firstAt - b.firstAt || (a.session < b.session ? -1 : 1));
      },
      session(id) {
        const rs = by.get(id);
        return rs === undefined ? undefined : info(id, rs);
      },
      turns(session, read) {
        const picked = (by.get(session) ?? [])
          .filter(
            (r) =>
              (read?.fromSeq === undefined || r.pos >= read.fromSeq) &&
              (read?.toSeq === undefined || r.pos <= read.toSeq) &&
              (read?.since === undefined || r.at >= read.since) &&
              (read?.until === undefined || r.at < read.until),
          )
          .map(turn);
        return read?.limit === undefined ? picked : picked.slice(0, Math.max(0, read.limit));
      },
    };
  }

  /**
   * Recall's `transcripts` mode over the diary, core's answer (`transcriptsRecall`, the diary as a host's own source,
   * no span buffer of its own): every kept conversation, the asking one left out (it is in front of the resident
   * already), the forgotten ones fenced off. The result in the engine's tool shape. The index is a cache beside it.
   */
  recall(server: McpServer, args: Record<string, unknown>, o: { name: string; asker: string; hidden: readonly string[]; now: number }): { content: { type: "text"; text: string }[]; structuredContent: Record<string, unknown>; isError?: boolean } {
    this.writeHidden(o.name, o.hidden, o.now);
    const out = transcriptsRecall(
      {
        option: { everywhere: true, extra: () => [this.source(o.name)] },
        dataDir: this.dir,
        // No spans: an observer buffer over the cache folder, which holds none (it writes nothing, not even a folder).
        buffer: new SpanBuffer({ dir: this.dir, observer: true }),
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

  /** The fence's registry: each forgotten (not yet erased) conversation's folder off. Rewritten whole, atomically. */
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
   * A forgotten conversation's lines erased: deleted from the store database (secure_delete: their bytes zeroed in
   * the file), so they leave the Litestream replica as any deleted row does (`RESIDENT_BACKUP_PURGE_WORDS`); and the
   * search index dropped whole (a deleted FTS row's words can linger in free pages) and built again from what is left.
   * True when nothing of it is left.
   */
  erase(name: string, conversation: string, o: { hidden: readonly string[]; now: number }): boolean {
    this.with((db) => {
      db.run(`DELETE FROM ${DIARY_TABLE} WHERE conversation = ?`, conversation);
      // The zeroed pages folded into the file now, the log emptied, never waiting (a reader, Litestream's, may hold it:
      // then SQLite's own checkpoint folds it later), as a writer's close does (`db.ts#foldWal`).
      foldWal(db);
    });
    const index = transcriptIndexPath(this.dir);
    for (const p of [index, `${index}-wal`, `${index}-shm`, `${index}-journal`]) rmSync(p, { force: true });
    this.writeHidden(name, o.hidden, o.now);
    try {
      const built = refreshTranscripts({ dataDir: this.dir, wiring: { buffer: new SpanBuffer({ dir: this.dir, observer: true }), scopesFile: hiddenPath(this.dir), extra: [this.source(name)] }, budgetMs: RESIDENT_INDEX_BUILD_MS, now: o.now });
      if (built.index !== null) built.index.close();
    } catch {
      /* the next search builds it */
    }
    return this.lines(conversation).length === 0;
  }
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
    'Forget one of your kept conversations, when someone in it asks you to (or you choose to). Its words leave your diary\'s search and the page at once, are erased a day later and leave the backups within a day after that; your memories stay as they are (delete_memory is for those). Name it by its id from recall\'s "transcripts" listing (the <id> in log:<id>), or "this" for the conversation you are in.',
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
