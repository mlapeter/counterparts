#!/usr/bin/env bun
/**
 * SPIKE: live an old ChatGPT export day by day through Counterparts' own doors.
 *
 *   bun tools/import-spike/import.ts <command> --dir <store> --export <file> --tz <Zone>
 *     init   --owner NAME --date D   a fresh store
 *     months                         the export's months, sittings and words
 *     month  --month 2025-03         that month's chats, each with what memory already holds near it
 *     write  --file 2025-03.json     a month's memories, day by day, one night (no model) after each
 *     dream-begin --date D           the month's dream: prints the bundle for whoever sits in the seat
 *     dream-do --date D --dream ID --file f.json      {changes:[...], title, text}
 *     reflect-begin --date D         the reflection after it: what the counterpart is handed to look back on
 *     reflect-do --date D --reflection ID --file f.json   {title, entry, cites, page:{text,cites,...}, ...}
 *     page --date D [--file f.json]  the self page as it stands, or {body, reason, ifVersion, cites} to rewrite it
 *     replay --files DIR --ticks chats|calendar       rebuild a store from saved months, without dreams
 *     ask    --date D --q "..."      what recall hands over for a question
 *     wake   --date D
 *     census                         counts, no text
 *
 * The store is always named; there is no default. Nothing here calls a model.
 * Memories are named by the writer's own keys ("$key"), so a saved month can be
 * replayed into a fresh store.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

import { openEmbedder } from "../../src/adapters/claude-code/index.js";
import { McpServer } from "../../src/adapters/mcp/index.js";
import { Counterpart } from "../../src/core/counterpart.js";
import { localDate, readExport } from "./reader.js";

const NAMES = ["dir", "export", "tz", "month", "file", "files", "date", "dream", "reflection", "q", "ticks", "owner"] as const;
const parsed = parseArgs({ allowPositionals: true, options: Object.fromEntries(NAMES.map((k) => [k, { type: "string" as const }])) });
const cmd = parsed.positionals[0] ?? "";
const arg = (k: (typeof NAMES)[number]): string => {
  const x = (parsed.values as Record<string, string | undefined>)[k];
  if (x === undefined) throw new Error(`${cmd} needs --${k}`);
  return x;
};

const dir = resolve(arg("dir"));
if ([".counterparts", ".bansai", ".claude-engram"].some((n) => dir.startsWith(join(homedir(), n)))) throw new Error("name a temp store with --dir");
const tz = arg("tz");
const SCOPE = "/imported/chatgpt";
const DAY = 86_400_000;

let clock = 0;
/** An hour of the person's own day, found by looking (the zone's offset is whichever fits). */
function setDay(date: string, hour = 20): void {
  const hourIn = (ms: number): number => Number(new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", hourCycle: "h23" }).format(new Date(ms)));
  for (let ms = Date.parse(`${date}T00:00:00Z`) - DAY / 2; ; ms += 3_600_000) {
    if (localDate(ms, tz) === date && hourIn(ms) === hour) { clock = ms; return; }
  }
}

const embedder = openEmbedder({ embedder: { enabled: true } });
mkdirSync(dir, { recursive: true });
const open = (identity?: string): Counterpart =>
  Counterpart.open({ dir, budgetBytes: 9000, now: () => clock, timeZone: tz, ...(identity ? { identity: { name: identity } } : {}), ...(embedder === null ? {} : { embed: embedder.embed }) });
const server = (c: Counterpart, session: string, env: Record<string, string> = {}): McpServer =>
  new McpServer({ counterpart: c, session, scope: SCOPE, now: () => clock, env, ...(embedder === null ? {} : { embedder }) });

type Out = Record<string, any>;
interface Entry { key?: string; updates?: string; content: string; [k: string]: unknown }
interface MonthFile { days: { date: string; session: string; memories: Entry[]; chapter?: { title: string; text: string; summary?: string }; drewOn?: string[] }[] }

const keysPath = `${dir}.keys.json`;
const keys: Record<string, string> = existsSync(keysPath) ? (JSON.parse(readFileSync(keysPath, "utf8")) as Record<string, string>) : {};
const real = (ref: string): string => (ref.startsWith("$") ? (keys[ref.slice(1)] ?? ref) : ref);
/** Ids as the writer's keys. */
function keyed(text: string): string {
  let out = text;
  for (const [k, id] of Object.entries(keys)) out = out.replaceAll(id, `$${k}`);
  return out;
}

async function night(c: Counterpart, date: string): Promise<void> {
  setDay(date, 23);
  await c.sessionEnd({ date, at: date, budgetBytes: 9000 });
}

async function write(file: MonthFile, calendar: boolean, from: string | null): Promise<string | null> {
  const c = open();
  const refused: string[] = [];
  let written = 0;
  let prev = from;
  try {
    for (const day of [...file.days].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))) {
      if (calendar && prev !== null) {
        for (let t = Date.parse(prev) + DAY; t < Date.parse(day.date); t += DAY) await night(c, new Date(t).toISOString().slice(0, 10));
      }
      setDay(day.date);
      c.store.advanceClock(day.date);
      const s = server(c, day.session);
      for (const { key, content, updates, ...m } of day.memories) {
        const r = await s.call("remember", { session: day.session, text: content, ...m, ...(updates === undefined ? {} : { updates: real(updates) }) });
        const out = r.structuredContent as Out;
        const id = /"(mem_[A-Za-z0-9_-]+)"/.exec(JSON.stringify(out["memoryId"] ?? out["id"] ?? out["memory"] ?? ""))?.[1];
        if (r.isError === true || id === undefined) refused.push(`${day.date} ${key ?? "?"}: ${JSON.stringify(out).slice(0, 400)}`);
        else {
          written++;
          if (key !== undefined) keys[key] = id;
        }
      }
      if (day.chapter !== undefined) {
        const r = await s.call("chapter", { session: day.session, about: "us", ...day.chapter });
        if (r.isError === true || (r.structuredContent as Out)["ok"] === false) refused.push(`${day.date} chapter: ${JSON.stringify(r.structuredContent).slice(0, 400)}`);
      }
      if (day.drewOn !== undefined && day.drewOn.length > 0) c.creditDrewOn(day.session, day.drewOn.map(real), { at: day.date });
      if (file.days.filter((d) => d.date === day.date).at(-1) === day) await night(c, day.date);
      prev = day.date;
    }
  } finally {
    writeFileSync(keysPath, JSON.stringify(keys, null, 1));
    c.close();
  }
  console.log(JSON.stringify({ written, refused }));
  return prev;
}

