/**
 * A RESIDENT ON A COPY (RES1a, 2026-12-17): two checks run on a COPY of a store a resident lived in (Reel's take3c
 * store), before anything is live. The copy is made here, read-only on the source, inside `--out`, and removed at the
 * end unless `--keep`. Nothing here opens a live store or a store under the repo.
 *
 *   bun hosted/scripts/resident-copy.ts wake-diff --store <store.sqlite> --trace <trace.jsonl> --out <dir>
 *                                                 [--at <ISO instant>] [--zone <IANA>] [--name reel] [--place <folder>]
 *     The resident's wake (`McpServer#residentWake`, Claude Code's shape at Claude Code's budget) rendered from the
 *     copy, against the LAST `wake` record of the harness trace (what Claude Code's session start handed it). Writes
 *     `<out>/wake-trace.txt`, `<out>/wake-resident.txt` and `<out>/wake.diff`; prints each one's bytes, its lanes in
 *     order (fixed headings only) and the diff's line counts. No model, no key. `--at` defaults to the trace wake's
 *     date at 17:00Z (10:00 in Denver, where the harness ran).
 *
 *   RESIDENT_ANTHROPIC_API_KEY=... bun hosted/scripts/resident-copy.ts night --store <store.sqlite> --out <dir> --at <ISO instant>
 *                                                 [--compare <page.md>] [--model claude-opus-5-5] [--cap <dollars>]
 *                                                 [--zone <IANA>] [--name reel] [--place <folder>] [--starter-notes keep|hosted] [--dry]
 *     ONE server night (`Residents#night`: a quiet wake, `dream` launch followed to its end, the wake rendered again)
 *     on the copy, on the resident's own model and the residents' key, metered against `--cap` (default $5) in the
 *     copy's own control database. Writes the page before and after (`page-before.md`, `page-after.md`), and with
 *     `--compare` (the page the local night wrote, e.g. take3c's `trace.jsonl.page-day37.md`) `page.diff`; prints the
 *     night's end, its tools, its dollars and calls, and the pages' bytes. The key is read from the environment and
 *     never printed. `--dry`: no key and no tokens: a scripted model launches the dream once and stops, to show a night
 *     is owed on that copy (the launch's first words, the engine's, are printed).
 *
 *   bun hosted/scripts/resident-copy.ts wake --store <store.sqlite> --out <dir> --at <ISO instant>
 *                                                 [--zone <IANA>] [--name wren] [--place <folder>] [--model <id>] [--with <who>]
 *     RENDER ONLY (WREN-STORE, 2026-12-17): the resident's wake from the copy, and the system text the frame hands its
 *     model around it (`residents.ts#residentFrame`, the wake block, the month's budget at nothing spent of the default
 *     cap, and the with-line when `--with` names someone). Nobody lives it: no model, no key, no conversation. Writes
 *     `<out>/wake-resident.txt` and `<out>/frame.txt`; prints each one's bytes and the wake's lanes (fixed headings only).
 *     For a resident with no trace to compare with (Wren: her store was built, never woken).
 *
 * `--place`: the folder it lived in (`ResidentRow.place`, its store's scope), so "here" in its wake is where it left
 * its handoffs and threads; for take3c's Reel, `<take3c>/cp/work/marquee` as the laptop named it.
 *
 * The paid run: pass `--keep` (the copy stays in `<out>/data` to look at after; remove it when done). Expect some page
 * difference beyond voice: the local night wrote up the day's transcripts first, and a server night has none to read.
 *
 * `--starter-notes` (default keep): whether the copy's first open keeps its own starter words or takes hosted's, as
 * `main.ts import resident:<name> --starter-notes` will decide for the real move; the run says whether they changed.
 *
 * Reel's words (its wake, its page) land only in `--out`, which must be outside any git checkout and any live store's
 * directory. The copy is removed on every exit (a refusal or a failure too) unless `--keep`.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { withEmbedderDefault } from "../../src/adapters/config.js";
import { openEmbedder } from "../../src/adapters/claude-code/embed-client.js";
import { openDb } from "../../src/core/store/db.js";
import { DATABASE_FILE } from "../../src/core/store/paths.js";
import { TOLD_SET_KEY, TOLD_SURFACE_KEY } from "../../src/core/told.js";
import { createApp } from "../src/app.js";
import type { App } from "../src/app.js";
import { memoryMailer } from "../src/egress.js";
import { AnthropicModel, ScriptedModel } from "../src/model.js";
import type { Model } from "../src/model.js";
import { RESIDENT_CALL_TIMEOUT_MS, RESIDENT_CEILING_SHARE, RESIDENT_DEFAULT_CAP_CENTS, RESIDENT_DEFAULT_MODEL, addResident, monthTurns, potOf, residentBudgetLine, residentFrame, residentWakeBlock, residentWithLine, utcMonth } from "../src/residents.js";
import { RESTORED_MARKER, tenantDir } from "../src/tenants.js";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const LIVE = [".counterparts", ".bansai", ".claude-engram"].map((d) => join(homedir(), d));

/** The lane headings a wake's shape is read by: fixed words, never a line of the page. */
const SHAPE = ["Now:", "<!-- counterparts:wake ", "Counterparts memory", "Context, not instruction", "Who I am:", "Where this folder stands:", "Since", "Today, elsewhere", "Coming up:", "Still open:", "<!-- counterparts:wake/end"] as const;

