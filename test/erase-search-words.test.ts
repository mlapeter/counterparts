/**
 * THE WORDS SOMEBODY SEARCHED WITH go with an erase (2027-01-02). Who deletes a memory has often just looked for it, and
 * its words stayed with that conversation for up to 14 days. Every file is read here as bytes. Invented words, a temp folder.
 */
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { toHookInput } from "../src/adapters/claude-code/bin/hook.js";
import { openAdapter } from "../src/adapters/claude-code/index.js";
import { sweepHeldRemovals } from "../src/adapters/cli/removal.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import { CUES_KIND, loadGateState } from "../src/core/recall/session.js";
import { findable } from "./store-fixture.js";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "counterparts-erase-search-"));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const MARK = "wexcombevz";
const holding = (word: string): string[] =>
  (readdirSync(root, { recursive: true, withFileTypes: true }) as unknown as { name: string; parentPath: string; isFile(): boolean }[])
    .filter((f) => f.isFile() && readFileSync(join(f.parentPath, f.name)).toString("latin1").toLowerCase().includes(word))
    .map((f) => f.name);

test("asked about in a chat and in a question, then deleted: a day later its words are in no file, and the chats go on", async () => {
  const data = join(root, "store");
  const a = openAdapter({ dataDir: data, injectionBudgetBytes: 9_000, timeZone: "UTC" }, { command: "/bin/true", args: ["runner"], spawner: () => ({ pid: 1 }) });
  try {
    const store = a.counterpart.store;
    findable(store);
    for (let i = 0; i < 12; i++) store.put({ type: "memory", kind: "fact", body: `Note ${String(i)}: the orchard gate and the lower field.` });
    const kept = store.put({ type: "memory", kind: "fact", body: "The boathouse lantern needs a new wick." });
    const hook = (session: string, prompt: string): void =>
      void a.userPromptSubmit(toHookInput({ session_id: session, hook_event_name: "UserPromptSubmit", cwd: "/w", prompt }, { scope: "/w", timeZone: "UTC", env: { CLAUDE_CODE_ENTRYPOINT: "cli", CLAUDE_CODE_SESSION_ATTENDED: "1" }, dataDir: data }));
    const server = new McpServer({ counterpart: a.counterpart, session: "s-asks", scope: "/w", registryDir: data });
    const call = async (name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> => (await server.call(name, { session: "s-asks", ...args })).structuredContent as Record<string, unknown>;
    const id = (await call("remember", { text: `The spare key of ${MARK} is under the third stone.` }))["id"] as string;

    hook("s-chat", `where was the key of ${MARK}, and the boathouse lantern?`);
    await call("recall", { question: `the key of ${MARK}` });
    const typed = (): string[] => store.gateRecords("s-chat").concat(store.gateRecords("s-asks")).filter((r) => (r.value ?? "").includes(MARK)).map((r) => r.kind);
    expect(typed()).toContain(CUES_KIND);
    expect(typed()).toContain("scalar");

    await call("remember", { remove: { id } });
    expect(store.holdState(id)).not.toBeNull();
    const swept = sweepHeldRemovals(store, { now: store.now() + 25 * 3_600_000 });
    expect(swept.erased.map((e) => e.unchased)).toEqual([0]);
    expect(holding(MARK)).toEqual([]);

    // The chat is where it was, and its next turn finds what it asks for.
    const turn = loadGateState(store, "s-chat").state.turn;
    expect(turn).toBeGreaterThan(0);
    hook("s-chat", "and the boathouse lantern?");
    expect(loadGateState(store, "s-chat").state.turn).toBe(turn + 1);
    expect(JSON.stringify(await call("recall", { question: "the boathouse lantern" }))).toContain(kept);
  } finally {
    a.counterpart.close();
  }
});