async function recall(c: Counterpart, q: string): Promise<string> {
  const r = (await server(c, "import-ask").call("recall", { question: q, mode: "facts" })).structuredContent as Out;
  return typeof r["answer"] === "string" ? r["answer"] : JSON.stringify(r);
}

/** What recall gives for a chat's messages, deduplicated by memory. */
async function near(c: Counterpart, texts: readonly string[]): Promise<string> {
  const seen = new Map<string, string>();
  for (const q of texts.filter((t) => t.length > 12).slice(0, 8)) {
    let n = 0;
    for (const line of (await recall(c, q.slice(0, 600))).split("\n")) {
      const id = /\b(mem_[A-Za-z0-9]+)/.exec(line)?.[1];
      if (id === undefined || n++ >= 5) continue;
      if (!seen.has(id)) seen.set(id, line.slice(0, 400));
    }
  }
  return [...seen.values()].slice(0, 14).join("\n");
}

const json = (path: string): any => JSON.parse(readFileSync(path, "utf8"));
/** A file whose "$key" strings are read as the ids they name. */
const unkeyed = (path: string): Out => JSON.parse(readFileSync(path, "utf8").replace(/"\$[A-Za-z0-9_-]+"/g, (k) => JSON.stringify(real(k.slice(1, -1))))) as Out;
const monthFile = (f: string): boolean => /^\d{4}-\d\d\.json$/.test(f);