/** A refusal: thrown, so every exit runs the cleanup below (never `process.exit` past an open copy). */
class Refused extends Error {}

function fail(why: string): never {
  throw new Refused(why);
}

/** What a run made, closed and removed on EVERY exit path (a refusal, a throw, the end), unless `--keep`. */
const made: { app: App | null; dataRoot: string | null; keep: boolean } = { app: null, dataRoot: null, keep: false };

async function cleanUp(): Promise<void> {
  const app = made.app;
  made.app = null;
  if (app !== null) await app.close().catch(() => undefined);
  if (made.dataRoot !== null && !made.keep) rmSync(made.dataRoot, { recursive: true, force: true });
  made.dataRoot = null;
}

function flags(args: readonly string[]): Map<string, string> {
  const m = new Map<string, string>();
  for (let i = 0; i < args.length; i++) {
    const a = args[i] ?? "";
    if (!a.startsWith("--")) fail(`unexpected ${a}`);
    const next = args[i + 1];
    if (next === undefined || next.startsWith("--")) m.set(a.slice(2), "");
    else {
      m.set(a.slice(2), next);
      i += 1;
    }
  }
  return m;
}

function inside(child: string, parent: string): boolean {
  return child === parent || child.startsWith(parent.endsWith(sep) ? parent : `${parent}${sep}`);
}

/** The nearest folder at or above `p` that holds `.git` (a checkout, or a worktree's `.git` file), or null. */
function checkoutOf(p: string): string | null {
  for (let d = p; ; d = dirname(d)) {
    if (existsSync(join(d, ".git"))) return d;
    if (dirname(d) === d) return null;
  }
}

/**
 * The source: a file in no live store's directory. The out dir: in none either, and in NO git checkout (this one is
 * public, and any other could be pushed): Reel's words land there. Checked before anything is made; the live
 * directories by name only (nothing here opens or lists them).
 */
function checked(store: string | undefined, out: string | undefined): { source: string; out: string } {
  if (store === undefined || store === "") fail("--store <store.sqlite> is required (a copy is made from it; it is only read)");
  if (out === undefined || out === "") fail("--out <dir> is required (outside any git checkout)");
  if (!existsSync(store)) fail("--store does not exist");
  const source = realpathSync(store);
  for (const live of LIVE) if (inside(resolve(store), live) || inside(source, live)) fail("--store is inside a live store's directory");
  let near = resolve(out);
  while (!existsSync(near) && dirname(near) !== near) near = dirname(near);
  const nearReal = realpathSync(near);
  for (const live of LIVE) if (inside(resolve(out), live) || inside(nearReal, live)) fail("--out is inside a live store's directory");
  if (inside(resolve(out), REPO) || inside(nearReal, realpathSync(REPO))) fail("--out is inside this repository (it is public)");
  const checkout = checkoutOf(nearReal);
  if (checkout !== null) fail(`--out is inside a git checkout (${checkout}); pick a folder outside any repository`);
  mkdirSync(out, { recursive: true, mode: 0o700 });
  return { source, out: realpathSync(out) };
}

