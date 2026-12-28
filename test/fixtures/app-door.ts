/**
 * An app with our memory server running, over real stdio: the shipped
 * `serve.ts` in its own process, in the folder the app has open. Hermetic
 * (CLAUDE.md): a fake home, an explicit store, and none of the Claude Code
 * markers this suite may itself run under.
 */
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export type Said = Record<string, unknown>;
export interface Answer {
  result?: Said;
  error?: { code: number };
}

const SERVE = join(import.meta.dir, "..", "..", "src", "adapters", "mcp", "bin", "serve.ts");

/** One person's computer: a home, a store and a configuration, and the apps started on it. */
export class Machine {
  readonly root = realpathSync(mkdtempSync(join(tmpdir(), "counterparts-app-door-")));
  readonly home = this.folder("home");
  readonly store = join(this.root, "store");
  readonly scopes = join(this.root, "scopes.json");
  readonly env: Record<string, string>;
  private readonly apps: App[] = [];

  constructor() {
    const config = join(this.root, "claude-code.json");
    writeFileSync(config, JSON.stringify({ dataDir: this.store }));
    this.env = { PATH: process.env["PATH"] ?? "", HOME: this.home, COUNTERPARTS_CONFIG: config, COUNTERPARTS_UPDATE_CHECK: "off", COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1" };
  }

  folder(...name: string[]): string {
    const at = join(this.root, ...name);
    mkdirSync(at, { recursive: true });
    return at;
  }

  /** The server alone, before the app has said who it is. */
  spawn(o: { cwd?: string; env?: Record<string, string>; args?: string[] } = {}): App {
    const app = new App([process.execPath, SERVE, "--dir", this.store, ...(o.args ?? [])], o.cwd ?? this.folder("project"), { ...this.env, ...o.env });
    this.apps.push(app);
    return app;
  }

  /** An app that has said its name (or none). */
  async open(client: string | undefined, o: { cwd?: string; env?: Record<string, string>; args?: string[] } = {}): Promise<App> {
    return this.spawn(o).hello(client);
  }

  async away(): Promise<void> {
    for (const a of this.apps.splice(0)) await a.quit();
    rmSync(this.root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

export class App {
  init: Said = {};
  private n = 0;
  private buffer = "";
  private readonly p: Bun.Subprocess<"pipe", "pipe", "ignore">;
  private readonly reader: ReadableStreamDefaultReader<Uint8Array>;
  private readonly text = new TextDecoder();

  constructor(cmd: string[], cwd: string, env: Record<string, string>) {
    this.p = Bun.spawn(cmd, { cwd, env, stdin: "pipe", stdout: "pipe", stderr: "ignore" });
    this.reader = this.p.stdout.getReader();
  }

  async hello(client: string | undefined): Promise<App> {
    this.init = (await this.send("initialize", { protocolVersion: "2025-06-18", capabilities: {}, ...(client === undefined ? {} : { clientInfo: { name: client, version: "1" } }) })).result!;
    return this;
  }

  async send(method: string, params: Said = {}): Promise<Answer> {
    this.p.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: ++this.n, method, params })}\n`);
    this.p.stdin.flush();
    while (!this.buffer.includes("\n")) {
      const { value, done } = await this.reader.read();
      if (done) throw new Error("the server ended");
      this.buffer += this.text.decode(value, { stream: true });
    }
    const at = this.buffer.indexOf("\n");
    const line = this.buffer.slice(0, at);
    this.buffer = this.buffer.slice(at + 1);
    return JSON.parse(line) as Answer;
  }

  async tools(): Promise<string[]> {
    return ((await this.send("tools/list")).result!["tools"] as { name: string }[]).map((t) => t.name);
  }

  async call(name: string, args: Said = {}): Promise<Said> {
    return (await this.send("tools/call", { name, arguments: args })).result!["structuredContent"] as Said;
  }

  async wake(): Promise<{ session: string; text: string; scope: unknown }> {
    const w = await this.call("wake");
    return { session: String(w["session"]), text: String(w["wake"]), scope: w["scope"] };
  }

  async quit(): Promise<void> {
    await this.p.stdin.end();
    await this.p.exited;
  }
}
