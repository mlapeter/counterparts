/**
 * A FOLDER SET TO OBSERVER OR OFF KEEPS ITS MEMORIES ON THIS COMPUTER (sync,
 * `Store#fenceWith`). A promise about privacy, so what can't be told is held
 * back: settings that will not read, or a store nobody gave any. Invented text.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";

import { foldersFenced } from "../src/adapters/scopes.js";
import { openServer } from "../src/adapters/mcp/index.js";
import { Store } from "../src/core/store/index.js";
import { notSameKey } from "../src/core/schemas/tags.js";
import { STATE } from "../src/core/sync/tables.js";
import type { AnyAction } from "../src/core/sync/types.js";

let root: string;
let scopes: string;
let s: ReturnType<typeof openServer>;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "counterparts-sync-fence-"));
  scopes = join(root, "scopes.json");
  s = openServer({ dir: join(root, "store"), session: "sess_one", scope: "/work/shed", scopesFile: scopes, timeZone: "UTC" });
  s.counterpart.store.syncStep((t) => void t.turnOn());
});
afterEach(() => {
  s.counterpart.close();
  rmSync(root, { recursive: true, force: true });
});
const settings = (mode: string): void => writeFileSync(scopes, JSON.stringify({ version: 1, scopes: { "/work/shed": { mode, since: "2026-12-01T00:00:00.000Z" } } }));
const queue = (): AnyAction[] => (s.counterpart.store.syncRead((t) => t.allUnsent(1_000)) ?? []).map((q) => JSON.parse(q.action) as AnyAction);
const why = (id: string): string | null | undefined => s.counterpart.store.syncRead((t) => t.whyHere(id));
const gap = (): string | undefined => s.counterpart.store.syncRead((t) => t.get(STATE.GAP_SINCE)) ?? undefined;
async function save(text: string, more: Record<string, unknown> = {}): Promise<string> {
  const out = (await s.call("remember", { text, ...more })).structuredContent;
  expect(out["stored"]).toBe(true);
  return String(out["id"]);
}
const card = (name: string): string => s.counterpart.store.list({ type: "schema" }).find((id) => s.counterpart.store.row(id)!.meta.includes(`"name":"${name}"`))!;

describe("settings that will not read", () => {
  test("nothing is sent, it is counted, and it goes once they read and the folder sends", async () => {
    const before = await save("The ferry leaves at seven on weekdays.");
    expect(queue().map((a) => a.kind)).toEqual(["save"]);
    writeFileSync(scopes, "{ not json");
    const id = await save("The kiln needs a new flue.", { title: "Kiln", people: ["Ottoline"] });
    await save("The kiln needs a new flue and a new door.", { title: "Kiln", updates: id, how: "changed" });
    await s.call("session_end", { handoff: "Next: refit the flue collar, then test the draught." });
    expect(queue()).toHaveLength(1);
    expect(why(id)).toBe("folders-unread");
    const { store } = s.counterpart;
    expect(store.heldForFolders()).toBeGreaterThanOrEqual(3);
    // Still unreadable: still held, and a reader of the rows is told the same.
    expect([store.settleHeldFolders(), store.heldBack(id), gap()]).toEqual([0, "folders-unread", undefined]);
    settings("on");
    expect(store.settleHeldFolders()).toBeGreaterThan(0);
    expect([store.heldForFolders(), why(id), why(card("Ottoline")), store.heldBack(id)]).toEqual([0, null, null, null]);
    // The rows are to be read again, so nothing of it is lost.
    expect(gap()).toBeDefined();
    expect(before).not.toBe(id);
  });

  test("and it stays for good when they read and the folder is one that keeps", async () => {
    writeFileSync(scopes, "{ not json");
    const id = await save("The kiln needs a new flue.", { people: ["Ottoline"] });
    settings("observer");
    const { store } = s.counterpart;
    expect([store.settleHeldFolders(), why(id), why(card("Ottoline")), store.heldForFolders(), gap()]).toEqual([0, "fenced", "fenced", 0, undefined]);
  });
});

// Not on Windows, where `/work/shed` isn't inside `/work` (`\\` parts them); a real folder in one that is off is in `sync-j-computer.test.ts`.
test.skipIf(process.platform === "win32")("an entry that will not read could be this folder's, or a folder's above it: held; another folder's is not", () => {
  const entry = { mode: "offf", since: "2026-12-01T00:00:00.000Z" };
  const ask = (key: string): boolean | null => {
    writeFileSync(scopes, JSON.stringify({ version: 1, scopes: { [key]: entry } }));
    return foldersFenced(scopes)("/work/shed");
  };
  expect([ask("/work/shed"), ask("/work"), ask("work/shed"), ask("/work/she"), ask("/home")]).toEqual([null, null, null, false, false]);
  rmSync(scopes);
  expect(foldersFenced(scopes)("/work/shed")).toBe(false);
});

describe("a folder that keeps its memories", () => {
  test("the name of a person met there stays too, until a memory that travels names them", async () => {
    s.counterpart.store.fenceWith((f) => f === "/work/shed");
    await save("The kiln needs a new flue.", { people: ["Ottoline"] });
    expect([queue(), why(card("Ottoline"))]).toEqual([[], "fenced"]);
    s.counterpart.store.fenceWith(() => false);
    await save("Ottoline has a boat at the north pier.", { people: ["Ottoline"] });
    expect(queue().map((a) => a.kind).sort()).toEqual(["card.save", "save"]);
    expect(queue()[0]!.kind).toBe("card.save");
  });

  test("a memory sent before its folder was set so is there already: a delete of it still goes", async () => {
    const id = await save("The spare key is under the blue pot.", { title: "Key" });
    const { store } = s.counterpart;
    store.syncStep((t) => {
      for (const q of t.allUnsent()) t.markSent(q.action_id, q.rev, 1, 1);
    });
    settings("observer");
    store.fenceWith(foldersFenced(scopes));
    expect(store.folderFenced("/work/shed")).toBe(true);
    expect([store.heldBack(id), why(id)]).toEqual([null, null]);
  });
});

describe("a memory from before sync, in a folder that keeps its memories", () => {
  const word = "zanzibarrow";
  let id: string;
  const here = () => s.counterpart.store;
  const told = (): string[] => queue().filter((a) => JSON.stringify(a).includes(word) || JSON.stringify(a).includes(id)).map((a) => a.kind);
  /** Saved with sync off, the folder set to keep, and the switch turned on by another process: nothing was written down. */
  async function before(mode: string): Promise<void> {
    here().syncStep((t) => t.turnOff());
    const there = openServer({ dir: join(root, "store"), session: "sess_two", scope: "/work/kept", scopesFile: scopes, timeZone: "UTC" });
    id = String((await there.call("remember", { text: `The ${word} merger closes on the last day of March.`, title: "Merger", tags: [`${word}tag`] })).structuredContent["id"]);
    there.counterpart.close();
    writeFileSync(scopes, JSON.stringify({ version: 1, scopes: { "/work/kept": { mode, since: "2026-12-01T00:00:00.000Z" } } }));
    const other = Store.open({ dir: join(root, "store"), timeZone: "UTC" });
    other.syncStep((t) => void t.turnOn());
    other.close();
    expect([why(id), queue()]).toEqual([null, []]);
  }
  const acts: Record<string, () => unknown> = {
    "a use": () => here().reinforce(id, here().livedDay() + 1, "referenced", { session: "x" }),
    "an edit": () => here().door(() => here().revise(id, { body: `The ${word} merger closes in April.`, reason: "edit" })),
    "a feeling": () => s.counterpart.addFeelings(id, [{ whose: "self", core: "calm", emotion: "calm", strength: 0.5, carriedBy: word }]),
    "an about mark and its why": () => s.counterpart.markAbout({ id, mark: "work", by: "owner", why: `${word} said so` }),
    "a delete and its undo": async () => {
      await s.call("recall", { ids: [id] });
      expect((await s.call("remember", { remove: { id } })).isError).not.toBe(true);
      expect(here().holdState(id)).not.toBeNull();
      await s.call("remember", { remove: { id, undo: true } });
      expect(here().holdState(id)).toBeNull();
    },
    "another memory in its place": async () => void (await save("The merger no longer closes on the last day of March: it closes in April.", { updates: id, how: "changed" })),
  };
  for (const mode of ["observer", "off"]) {
    for (const [name, act] of Object.entries(acts)) {
      test(`${name}, before the rows are read: nothing of it waits to go (${mode})`, async () => {
        await before(mode);
        await act();
        // A delete and its undo go: an id and a moment, no word. That they went doesn't make it one the account has.
        expect(told()).toEqual(name.startsWith("a delete") ? ["release"] : []);
        expect(JSON.stringify(queue())).not.toContain(word);
        here().syncStep((t) => t.db.run("UPDATE sync_queue SET state = 'sent', seq = n, tried_at = 5 WHERE state = 'queued'"));
        expect([here().heldBack(id), why(id)]).toEqual(["fenced", "fenced"]);
      });
    }
  }

  test("one whose entries only wait is taken back when its folder is set to keep; the rest of them are read again, and a delete is left", async () => {
    id = await save(`The ${word} merger closes on the last day of March.`);
    const other = await save("The ferry leaves at seven on weekdays.");
    here().syncStep((t) => t.db.run("INSERT INTO sync_queue (action_id, kind, at, queued_at, action) SELECT 'act_x', 'erase', at, queued_at, json_object('kind', 'erase', 'id', ?) FROM sync_queue LIMIT 1", id));
    expect(told()).toEqual(["save", "erase"]);
    expect(here().heldBack(id)).toBeNull();
    settings("off");
    expect(here().heldBack(id)).toBe("fenced");
    expect([told(), gap() !== undefined, queue().some((a) => JSON.stringify(a).includes(other))]).toEqual([["erase"], true, true]);
  });

  test("one the account may have follows: sent, or sent and never answered; one that only an account since lost had doesn't", async () => {
    id = await save(`The ${word} merger closes on the last day of March.`);
    const set = (sql: string): void => here().syncStep((t) => t.db.run(`UPDATE sync_queue SET ${sql}`));
    settings("off");
    set("tried_at = 5");
    expect(here().heldBack(id)).toBeNull();
    set("state = 'sent', seq = 4");
    expect(here().heldBack(id)).toBeNull();
    here().reinforce(id, here().livedDay() + 1, "referenced", { session: "x" });
    expect(told().length).toBeGreaterThan(0);
    set("state = 'sent', seq = NULL");
    expect(here().heldBack(id)).toBe("fenced");
  });

  test("settings that can't be read take back nothing that waits: it stays in the queue until they can (test/sync-a-waiting.test.ts)", async () => {
    id = await save(`The ${word} merger closes on the last day of March.`);
    writeFileSync(scopes, "{ not json");
    expect([here().heldBack(id), told()]).toEqual([null, ["save"]]);
  });

  test("a card that goes for a later memory leaves out another name only the kept one says", async () => {
    here().fenceWith((f) => f === "/work/shed");
    id = await save(`Ottoline, whom we call ${word}, fixed the flue.`, { people: ["Ottoline"] });
    const c = card("Ottoline");
    const meta = here().readProse(c).meta;
    here().syncStep(() => here().revise(c, { body: `# Ottoline\n\nBorn by mention on lived day 1. Asserts nothing yet.\n\nAlso called: ${word}, Ott\n`, meta: { ...meta, aliases: [word, "Ott"] } }), { applying: true });
    here().fenceWith(() => false);
    await save("Ottoline has a boat at the north pier.", { people: ["Ottoline"] });
    const sent = queue().find((a) => a.kind === "card.save")!;
    expect(JSON.stringify(queue())).not.toContain(word);
    expect(sent.payload).toMatchObject({ aliases: ["Ott"] });
    expect(JSON.stringify(sent.payload)).toContain("Also called: Ott");
    expect(here().row(c)!.body).toContain(word);
  });
});

