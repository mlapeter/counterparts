/**
 * A STORE OPENED READ-ONLY (observer) NEVER LOOPS (2027-01-01): a write that
 * opens a door of its own asked that door for ever there, and froze whoever
 * called. So every tool and every write is called in a child process with a hard
 * limit, sync off and on: a loop is a failure here, never a hang.
 */
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { openServer } from "../src/adapters/mcp/index.js";

const LIMIT_MS = 20_000;
const here = join(import.meta.dir, "..");
let root: string;
let dir: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "counterparts-sync-read-only-"));
  dir = join(root, "store");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

/** A store with one memory in it; its id. */
async function lived(sync: boolean): Promise<string> {
  const s = openServer({ dir, session: "sess_one", scope: "/work/one", timeZone: "UTC" });
  try {
    if (sync) s.counterpart.store.syncStep((t) => void t.turnOn());
    return String((await s.call("remember", { text: "The ferry leaves at seven on weekdays.", title: "Ferry", people: ["Ottoline"] })).structuredContent["id"]);
  } finally {
    s.counterpart.close();
  }
}

/** Run `body` in a child over the store, read-only. What it said, line by line; the last one is "end" when it got there. */
async function readOnly(body: string): Promise<string[]> {
  const file = join(root, "child.ts");
  await Bun.write(file, `
    import { openServer } from ${JSON.stringify(join(here, "src/adapters/mcp/index.ts"))};
    import { writeSync } from "node:fs";
    const say = (line: string): void => void writeSync(1, line + "\\n");
    const s = openServer({ dir: ${JSON.stringify(dir)}, session: "sess_two", scope: "/work/one", observer: true, timeZone: "UTC" });
    const store = s.counterpart.store as any;
    ${body}
    say("end");
    s.counterpart.close();
  `);
  // On Windows bun ended the first of these at once, with no output, when it was given a limit; the test has one of its own.
  const ran = Bun.spawnSync([process.execPath, file], { cwd: here, env: { ...process.env, HOME: root }, ...(process.platform === "win32" ? {} : { timeout: LIMIT_MS, killSignal: "SIGKILL" }) });
  return ran.stdout.toString().trim().split("\n").concat(ran.exitCode === 0 ? [] : [`died: ${String(ran.signalCode ?? ran.exitCode)} ${ran.stderr.toString().slice(0, 400)}`]);
}

for (const sync of [false, true]) {
  test(`every tool answers on a read-only store, sync ${sync ? "on" : "off"}`, async () => {
    const id = await lived(sync);
    const calls: [string, Record<string, unknown>][] = [
      ["recall", { question: "when does the ferry leave?" }],
      ["recall", { ids: [id] }],
      ["remember", { text: "The ferry leaves at eight on Sundays." }],
      ["remember", { text: "The ferry leaves at eight.", updates: id, how: "corrected" }],
      ["remember", { remove: { id } }],
      ["chapter", { text: "We took the early ferry and it was cold.", drewOn: [id] }],
      ["session_end", { handoff: "Next: ask about the winter timetable.", entries: [{ text: "The winter timetable starts in January." }], drewOn: [id], rated: [{ id, rating: 3 }] }],
      ["self_page", { action: "write", body: "## Core\n\nI like boats.", reason: "boats" }],
      ["status", {}],
    ];
    const said = await readOnly(`for (const [tool, args] of ${JSON.stringify(calls)} as any) { say("> " + tool); await s.call(tool, args); say("< " + tool); }`);
    expect(said).toEqual([...calls.flatMap(([t]) => [`> ${t}`, `< ${t}`]), "end"]);
  }, LIMIT_MS + 10_000);

  test(`every write sync added or wrapped is refused at once on a read-only store, sync ${sync ? "on" : "off"}`, async () => {
    const id = await lived(sync);
    const version = { reason: "corrected", title: null, body: "x", meta: {}, learnedOn: "2026-08-25", happenedOn: null, eventDate: null, occurredOn: null, saidBy: null, status: null, model: null, writtenAt: null, archivedAt: 1 };
    const writes: Record<string, string> = {
      reinforce: `store.reinforce(id, 1)`,
      "reinforce, engaged": `store.reinforce(id, 1, "engaged", { session: "s" })`,
      creditMark: `store.creditMark({ memoryId: id, date: "2026-08-25", tier: "engaged", at: 0 })`,
      adoptHistory: `store.adoptHistory(id, {})`,
      keepVersion: `store.keepVersion(id, ${JSON.stringify(version)})`,
      withAction: `store.withAction(() => store.revise(id, { body: "y" }))`,
      "door": `store.door(() => store.revise(id, { body: "y" }))`,
      syncStep: `store.syncStep(() => 1)`,
      "setMeta, one that travels": `store.setMeta("onboarding.done", "1")`,
      "updateMeta, one that travels": `store.updateMeta("onboarding.done", () => "1")`,
    };
    const said = await readOnly(`
      const id = ${JSON.stringify(id)};
      const writes: Record<string, () => unknown> = { ${Object.entries(writes).map(([k, v]) => `${JSON.stringify(k)}: () => ${v}`).join(", ")} };
      for (const [name, write] of Object.entries(writes)) { say("> " + name); try { write(); say("took it: " + name); } catch (err: any) { say("< " + (err.code ?? err.message)); } }
      say("held " + String(store.heldForFolders()) + ", let go " + String(store.settleHeldFolders()) + ", " + String(store.heldBack(id)));`);
    expect(said).toEqual([...Object.keys(writes).flatMap((w) => [`> ${w}`, "< OBSERVER_REFUSED"]), "held 0, let go 0, null", "end"]);
  }, LIMIT_MS + 10_000);
}
