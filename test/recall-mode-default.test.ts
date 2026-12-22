/**
 * A QUESTION WITHOUT A MODE (2026-12-22, #847), through the stdio server a
 * Claude Code install launches: a facts search that says so. Temp stores only.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SRC = join(import.meta.dir, "..", "src", "adapters");
let root: string;

beforeAll(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "counterparts-mode-default-")));
});
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

function run(script: string, args: string[], cwd: string, stdin?: string): string {
  const out = Bun.spawnSync([process.execPath, "run", join(SRC, script), ...args], {
    env: {
      PATH: "/usr/bin:/bin",
      HOME: root,
      COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1",
      ...(stdin === undefined ? {} : { COUNTERPARTS_CONFIG: join(root, "claude-code.json"), COUNTERPARTS_DATA_DIR: join(root, "store") }),
    },
    cwd,
    stdin: Buffer.from(stdin ?? ""),
    stdout: "pipe",
    stderr: "pipe",
  });
  if (out.exitCode !== 0) throw new Error(`${script}: ${out.stderr.toString().slice(0, 2000)}`);
  return out.stdout.toString();
}

type Answer = { isError: boolean; body: Record<string, unknown> };

/** One server process, its calls in order; each call's answer. */
function serve(calls: readonly (readonly [string, Record<string, unknown>])[]): Answer[] {
  const lines = [
    { id: 0, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "claude-code", version: "2.1.0" } } },
    ...calls.map(([name, args], i) => ({ id: i + 1, method: "tools/call", params: { name, arguments: args } })),
  ];
  const stdin = lines.map((l) => JSON.stringify({ jsonrpc: "2.0", ...l })).join("\n") + "\n";
  const byId = new Map<number, Answer>();
  for (const line of run("mcp/bin/serve.ts", [], join(root, "project"), stdin).split("\n")) {
    if (line.trim() === "") continue;
    const msg = JSON.parse(line) as { id?: number; result?: { isError?: boolean; structuredContent?: Record<string, unknown> } };
    if (typeof msg.id === "number") byId.set(msg.id, { isError: msg.result?.isError === true, body: msg.result?.structuredContent ?? {} });
  }
  return calls.map((_, i) => byId.get(i + 1)!);
}

test("a question without a mode answers as facts does and says so; an unknown mode is refused; each explicit mode is unchanged", () => {
  const project = join(root, "project");
  mkdirSync(project);
  writeFileSync(join(root, "claude-code.json"), JSON.stringify({ dataDir: join(root, "store") }), "utf8");
  run("cli/bin/counterparts.ts", ["init", "--dir", join(root, "store"), "--name", "Wren"], root);
  run("cli/bin/counterparts.ts", ["scope", project, "--on", "--config", join(root, "claude-code.json")], root);

  // Twelve, worded apart so none folds into another: a second page exists.
  const things = ["amber lantern", "brass kettle", "cedar oar", "denim awning", "enamel jug", "felt pennant", "granite bollard", "hemp rope", "iron cleat", "jute sack", "kelp basket", "linen sail"];
  const kept = serve(things.map((t, i) => ["remember", { text: `The zqferry carries one ${t}, stowed by locker ${String(i * 7 + 3)}.`, ...(i < 2 ? { occurredOn: "2026-03-04" } : {}) }] as const));
  expect(kept.every((k) => k.body["stored"] === true)).toBe(true);

  const ASKS: readonly Record<string, unknown>[] = [
    { question: "zqferry" },
    { question: "zqferry", page: 2 },
    { question: "zqferry on 2026-03-04" },
    { question: "what is still open?" },
    { question: "zqferry", who: "owner", from: "2026-03-01", to: "2026-03-05" },
  ];
  const got = serve([
    ["recall", { query: "zqferry" }],
    ...ASKS.flatMap((a) => [["recall", a], ["recall", { ...a, mode: "facts" }]] as const),
    ["recall", { question: "zqferry", mode: "vibes" }],
    ["recall", { question: "zqferry", mode: "meaning" }],
    ["recall", { question: "zqferry", page: 0 }],
  ]);

  const [query, ...rest] = got;
  const pairs = ASKS.map((_, i) => [rest[i * 2]!, rest[i * 2 + 1]!] as const);
  for (const [bare, facts] of pairs) {
    expect(bare.isError).toBe(false);
    expect(String(bare.body["modeDefaulted"])).toContain('mode "meaning"');
    expect("modeDefaulted" in facts.body).toBe(false);
    const { modeDefaulted: _said, ...same } = bare.body;
    expect(same).toEqual(facts.body);
  }
  expect(query!.body).toEqual(pairs[0]![0].body);
  expect(pairs[0]![0].body["mode"]).toBe("facts");
  expect(pairs[0]![0].body["pages"]).toBe(2);
  expect(pairs[1]![0].body["page"]).toBe(2);
  expect((pairs[2]![0].body["ids"] as string[]).length).toBe(2);
  expect(pairs[3]![0].body["reason"]).toBe("still-open");

  const [vibes, meaning, badPage] = rest.slice(ASKS.length * 2);
  expect([vibes!.isError, vibes!.body["reason"]]).toEqual([true, "mode-unknown"]);
  expect([meaning!.isError, meaning!.body["mode"], "modeDefaulted" in meaning!.body]).toEqual([false, "meaning", false]);
  expect(badPage!.body["reason"]).toBe("page-not-a-positive-integer");
}, 60_000);