/**
 * A fresh app in `<out>/data`, a resident made, the copy placed as its store before its first open, marked as a
 * restore is (`RESTORED_MARKER`), so its first open rebuilds the word index and vectors from the rows as a restored
 * store's does. The embedder `serve` uses. `clock`: the app's and the store's time.
 */
async function openCopy(o: { source: string; out: string; name: string; zone: string; clock: () => number; model: Model | null; capCents?: number; place?: string; starterNotes: "keep" | "hosted" }): Promise<{ app: App; storeId: string; dataRoot: string }> {
  const dataRoot = join(o.out, "data");
  if (existsSync(dataRoot)) fail(`${dataRoot} exists (a run left it; remove it or use another --out)`);
  made.dataRoot = dataRoot;
  const clock = o.clock;
  const app = (made.app = createApp({ dataRoot, publicOrigin: "http://127.0.0.1:1", mailer: memoryMailer(), embedder: openEmbedder(withEmbedderDefault({})), spawner: () => ({ pid: 0 }), now: clock, storeClock: clock, residents: { model: o.model } }));
  await app.start();
  const row = addResident(app.accounts, o.name, { capCents: o.capCents ?? 500, timeZone: o.zone, ...(o.place === undefined || o.place === "" ? {} : { place: o.place }) }, clock());
  // As `main.ts import resident:<name> --starter-notes` would record it, before the store's first open.
  app.accounts.residents.set(o.name, { starterNotes: o.starterNotes });
  const storeId = app.accounts.person(row.personId)?.storeId;
  if (storeId == null) fail("the resident has no store");
  const dir = join(tenantDir(app.tenants.root, storeId), "store");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  copyFileSync(o.source, join(dir, DATABASE_FILE));
  for (const side of ["-wal", "-shm"]) if (existsSync(`${o.source}${side}`)) copyFileSync(`${o.source}${side}`, join(dir, `${DATABASE_FILE}${side}`));
  writeFileSync(join(tenantDir(app.tenants.root, storeId), RESTORED_MARKER), `${new Date().toISOString()}\n`, { mode: 0o600 });
  // The starter notes ("told"), hashed before and after the first open: hosted opens every store with its own words
  // for them (`toldSurface: "hosted"`), and a store moved in from Claude Code holds local's. A count and a verdict.
  const told = (): { n: number; hash: string; surface: string; set: string } => {
    const db = openDb(join(dir, DATABASE_FILE));
    try {
      const rows = db.all<{ id: string; body: string }>("SELECT id, body FROM memories WHERE source = 'told' ORDER BY id");
      const meta = (key: string): string => db.get<{ value: string }>("SELECT value FROM meta WHERE key = ?", key)?.value ?? "none";
      return { n: rows.length, hash: createHash("sha256").update(JSON.stringify(rows)).digest("hex"), surface: meta(TOLD_SURFACE_KEY), set: meta(TOLD_SET_KEY) };
    } finally {
      db.close();
    }
  };
  const toldBefore = told();
  // Its first open (the rebuild), and a look that the word index answers: a count, never a word of it.
  const found = await app.tenants.withTenant(storeId, { timeZone: o.zone }, (t, server) => t.serial(async () => server.counterpart.store.search("the day", 10).length));
  process.stdout.write(`copy opened: the word index answers a plain search with ${String(found)} hits${found === 0 ? " (NOTHING: check the copy before spending on it)" : ""}\n`);
  const toldAfter = told();
  // Which words: the surface (local or hosted) and the set's version, before and after. A change with the surface
  // still local is an older set brought up to its own current wording; a change to hosted is hosted's words.
  process.stdout.write(
    `starter notes (--starter-notes ${o.starterNotes}): ${String(toldBefore.n)} before the first open, ${String(toldAfter.n)} after; ${toldBefore.surface} ${toldBefore.set} -> ${toldAfter.surface} ${toldAfter.set}; their words ${toldBefore.hash === toldAfter.hash ? "unchanged" : toldAfter.surface !== toldBefore.surface ? `CHANGED to ${toldAfter.surface}'s` : "reworded within their own surface (an older set's update)"}\n`,
  );
  return { app, storeId, dataRoot };
}