async function main(): Promise<void> {
  switch (cmd) {
    case "init":
      setDay(arg("date"), 1);
      open(arg("owner")).close();
      return;
    case "months": {
      const by: Record<string, { sittings: number; words: number }> = {};
      for (const s of readExport(arg("export"), tz)) {
        const b = (by[s.date.slice(0, 7)] ??= { sittings: 0, words: 0 });
        b.sittings++;
        b.words += s.turns.reduce((a, t) => a + t.text.split(/\s+/).length, 0);
      }
      console.log(by);
      return;
    }
    case "month": {
      const mine = readExport(arg("export"), tz).filter((s) => s.date.startsWith(arg("month")));
      setDay(mine[0]?.date ?? `${arg("month")}-01`);
      const c = open();
      console.log(`# ${arg("month")}. What memory brings to mind as the month starts:\n${keyed(JSON.stringify(c.wake(9000).text ?? "").replaceAll("\\n", "\n"))}\n`);
      for (const s of mine) {
        setDay(s.date);
        console.log(`\n## ${s.date} · session ${s.id} · "${s.title}"${s.resumed ? " (resumed)" : ""}`);
        for (const t of s.turns) console.log(`${t.who === "person" ? "THEM" : "OLD AI"}: ${t.text}`);
        console.log(`--- already in memory near this chat:\n${keyed(await near(c, s.turns.filter((t) => t.who === "person").map((t) => t.text))) || "(nothing)"}`);
      }
      c.close();
      return;
    }
    case "write":
      await write(json(arg("file")) as MonthFile, false, null);
      return;
    case "replay": {
      let prev: string | null = null;
      for (const f of readdirSync(arg("files")).filter(monthFile).sort()) prev = await write(json(join(arg("files"), f)) as MonthFile, arg("ticks") === "calendar", prev);
      return;
    }
    case "dream-begin":
    case "dream-do": {
      const date = arg("date");
      setDay(date, 23);
      const c = open();
      const session = `import-dream-${date}`;
      const s = server(c, session, { COUNTERPARTS_NIGHT_CHILD: "dream" });
      const dream = async (a: Out): Promise<Out> => (await s.call("dream", { session, ...a })).structuredContent as Out;
      if (cmd === "dream-begin") {
        const r = await dream({ phase: "begin" });
        console.log(`${String(r["how"] ?? JSON.stringify(r))}\nDREAM ID: ${String(r["dream"])}\n${String(r["bundle"] ?? "")}`);
        for (let p = 2; p <= (r["parts"]?.of ?? 1); p++) console.log((await dream({ phase: "part", dream: r["dream"], part: p }))["bundle"]);
      } else {
        const f = json(arg("file")) as Out;
        const p = await dream({ phase: "propose", dream: arg("dream"), changes: f["changes"] });
        console.log(JSON.stringify(p).slice(0, 3000));
        console.log(JSON.stringify(await dream({ phase: "journal", dream: arg("dream"), title: f["title"], text: f["text"] })).slice(0, 600));
      }
      c.close();
      return;
    }
    case "reflect-begin":
    case "reflect-do": {
      const date = arg("date");
      setDay(date, 23);
      const c = open();
      const session = `import-dream-${date}`;
      const s = server(c, session, { COUNTERPARTS_NIGHT_CHILD: "reflection" });
      const reflect = async (a: Out): Promise<Out> => (await s.call("reflect", { session, ...a })).structuredContent as Out;
      if (cmd === "reflect-begin") {
        const r = await reflect({ phase: "begin", ...(parsed.values["dream"] === undefined ? {} : { dream: arg("dream") }) });
        console.log(`${String(r["how"] ?? JSON.stringify(r))}\nREFLECTION ID: ${String(r["reflection"])}\nQUESTIONS: ${JSON.stringify(r["questions"], null, 1)}\n${String(r["bundle"] ?? "")}`);
        for (let p = 2; p <= (r["parts"]?.of ?? 1); p++) console.log((await reflect({ phase: "part", reflection: r["reflection"], part: p }))["bundle"]);
      } else {
        console.log(JSON.stringify(await reflect({ phase: "finish", reflection: arg("reflection"), ...(json(arg("file")) as Out) })).slice(0, 3000));
        await c.sessionEnd({ date, at: date, budgetBytes: 9000 });
      }
      c.close();
      return;
    }
    case "page": {
      setDay(arg("date"), 22);
      const c = open();
      const session = `import-page-${arg("date")}`;
      const s = server(c, session);
      const r = await s.call("self_page", parsed.values["file"] === undefined ? {} : { session, ...unkeyed(arg("file")) });
      console.log(keyed(JSON.stringify(r.structuredContent, null, 1)).slice(0, 9000));
      // The wake re-rendered, as a night ends (`night-run.ts`, run-end).
      if (parsed.values["file"] !== undefined) c.refreshWake({ at: arg("date"), trigger: "run-end", budgetBytes: 9000 });
      c.close();
      return;
    }
    case "told": {
      // An imported night has no morning after it: every share but the last night's is marked told.
      setDay(arg("date"), 23);
      const c = open();
      const { Database } = await import("bun:sqlite");
      const db = new Database(join(dir, "counterparts.sqlite"), { readonly: true });
      const ids = (db.query("SELECT id FROM reflections ORDER BY rowid").all() as { id: string }[]).map((r) => r.id);
      db.close();
      const s = server(c, "import-told");
      for (const id of ids.slice(0, -1)) console.log(id, JSON.stringify((await s.call("reflect", { phase: "told", session: "import-told", reflection: id })).structuredContent).slice(0, 160));
      c.close();
      return;
    }
    case "refresh": {
      setDay(arg("date"), 23);
      const c = open();
      console.log(JSON.stringify(c.refreshWake({ at: arg("date"), trigger: "run-end", budgetBytes: 9000 })).slice(0, 300));
      c.close();
      return;
    }
    case "ask":
    case "wake": {
      setDay(arg("date"));
      const c = open();
      console.log(cmd === "wake" ? c.wake(9000).text : await recall(c, arg("q")));
      c.close();
      return;
    }
    case "census": {
      setDay("2026-01-01");
      const { Database } = await import("bun:sqlite");
      const db = new Database(join(dir, "counterparts.sqlite"), { readonly: true });
      console.log(db.query("SELECT type, archived_reason, count(*) n FROM memories GROUP BY 1,2").all(), db.query("SELECT key, value FROM meta WHERE key IN ('livedDay','lastActiveDate')").all());
      return;
    }
    default:
      throw new Error(`unknown command ${cmd}`);
  }
}

await main();
