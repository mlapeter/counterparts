/**
 * A CLOSE IN WORDS AT AN OPEN ITEM CARRIES NO PLAN AND NO TITLE (W1, 2026-12-20).
 *
 * `updates` + `unresolved: false` with no `status` closes the open item it
 * names. Before, at an UNDATED open item, the close took the old memory's
 * `asked` / `planned` / `proposed` (`facts.carriedOver: ["status"]`) and its
 * title ("… waits on …"), so a memory whose words say it is done read as
 * still asked, under a title that says it still waits. An explicit
 * `status: "done"` already carried neither. A revision that closes nothing
 * still carries both, and so does an undated plan that was never an open
 * item revised with the flag (2026-11-19, `coming-up-keeps-told.test.ts`).
 *
 * Through the doors: MCP `remember` and `session_end`. Invented text only.
 * Hermetic (CLAUDE.md): a fresh temp dir per test, removed in `afterEach`.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { openServer } from "../src/adapters/mcp/index.js";
import type { McpServer } from "../src/adapters/mcp/index.js";
import { findable } from "./store-fixture.js";

const ENV = "COUNTERPARTS_DATA_DIR";
const SESSION = "sess_close_in_words";
let dir: string;
let priorEnv: string | undefined;
const open: { close(): void }[] = [];

beforeEach(() => {
  priorEnv = process.env[ENV];
  dir = mkdtempSync(join(tmpdir(), "counterparts-close-in-words-"));
  process.env[ENV] = dir;
});

afterEach(() => {
  for (const c of open.splice(0)) {
    try {
      c.close();
    } catch {
      /* already closed */
    }
  }
  if (priorEnv === undefined) delete process.env[ENV];
  else process.env[ENV] = priorEnv;
  rmSync(dir, { recursive: true, force: true });
});

function server(): McpServer {
  const s = openServer({ dir, session: SESSION, scope: "/scope/kiln" });
  findable(s.counterpart.store);
  open.push(s.counterpart);
  return s;
}

const OLD_TITLE = "Zqvent kiln flue repair waits on the landlord";

/** An undated open item with a plan status and a "waits on" title. */
async function openItem(s: McpServer, status: "asked" | "planned" | "proposed"): Promise<string> {
  const r = (
    await s.call("remember", {
      title: OLD_TITLE,
      text: "The zqvent kiln flue needs a repair; it waits on the landlord saying yes.",
      status,
      unresolved: true,
    })
  ).structuredContent;
  expect(r["stored"]).toBe(true);
  return String(r["id"]);
}

type Tool = "remember" | "session_end";

/** One write through `tool`, answered as `remember` answers (session_end's first outcome). */
async function write(s: McpServer, tool: Tool, fields: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (tool === "remember") return (await s.call("remember", fields)).structuredContent;
  const { text, ...rest } = fields;
  const body = (await s.call("session_end", { session: SESSION, memories: [{ content: text, ...rest }] })).structuredContent;
  return (body["outcomes"] as Record<string, unknown>[])[0]!;
}

const carriedOver = (r: Record<string, unknown>): unknown[] => ((r["facts"] as Record<string, unknown> | undefined)?.["carriedOver"] as unknown[] | undefined) ?? [];