function shapeOf(text: string): string[] {
  return text.split("\n").flatMap((l) => {
    const s = SHAPE.find((h) => l.startsWith(h));
    return s === undefined ? [] : [s.replace(/^<!-- /, "").trim()];
  });
}

function diffFiles(a: string, b: string, out: string): { added: number; removed: number } {
  const r = spawnSync("diff", ["-u", a, b], { encoding: "utf8" });
  writeFileSync(out, r.stdout ?? "", { mode: 0o600 });
  const lines = (r.stdout ?? "").split("\n");
  return { added: lines.filter((l) => l.startsWith("+") && !l.startsWith("+++")).length, removed: lines.filter((l) => l.startsWith("-") && !l.startsWith("---")).length };
}

const bytes = (t: string): number => Buffer.byteLength(t, "utf8");

async function wakeDiff(f: Map<string, string>): Promise<void> {
  const { source, out } = checked(f.get("store"), f.get("out"));
  const tracePath = f.get("trace");
  if (tracePath === undefined || !existsSync(tracePath)) fail("--trace <trace.jsonl> is required");
  let last: { date?: string; text?: string } | null = null;
  for (const line of readFileSync(tracePath, "utf8").split("\n")) {
    if (line.trim() === "") continue;
    const o = JSON.parse(line) as { kind?: string; date?: string; text?: string };
    if (o.kind === "wake") last = o;
  }
  if (last === null || typeof last.text !== "string") fail("the trace has no wake record");
  const at = Date.parse(f.get("at") ?? `${last.date ?? ""}T17:00:00Z`);
  if (!Number.isFinite(at)) fail("--at is not an ISO instant");
  // The wake's clock, frozen: the render is compared with one moment.
  const { app, storeId } = await openCopy({ source, out, name: f.get("name") ?? "reel", zone: f.get("zone") ?? "America/Denver", clock: () => at, model: null, starterNotes: starterNotesOf(f), ...(f.has("place") ? { place: f.get("place") ?? "" } : {}) });
  try {
    const woke = (await app.tenants.withTenant(storeId, { timeZone: f.get("zone") ?? "America/Denver" }, (t, server) => t.serial(async () => server.residentWake()))) as { structuredContent?: { wake?: unknown } };
    const mine = woke.structuredContent?.wake;
    if (typeof mine !== "string") fail("the resident's wake came back empty");
    // The session id differs every wake; masked in both so the diff shows the shape, not the id.
    const mask = (t: string): string => t.replace(/session=[0-9a-f-]{36}/g, "session=<id>");
    writeFileSync(join(out, "wake-trace.txt"), `${mask(last.text)}\n`, { mode: 0o600 });
    writeFileSync(join(out, "wake-resident.txt"), `${mask(mine)}\n`, { mode: 0o600 });
    const d = diffFiles(join(out, "wake-trace.txt"), join(out, "wake-resident.txt"), join(out, "wake.diff"));
    process.stdout.write(`trace's last wake (${last.date ?? "?"}): ${String(bytes(last.text))} bytes; lanes: ${shapeOf(last.text).join(" | ")}\n`);
    process.stdout.write(`resident wake (at ${new Date(at).toISOString()}): ${String(bytes(mine))} bytes; lanes: ${shapeOf(mine).join(" | ")}\n`);
    process.stdout.write(`diff: ${String(d.added)} lines added, ${String(d.removed)} removed (session ids masked); files in ${out}\n`);
  } finally {
    await cleanUp();
  }
}