test("a card the night makes from a name said only in a folder that keeps its memories stays; one a travelling memory says too goes", async () => {
  settings("observer");
  const { store, schemas } = s.counterpart;
  const said = ["Dinner at the harbour with Ottoline, who wants to try the new ferry.", "I asked Ottoline about the night shifts; Ottoline likes them.", "Booked the ferry for two, and Ottoline picked the window seats.", "Talked with Ottoline about the spare kiln shelves."];
  const put = (body: string, scope: string, day: number): string => store.put({ type: "memory", kind: "fact", body, origin: { scope }, physics: { birthDay: day, lastUsedDay: day } });
  said.forEach((body, i) => put(body, "/work/shed", i + 1));
  const [one] = schemas.birthsFromNames(5).born;
  expect(store.readProse(one!).title).toBe("Ottoline");
  expect([why(one!), queue()]).toEqual(["fenced", []]);
  // Somebody else, said in both kinds of folder.
  said.forEach((body, i) => put(body.replaceAll("Ottoline", "Casimir"), i === 0 ? "/work/quay" : "/work/shed", i + 1));
  const [two] = schemas.birthsFromNames(6).born;
  expect(why(two!)).toBeNull();
  expect(queue().map((a) => a.kind)).toEqual(["card.save"]);
  expect(JSON.stringify(queue())).not.toContain("Ottoline");
});

