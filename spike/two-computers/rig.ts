/** SPIKE: the trial's parts. A proxy that records, delays and misbehaves; two pretend computers; the server; local. */
import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { connect, createServer } from "node:net";
import type { AddressInfo, Server, Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = fileURLToPath(new URL(".", import.meta.url));
export const REPO = fileURLToPath(new URL("../../", import.meta.url));
const BUN = process.execPath;
export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export type Mode = "ok" | "black-hole" | "drip" | "html" | "swallow" | "cut";

/** Everything the computers send goes through here, and is kept. */
export class Proxy {
  mode: Mode = "ok";
  rttMs = 0;
  readonly sent: Buffer[] = [];
  private server!: Server;
  port = 0;
  private readonly upstream: number;
  constructor(upstream: number) {
    this.upstream = upstream;
  }
  async start(): Promise<void> {
    this.server = createServer((down) => this.serve(down));
    await new Promise<void>((r) => this.server.listen(0, "127.0.0.1", () => r()));
    this.port = (this.server.address() as AddressInfo).port;
  }
  stop(): void {
    this.server.close();
  }
  private serve(down: Socket): void {
    const { mode, rttMs } = this;
    down.on("error", () => undefined);
    down.on("data", (d: Buffer) => this.sent.push(d));
    if (mode === "black-hole") return;
    if (mode === "html") return void down.once("data", () => down.end("HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: 31\r\n\r\n<html>Sign in to wifi</html>\r\n\r\n"));
    if (mode === "drip" || mode === "cut") {
      return void down.once("data", () => {
        down.write(`HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 5000\r\n\r\n{"v":1,"stdout":"half a mem`);
        if (mode === "cut") return void setTimeout(() => down.destroy(), 50);
        const t = setInterval(() => down.write("o"), 100);
        down.once("close", () => clearInterval(t));
      });
    }
    const up = connect(this.upstream, "127.0.0.1");
    up.on("error", () => down.destroy());
    // A fresh https connection: two round trips (TCP, TLS) before the first byte, then half a trip each way.
    const openAt = performance.now() + 2 * rttMs;
    down.on("data", (d: Buffer) => void setTimeout(() => up.write(d), Math.max(0, openAt - performance.now()) + rttMs / 2));
    up.on("data", (d: Buffer) => void (mode === "swallow" ? undefined : setTimeout(() => !down.destroyed && down.write(d), rttMs / 2)));
    down.on("close", () => setTimeout(() => up.end(), rttMs));
    up.on("close", () => setTimeout(() => down.end(), rttMs));
  }
}

export interface Ran {
  readonly out: string;
  readonly err: string;
  readonly code: number | null;
  readonly ms: number;
}

export function run(args: string[], env: Record<string, string>, input: string): Promise<Ran> {
  return new Promise((done) => {
    const t0 = performance.now();
    const child = spawn(BUN, args, { env, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    child.stdout.on("data", (d: Buffer) => (out += d.toString()));
    child.stderr.on("data", (d: Buffer) => (err += d.toString()));
    let ms = 0;
    child.once("exit", () => (ms = performance.now() - t0));
    child.once("close", (code) => done({ out, err, code, ms }));
    child.stdin.on("error", () => undefined);
    child.stdin.end(input);
  });
}

/** A tool server over stdio, kept open for a session as Claude Code keeps it. */
export class Tools {
  private readonly child: ChildProcess;
  private readonly waiting = new Map<number, (v: Record<string, unknown>) => void>();
  private n = 0;
  constructor(args: string[], env: Record<string, string>) {
    this.child = spawn(BUN, args, { env, stdio: ["pipe", "pipe", "ignore"] });
    this.child.once("exit", () => {
      for (const [id, tell] of this.waiting) tell({ id, error: { message: "the tool server exited" } });
    });
    let buf = "";
    this.child.stdout!.on("data", (d: Buffer) => {
      buf += d.toString();
      for (let i = buf.indexOf("\n"); i >= 0; i = buf.indexOf("\n")) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        const o = JSON.parse(line) as Record<string, unknown>;
        this.waiting.get(o["id"] as number)?.(o);
      }
    });
  }
  request(method: string, params?: unknown): Promise<Record<string, unknown>> {
    const id = ++this.n;
    return new Promise((r) => {
      this.waiting.set(id, r);
      this.child.stdin!.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, ...(params === undefined ? {} : { params }) })}\n`);
    });
  }
  /** The whole answer as text (what the model reads), and whether it was an error. */
  async call(name: string, args: Record<string, unknown>): Promise<{ text: string; error: boolean; data: Record<string, unknown> }> {
    const o = await this.request("tools/call", { name, arguments: args });
    const r = (o["result"] ?? {}) as { content?: { text?: string }[]; isError?: boolean; structuredContent?: Record<string, unknown> };
    const text = (r.content ?? []).map((c) => c.text ?? "").join("\n") || JSON.stringify(o["error"] ?? {});
    return { text, error: r.isError === true || o["error"] !== undefined, data: r.structuredContent ?? {} };
  }
  close(): void {
    this.child.stdin!.end();
    this.child.kill();
  }
}

/** One computer, whatever keeps its memory: hooks are spawned, tools are a stdio server. */
export interface Computer {
  readonly home: string;
  readonly hookArgs: string[];
  readonly toolArgs: string[];
  readonly env: Record<string, string>;
}

let clock = 0;
export class Session {
  readonly id: string;
  readonly tools: Tools;
  readonly folder: string;
  private readonly pc: Computer;
  private readonly transcript: string;
  constructor(pc: Computer, folder: string, label: string) {
    this.pc = pc;
    this.folder = folder;
    this.id = `trial-${label}-${String(++clock)}-${String(process.pid)}`;
    this.transcript = join(pc.home, `${this.id}.jsonl`);
    writeFileSync(this.transcript, "");
    this.tools = new Tools(pc.toolArgs, this.env());
  }
  private env(): Record<string, string> {
    return { ...this.pc.env, CLAUDE_PROJECT_DIR: this.folder, CLAUDE_CODE_ENTRYPOINT: "cli", CLAUDE_CODE_SESSION_ATTENDED: "1" };
  }
  hook(event: string, extra: Record<string, unknown> = {}): Promise<Ran> {
    return run(this.pc.hookArgs, this.env(), JSON.stringify({ hook_event_name: event, session_id: this.id, cwd: this.folder, transcript_path: this.transcript, ...extra }));
  }
  start(): Promise<Ran> {
    return this.hook("SessionStart", { source: "startup" });
  }
  prompt(prompt: string): Promise<Ran> {
    return this.hook("UserPromptSubmit", { prompt });
  }
  /** Talk that the Stop hook will count, in Claude Code's transcript shape. */
  say(user: string, assistant: string): void {
    const at = new Date().toISOString();
    const line = (type: string, content: unknown): string => JSON.stringify({ type, uuid: crypto.randomUUID(), sessionId: this.id, timestamp: at, message: { role: type, content } });
    writeFileSync(this.transcript, `${line("user", user)}\n${line("assistant", [{ type: "text", text: assistant }])}\n`, { flag: "a" });
  }
  async end(): Promise<Ran> {
    this.tools.close();
    return this.hook("SessionEnd", { reason: "exit" });
  }
}

export class Rig {
  readonly root = realpathSync(mkdtempSync(join(tmpdir(), "two-computers-")));
  readonly dataRoot = join(this.root, "data");
  readonly logFile = join(this.root, "server.log");
  readonly setupFile = join(this.root, "setup.json");
  proxy!: Proxy;
  private child: ChildProcess | null = null;
  private port = 0;

  dir(...parts: string[]): string {
    const d = join(this.root, ...parts);
    mkdirSync(d, { recursive: true, mode: 0o700 });
    return d;
  }
  private base(home: string): Record<string, string> {
    return { PATH: "/usr/bin:/bin", HOME: home, TMPDIR: this.dir("tmp"), COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1" };
  }
  async up(): Promise<void> {
    if (this.port === 0) {
      const s = createServer();
      await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
      this.port = (s.address() as AddressInfo).port;
      await new Promise<void>((r) => s.close(() => r()));
      this.proxy = new Proxy(this.port);
      await this.proxy.start();
    }
    const from = existsSync(this.logFile) ? readFileSync(this.logFile, "utf8").length : 0;
    const log = openSync(this.logFile, "a", 0o600);
    this.child = spawn(BUN, [join(HERE, "server.ts"), this.dataRoot, String(this.port), this.setupFile], { env: this.base(this.dir("server-home")), stdio: ["ignore", log, log] });
    closeSync(log);
    for (let i = 0; i < 200; i++) {
      if (readFileSync(this.logFile, "utf8").slice(from).includes("] ready")) return;
      if (this.child.exitCode !== null) break;
      await sleep(100);
    }
    throw new Error(`the server didn't start: ${readFileSync(this.logFile, "utf8").slice(from, from + 2000)}`);
  }
  async down(signal: NodeJS.Signals = "SIGTERM"): Promise<void> {
    const c = this.child;
    if (c === null || c.exitCode !== null) return;
    const gone = new Promise<void>((r) => c.once("exit", () => r()));
    c.kill(signal);
    await gone;
    this.child = null;
  }
  computer(which: "a" | "b", extra: Record<string, unknown> = {}): Computer {
    const home = this.dir(`computer-${which}`);
    const setup = JSON.parse(readFileSync(this.setupFile, "utf8")) as Record<string, { key: string }>;
    const conf = join(this.dir(`computer-${which}`, ".counterparts-thin"), "config.json");
    writeFileSync(conf, JSON.stringify({ url: `http://127.0.0.1:${String(this.proxy.port)}`, key: setup[which]!.key, ...extra }), { mode: 0o600 });
    const client = join(HERE, "client.ts");
    return { home, hookArgs: [client, "hook"], toolArgs: [client, "mcp"], env: this.base(home) };
  }
  /** Today's local install, on its own store: the real hook and the real tool server. */
  local(name: string): Computer & { readonly store: string } {
    const home = this.dir(`local-${name}`);
    const store = join(this.dir(`local-${name}`, "memory"), "store");
    mkdirSync(store, { recursive: true, mode: 0o700 });
    const conf = join(home, "memory", "config.json");
    writeFileSync(conf, JSON.stringify({ dataDir: store, updateCheck: false, snapshots: { daily: false } }), { mode: 0o600 });
    return {
      home,
      store,
      hookArgs: [join(REPO, "src/adapters/claude-code/bin/hook.ts"), "--config", conf],
      toolArgs: [join(REPO, "src/adapters/mcp/bin/serve.ts"), "--config", conf, "--dir", store],
      env: { ...this.base(home), COUNTERPARTS_CONFIG: conf },
    };
  }
  /** A folder that is a git repo with this remote (only the files the client reads). */
  repo(pc: Computer, path: string, remote: string | null): string {
    const d = join(pc.home, path);
    mkdirSync(join(d, ".git"), { recursive: true });
    writeFileSync(join(d, ".git", "config"), remote === null ? "[core]\n\tbare = false\n" : `[core]\n\tbare = false\n[remote "origin"]\n\turl = ${remote}\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n`);
    return realpathSync(d);
  }
}