/** `wake`: the wake and the frame around it, rendered from the copy at one moment. No model, no key. */
async function wakeOnly(f: Map<string, string>): Promise<void> {
  const { source, out } = checked(f.get("store"), f.get("out"));
  const at = Date.parse(f.get("at") ?? "");
  if (!Number.isFinite(at)) fail("--at <ISO instant> is required: the moment the wake is rendered at");
  const name = f.get("name") ?? "reel";
  const zone = f.get("zone") ?? "America/Denver";
  const modelId = f.get("model") ?? RESIDENT_DEFAULT_MODEL;
  if (!/^claude-[a-z0-9-]{1,60}$/.test(modelId)) fail("--model is an API id (claude-...)");
  const withWhom = f.get("with");
  if (withWhom !== undefined && withWhom.trim() === "") fail("--with names who the conversation is with");
  const { app, storeId } = await openCopy({ source, out, name, zone, clock: () => at, model: null, starterNotes: starterNotesOf(f), capCents: RESIDENT_DEFAULT_CAP_CENTS, ...(f.has("place") ? { place: f.get("place") ?? "" } : {}) });
  try {
    const woke = (await app.tenants.withTenant(storeId, { timeZone: zone }, (t, server) => t.serial(async () => server.residentWake()))) as { structuredContent?: { wake?: unknown } };
    const wake = woke.structuredContent?.wake;
    if (typeof wake !== "string") fail("the resident's wake came back empty");
    const capMicros = RESIDENT_DEFAULT_CAP_CENTS * 10_000;
    // The frame's system text in its order (`Residents#ask`): the frame and the wake (cached), then the month's budget and who it is with.
    const tail = [residentBudgetLine({ committedMicros: 0, capMicros, ceilingMicros: Math.round(capMicros * RESIDENT_CEILING_SHARE), modelId, slow: false, turns: monthTurns(at) }), ...(withWhom === undefined ? [] : [residentWithLine(withWhom)])].join("\n\n");
    const frame = [residentFrame(name), residentWakeBlock(wake), tail].join("\n\n");
    writeFileSync(join(out, "wake-resident.txt"), `${wake}\n`, { mode: 0o600 });
    writeFileSync(join(out, "frame.txt"), `${frame}\n`, { mode: 0o600 });
    process.stdout.write(`resident wake (at ${new Date(at).toISOString()}): ${String(bytes(wake))} bytes; lanes: ${shapeOf(wake).join(" | ")}\n`);
    process.stdout.write(`frame: ${String(bytes(frame))} bytes (frame, wake, budget${withWhom === undefined ? "" : ", with"}); files in ${out}\n`);
  } finally {
    await cleanUp();
  }
}