describe("W1: a close in words at an open item carries no plan status and no title", () => {
  for (const tool of ["remember", "session_end"] as const)
    for (const status of ["asked", "planned", "proposed"] as const)
      for (const what of ["status", "title"] as const)
        test(`${tool}: "Done: …" with unresolved false and no status at an undated ${status} item carries no ${what}`, async () => {
          const s = server();
          const store = s.counterpart.store;
          const old = await openItem(s, status);
          const r = await write(s, tool, { text: "Done: the zqvent kiln flue was repaired this morning.", updates: old, unresolved: false });
          expect(r["stored"]).toBe(true);
          const next = String(r["id"]);
          if (what === "status") {
            expect(store.row(next)?.status ?? null).toBeNull();
            expect(carriedOver(r)).not.toContain("status");
            expect(r["facts"]).toMatchObject({ statusNotCarried: status });
          } else {
            expect(store.readProse(next).title ?? null).toBeNull();
            expect(r["titleCarried"]).toBeUndefined();
            expect(String(r["titleAsked"])).toContain("A title is asked for");
          }
        });

  for (const tool of ["remember", "session_end"] as const)
    test(`${tool}: an open item with no status, closed in words, carries no title either`, async () => {
      const s = server();
      const store = s.counterpart.store;
      const old = String(
        (await s.call("remember", { title: OLD_TITLE, text: "The zqvent kiln flue repair waits on the landlord.", unresolved: true })).structuredContent["id"],
      );
      const r = await write(s, tool, { text: "Done: the zqvent kiln flue was repaired.", updates: old, unresolved: false });
      expect(r["stored"]).toBe(true);
      expect(store.readProse(String(r["id"])).title ?? null).toBeNull();
      expect(String(r["titleAsked"])).toContain("A title is asked for");
    });

  test("a quiet dated plan, never flagged open, closed in words: no plan status and no title", async () => {
    const s = server();
    const store = s.counterpart.store;
    const old = String(
      (
        await s.call("remember", {
          title: "Zqvent kiln inspection waits on the inspector",
          text: "The zqvent kiln inspection is pencilled in for the spring.",
          eventDate: "2027-03-10",
          remind: "quiet",
          status: "planned",
        })
      ).structuredContent["id"],
    );
    const r = (await s.call("remember", { text: "Done: the zqvent kiln inspection passed early.", updates: old, unresolved: false })).structuredContent;
    expect(r["stored"]).toBe(true);
    const next = String(r["id"]);
    expect(store.row(next)?.status ?? null).toBeNull();
    expect(store.readProse(next).title ?? null).toBeNull();
    expect(String(r["titleAsked"])).toContain("A title is asked for");
  });

  test("status null sent beside the close carries no title either", async () => {
    const s = server();
    const store = s.counterpart.store;
    const old = await openItem(s, "asked");
    const r = (await s.call("remember", { text: "Done: the zqvent kiln flue was repaired.", updates: old, unresolved: false, status: null })).structuredContent;
    expect(r["stored"]).toBe(true);
    expect(store.readProse(String(r["id"])).title ?? null).toBeNull();
  });

  for (const tool of ["remember", "session_end"] as const)
    test(`${tool}: an explicit status done close is unchanged (done, nothing carried, a title asked for)`, async () => {
      const s = server();
      const store = s.counterpart.store;
      const old = await openItem(s, "asked");
      const r = await write(s, tool, { text: "Done: the zqvent kiln flue was repaired this morning.", updates: old, unresolved: false, status: "done" });
      expect(r["stored"]).toBe(true);
      const next = String(r["id"]);
      expect(store.row(next)?.status).toBe("done");
      expect(carriedOver(r)).not.toContain("status");
      expect((r["facts"] as Record<string, unknown> | undefined)?.["statusNotCarried"]).toBeUndefined();
      expect(store.readProse(next).title ?? null).toBeNull();
      expect(String(r["titleAsked"])).toContain("A title is asked for");
    });

  for (const tool of ["remember", "session_end"] as const)
    test(`${tool}: a plain revision (no unresolved sent) still carries the status and the title`, async () => {
      const s = server();
      const store = s.counterpart.store;
      const old = await openItem(s, "asked");
      const r = await write(s, tool, { text: "The zqvent kiln flue repair still waits on the landlord; the quote came in at two hundred.", updates: old });
      expect(r["stored"]).toBe(true);
      const next = String(r["id"]);
      expect(store.row(next)?.status).toBe("asked");
      expect(carriedOver(r)).toContain("status");
      expect(store.readProse(next).title).toBe(OLD_TITLE);
      expect(r["titleCarried"]).toEqual({ title: OLD_TITLE, from: old });
    });

  test("an undated plan that was never an open item, revised with unresolved false, still carries both", async () => {
    const s = server();
    const store = s.counterpart.store;
    const old = String(
      (await s.call("remember", { title: "Zqvent glaze shelf in steel", text: "Plan: rebuild the zqvent glaze shelf in steel this winter.", status: "planned" })).structuredContent["id"],
    );
    const r = (await s.call("remember", { text: "Plan: rebuild the zqvent glaze shelf in galvanised steel this winter.", updates: old, unresolved: false })).structuredContent;
    expect(r["stored"]).toBe(true);
    const next = String(r["id"]);
    expect(store.row(next)?.status).toBe("planned");
    expect(store.readProse(next).title).toBe("Zqvent glaze shelf in steel");
  });
});