test("a topic the night makes from a kept folder's tags is not told of", async () => {
  settings("observer");
  const { store, schemas } = s.counterpart;
  for (let i = 0; i < 12; i++) {
    const id = store.put({ type: "memory", kind: "fact", body: `Note ${String(i)} about the shed.`, origin: { scope: "/work/shed", session: `sess_${String(i)}` }, physics: { birthDay: i + 1, lastUsedDay: i + 1 }, salience: { novelty: 0.5, relevance: 0.6, emotional: 0.5, predictive: 0.5, claimed: 0.7 } });
    store.tagMemory(id, ["pottery"], "writer");
  }
  expect(schemas.birthsFromTags(13).born).toHaveLength(1);
  expect(queue()).toEqual([]);
});

test("two tags merged, or judged not the same, are told of only when a memory that travels carries each", async () => {
  settings("observer");
  const { store } = s.counterpart;
  const put = (scope: string, tags: string[]): void => {
    store.tagMemory(store.put({ type: "memory", kind: "fact", body: `Of ${tags.join(" and ")}.`, origin: { scope } }), tags, "writer");
  };
  put("/work/shed", ["kiln", "kilns"]);
  put("/work/quay", ["boat", "boats", "kiln"]);
  const told = (): string[] => queue().map((a) => JSON.stringify(a.payload)).filter((p) => /kiln|boat/.test(p));
  store.door(() => {
    store.recordTagMerge("kilns", "kiln", "night");
    store.setMeta(notSameKey("kilns", "boat"), "1");
  });
  expect(told()).toEqual([]);
  store.door(() => store.recordTagMerge("boats", "boat", "night"));
  store.door(() => store.setMeta(notSameKey("kiln", "boat"), "1"));
  expect(told()).toHaveLength(2);
});