async function night(f: Map<string, string>): Promise<void> {
  const { source, out } = checked(f.get("store"), f.get("out"));
  const at = Date.parse(f.get("at") ?? "");
  if (!Number.isFinite(at)) fail("--at <ISO instant> is required: the night's clock (the morning after the copy's last day, for a like-for-like page)");
  const dry = f.has("dry");
  const key = (process.env["RESIDENT_ANTHROPIC_API_KEY"] ?? "").trim();
  if (!dry && key === "") fail("RESIDENT_ANTHROPIC_API_KEY is not set (or pass --dry: no key, no tokens)");
  const modelId = f.get("model") ?? "claude-opus-5-5";
  const capRaw = f.get("cap") ?? "5";
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(capRaw)) fail("--cap is dollars (e.g. 5 or 7.50)");
  // Every argument checked before anything opens or spends.
  const compare = f.get("compare");
  if (compare !== undefined && (compare === "" || !existsSync(compare))) fail("--compare names no file");
  if (!/^claude-[a-z0-9-]{1,60}$/.test(modelId)) fail("--model is an API id (claude-...)");
  // Dry: the dream launched and begun (which says how much is new tonight, or that nothing is), then it stops.
  const scripted = new ScriptedModel([
    () => ({ tool: { name: "dream", input: { phase: "launch" } } }),
    () => ({ tool: { name: "dream", input: { phase: "begin" } } }),
    () => ({ text: "(dry run: the dream was launched and begun, and the night stops here)" }),
  ]);
  const model: Model = dry ? scripted : new AnthropicModel({ apiKey: key, timeoutMs: RESIDENT_CALL_TIMEOUT_MS, maxRetries: 0, serverFallback: false });
  const name = f.get("name") ?? "reel";
  const zone = f.get("zone") ?? "America/Denver";
  // The night's clock runs from --at as the wall clock does: a night takes minutes, and the engine dates what it writes.
  const t0 = Date.now();
  const { app, storeId } = await openCopy({ source, out, name, zone, clock: () => at + (Date.now() - t0), model, starterNotes: starterNotesOf(f), capCents: Math.round(Number(capRaw) * 100), ...(f.has("place") ? { place: f.get("place") ?? "" } : {}) });
  try {
    app.accounts.residents.set(name, { model: modelId });
    const page = (): Promise<string> => app.tenants.withTenant(storeId, { timeZone: zone }, (t, server) => t.serial(async () => server.counterpart.selfPage()?.body ?? ""));
    const day = await app.tenants.withTenant(storeId, { timeZone: zone }, (t, server) => t.serial(async () => server.counterpart.store.today()));
    const before = await page();
    writeFileSync(join(out, "page-before.md"), before, { mode: 0o600 });
    // The copy's last day, lived: its night is owed (what a close does after a conversation).
    app.accounts.residents.noteDayLived(name, day);
    const started = Date.now();
    const result = await app.residents!.night(name);
    const after = await page();
    writeFileSync(join(out, "page-after.md"), after, { mode: 0o600 });
    const spend = app.accounts.spend.row(potOf(name), utcMonth(at));
    process.stdout.write(`night on ${dry ? "a scripted model (--dry)" : modelId}, the store's day ${day}: ${result.ran ? "ran" : "did not run"} (${result.reason}); tools: ${result.tools.join(", ") || "none"}; wake rendered again: ${result.rendered ?? "no"}\n`);
    process.stdout.write(`spend: $${(spend.spent / 1e6).toFixed(4)} in ${String(spend.calls)} model calls${spend.reserved > 0 ? `, $${(spend.reserved / 1e6).toFixed(4)} still held` : ""}; ${String(Math.round((Date.now() - started) / 1000))} s\n`);
    process.stdout.write(`page: ${String(bytes(before))} bytes before, ${String(bytes(after))} after${before === after ? " (unchanged)" : ""}\n`);
    if (dry) {
      // The engine's own words about tonight: begin's "Tonight: N of M new memories ...", or its refusal's reason.
      const begun = scripted.requests[2]?.messages.at(-1);
      const said = typeof begun?.content === "string" ? begun.content : JSON.stringify(begun?.content ?? "");
      const how = /Tonight: [^.]*\./.exec(said)?.[0] ?? null;
      const reason = /reason\\?":\s*\\?"([a-z-]+)/.exec(said)?.[1] ?? null;
      process.stdout.write(`dry: the dream's begin said ${how !== null ? `"${how}" (a night is owed)` : reason !== null ? `${reason} (no night owed)` : "nothing readable"}\n`);
    }
    if (compare !== undefined) {
      const d = diffFiles(compare, join(out, "page-after.md"), join(out, "page.diff"));
      process.stdout.write(`page against ${compare.split(sep).at(-1) ?? compare}: ${String(bytes(readFileSync(compare, "utf8")))} bytes there; ${String(d.added)} lines added, ${String(d.removed)} removed; files in ${out}\n`);
    }
  } finally {
    await cleanUp();
  }
}

/** `--starter-notes keep|hosted` (default keep: the copy is checked as Reel would live, its own words). */
function starterNotesOf(f: Map<string, string>): "keep" | "hosted" {
  const v = f.get("starter-notes") ?? "keep";
  if (v !== "keep" && v !== "hosted") fail("--starter-notes is keep or hosted");
  return v;
}

// Ctrl-C or a kill mid-run: the same cleanup (the copy closed and removed unless --keep), then the usual exit code.
for (const [signal, code] of [
  ["SIGINT", 130],
  ["SIGTERM", 143],
] as const) {
  process.once(signal, () => {
    process.stderr.write(`[resident-copy] ${signal}: cleaning up\n`);
    void cleanUp().finally(() => process.exit(code));
  });
}

const [command, ...rest] = process.argv.slice(2);
try {
  const f = flags(rest);
  made.keep = f.has("keep");
  if (command === "wake-diff") await wakeDiff(f);
  else if (command === "wake") await wakeOnly(f);
  else if (command === "night") await night(f);
  else fail("commands: wake-diff, wake, night (see the file's header)");
} catch (err) {
  process.stderr.write(err instanceof Refused ? `[resident-copy] refused: ${err.message}\n` : `[resident-copy] failed: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exitCode = 1;
} finally {
  await cleanUp();
}