test("a store nobody gave folder settings holds back what has a folder, and sends what has none", () => {
  const store = Store.open({ dir: join(root, "bare") });
  try {
    expect([store.folderFenced("/work/shed"), store.folderFenced("")]).toEqual([null, false]);
  } finally {
    store.close();
  }
});

/**
 * EVERY PLACE THAT OPENS A STORE in a file that ships. One that may write gives
 * it the folder settings; the rest are named here with why they needn't. A new
 * opener lands in neither, and fails.
 */
test("every opener of a store gives it the folder settings, or is named here with its reason", () => {
  const NEEDS_NONE: Readonly<Record<string, string>> = {
    "src/core/counterpart.ts": "the brain's own open: its opener gives them",
    "src/core/store/index.ts": "the store's own",
    "src/adapters/mcp/index.ts": "the server it builds gives them, in its constructor",
    "src/adapters/dashboard/index.ts": "observer: writes nothing",
    "src/adapters/claude-code/doctor-open.ts": "observer",
    "src/adapters/cli/uninstall.ts": "observer",
    "src/adapters/cli/commands-readings.ts": "observer",
    "src/adapters/cli/rollback.ts": "opens, migrates and closes: saves nothing",
    "src/adapters/cli/commands-import.ts": "a staged copy, not the store in use",
    "hosted/src/app.ts": "observer",
    "hosted/src/move-in-merge.ts": "a merge over copies; what it reads was given whole",
    "hosted/src/move-in-stage.ts": "a staged copy",
    "hosted/src/main.ts": "the operator's emptying of old log entries: saves no memory",
  };
  const here = join(import.meta.dir, "..");
  const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === "node_modules" ? [] : files(join(dir, e.name))) : e.name.endsWith(".ts") ? [join(dir, e.name)] : []));
  const code = (text: string): string => text.split("\n").filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l)).join("\n");
  const open: string[] = [];
  const servers: string[] = [];
  for (const file of [...files(join(here, "src")), ...files(join(here, "hosted", "src"))]) {
    const text = code(readFileSync(file, "utf8"));
    const name = relative(here, file).split(sep).join("/");
    if (/\b(?:Counterpart|Store)\.open\(/.test(text) && !/\b(?:fenceStore|fenceBeside|fenceWith)\(/.test(text)) open.push(name);
    if (/[^\w]openServer\(\{/.test(text) && !/\bscopesFile\b/.test(text)) servers.push(name);
  }
  expect(open.filter((f) => NEEDS_NONE[f] === undefined)).toEqual([]);
  expect(servers).toEqual([]);
});

test("an observer's use and setting are refused at once: neither opens a door that only asks again", async () => {
  const id = await save("The ferry leaves at seven on weekdays.");
  const reader = Store.open({ dir: join(root, "store"), observer: true });
  try {
    for (const write of [() => reader.reinforce(id, 1), () => reader.setMeta("onboarding.done", "1"), () => reader.updateMeta("onboarding.done", () => "1")]) {
      expect(write).toThrow("OBSERVER_REFUSED");
    }
  } finally {
    reader.close();
  }
});
