/**
 * TAKING BACK A MOVE-IN THAT PUT TWO MEMORIES TOGETHER (`move-in-merge.ts` does
 * it; here are its doors): the account page's button, the operator's command,
 * and the sweep that ends it. Invented text only.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { moveUpExport } from "../../src/adapters/cli/move-up.js";
import { Store } from "../../src/core/store/index.js";
import { importCommand } from "../src/main.js";
import { BEFORE_MERGE } from "../src/move-in-merge.js";
import { MOVE_IN_WORDS } from "../src/move-in.js";
import { MOVE_IN_DETAILS, MOVE_IN_DETAILS_TOGETHER, MOVE_IN_LEAD_APART, MOVE_IN_SCRIPT, MOVE_IN_UNDO_WORDS } from "../src/pages.js";
import { tenantDir } from "../src/tenants.js";
import { escapeHtml } from "../src/web.js";
import { DATABASE_FILE } from "../../src/core/store/paths.js";
import { formFields, tempRoot, tool } from "./helpers.js";
import { bearer, connect, csrfOf, firstCall, rig } from "./oauth-rig.js";
import type { Connected, Rig } from "./oauth-rig.js";
import { HOUR, action, computer, hold, save, switchTo } from "./sync-b-kit.js";

const OWNER = "owner@example.com";
const page = async (c: Connected): Promise<string> => (await c.browser.go("/account")).text();
const recall = async (r: Rig, c: Connected): Promise<string> => JSON.stringify(await tool(`${r.origin}/mcp`, "recall", { question: "weather vane" }, bearer(c.access)));

/** An online memory somebody has used, and one from a computer put together with it through the page. */
async function merged(root: string): Promise<{ r: Rig; c: Connected; kept: string; words: string }> {
  const { r, c, send } = await twoMemories(root, true);
  const { status, words } = await send({ "x-put-together": "1" });
  assert.equal(status, 200, words);
  const { storeId } = r.app.accounts.person(r.app.accounts.personByIdentity("email", OWNER)!)!;
  return { r, c, kept: join(tenantDir(r.app.tenants.root, storeId!), BEFORE_MERGE), words };
}

/** The two before that, and the page's upload. */
async function twoMemories(root: string, sync: boolean): Promise<{ r: Rig; c: Connected; file: string; send: (headers?: Record<string, string>) => Promise<{ status: number; words: string; why?: string }> }> {
  const dir = join(root, "laptop");
  const laptop = Store.open({ dir, snapshotsDir: join(root, "snaps") });
  laptop.put({ type: "memory", kind: "fact", body: "The weather vane on the barn points the wrong way." });
  laptop.close();
  const reader = Store.open({ dir, observer: true });
  const out = await moveUpExport(reader, { file: join(root, "mine"), version: "0.0.1" });
  reader.close();
  const r = await rig(root, { moveIn: true, sync });
  const c = await connect(r, { email: OWNER });
  await firstCall(r, c);
  const send = async (headers: Record<string, string> = {}): Promise<{ status: number; words: string; why?: string }> => {
    const res = await c.browser.go("/account/import", { method: "POST", headers: { origin: r.origin, "content-type": "application/octet-stream", "x-csrf-token": csrfOf(await page(c)), ...headers }, body: new Uint8Array(readFileSync(out.file)) });
    return { status: res.status, ...((await res.json()) as { words: string; why?: string }) };
  };
  return { r, c, file: out.file, send };
}

test("two memories are put together only on the person's word, and never with sync off", async () => {
  for (const sync of [false, true]) {
    const { root, remove } = tempRoot("sync-b-back");
    const { r, c, file, send } = await twoMemories(root, sync);
    const has = async (): Promise<boolean> => (await recall(r, c)).includes("points the wrong way");
    try {
      // The page promises only what the switch allows, in today's words where it is off.
      const html = await page(c);
      for (const [words, shown] of [[MOVE_IN_WORDS.lead, sync], [MOVE_IN_DETAILS_TOGETHER, sync], [MOVE_IN_LEAD_APART, !sync], [MOVE_IN_DETAILS, !sync]] as const) assert.equal(html.includes(escapeHtml(words)), shown, words);
      assert.equal(html.includes("Put the two together</button>"), sync);
      const asked = await send();
      assert.equal(asked.status, 409);
      assert.equal(asked.words, sync ? MOVE_IN_WORDS.chooseTogether : MOVE_IN_WORDS.notEmpty);
      assert.equal(asked.why, sync ? "choose-together" : undefined);
      // Only the page's own word for yes is one.
      for (const no of ["0", "true", "1, 1", ""]) assert.equal((await send({ "x-put-together": no })).status, 409);
      assert.equal(await has(), false);
      if (!sync) assert.equal((await send({ "x-put-together": "1" })).words, MOVE_IN_WORDS.notEmpty);
      assert.equal(await has(), false);
    } finally {
      await r.close();
    }
    // The operator's: the switch, and the word.
    try {
      const run = (args: string[], on: boolean): ReturnType<typeof importCommand> => importCommand(join(root, "data"), null, [OWNER, file, ...args], null, on);
      assert.equal((await run(["--together"], false)).ok, false);
      const plain = await run([], true);
      assert.ok(!plain.ok && plain.text.includes("--together"), plain.text);
      if (sync) assert.equal((await run(["--together"], true)).ok, true);
    } finally {
      remove();
    }
  }
});

test("a memory that moved in from a laptop's folders goes whole to a computer that joins after", async () => {
  const { root, remove } = tempRoot("sync-b-back");
  const dir = join(root, "laptop");
  const laptop = Store.open({ dir, snapshotsDir: join(root, "snaps") });
  const bodies = ["/work/kiln", "/work/boats", null].map((folder, i) => `Shelf ${String(i)} holds the spare rope${folder === null ? "" : ` for ${folder}`}.`);
  laptop.put({ type: "memory", kind: "fact", body: bodies[0]!, origin: { scope: "/work/kiln" }, meta: { scope: "/work/kiln" } });
  laptop.put({ type: "memory", kind: "fact", body: bodies[1]!, origin: { scope: "/work/boats" } });
  laptop.put({ type: "memory", kind: "fact", body: bodies[2]! });
  laptop.close();
  const reader = Store.open({ dir, observer: true });
  const out = await moveUpExport(reader, { file: join(root, "mine"), version: "0.0.1" });
  reader.close();
  const r = await rig(root, { moveIn: true, sync: true });
  try {
    const c = await connect(r, { email: OWNER });
    const sent = await c.browser.go("/account/import", { method: "POST", headers: { origin: r.origin, "content-type": "application/octet-stream", "x-csrf-token": csrfOf(await page(c)) }, body: new Uint8Array(readFileSync(out.file)) });
    assert.equal(sent.status, 200, await sent.text());
    const desk = await computer(r, "cmp_desk", { email: OWNER });
    const read = await desk.ask("read", { after: 0 });
    for (const body of bodies) assert.ok(read.text.includes(body), body);
    const { storeId } = r.app.accounts.person(r.app.accounts.personByIdentity("email", OWNER)!)!;
    assert.equal(await r.app.tenants.withTenant(storeId!, {}, async (_t, server) => server.counterpart.store.syncRead((t) => t.get("log.left"))), undefined, "nothing stayed behind");
  } finally {
    await r.close();
    remove();
  }
});

test("the page's script asks before it puts two together, and sends the choice only from that button", () => {
  interface Fake {
    hidden: boolean;
    disabled: boolean;
    textContent: string;
    files: unknown[];
    on: Record<string, (e: unknown) => void>;
    addEventListener: (name: string, f: (e: unknown) => void) => void;
    getAttribute: () => string;
    querySelector: (q: string) => Fake;
  }
  const el = (): Fake => {
    const e: Fake = { hidden: true, disabled: false, textContent: "", files: [], on: {}, addEventListener: (n, f) => void (e.on[n] = f), getAttribute: () => "token", querySelector: (q) => (q === "button" ? submit : input) };
    return e;
  };
  const [form, submit, input, said, together, noscript] = [el(), el(), el(), el(), el(), el()] as const;
  const ids: Record<string, Fake> = { "cp-move-in": form, "cp-move-in-said": said, "cp-move-in-together": together, "cp-move-in-noscript": noscript };
  const sent: { headers: Record<string, string>; onload: () => void; responseText: string }[] = [];
  class Xhr {
    headers: Record<string, string> = {};
    upload = {};
    responseText = "";
    onload = (): void => undefined;
    open(): void {}
    setRequestHeader(k: string, v: string): void {
      this.headers[k] = v;
    }
    send(): void {
      sent.push(this);
    }
  }
  new Function("document", "XMLHttpRequest", MOVE_IN_SCRIPT)({ getElementById: (id: string) => ids[id] ?? null }, Xhr);
  const answer = (said: object): void => {
    sent.at(-1)!.responseText = JSON.stringify(said);
    sent.at(-1)!.onload();
  };
  const press = (): void => form.on["submit"]!({ preventDefault: () => undefined });
  input.files = [{}];
  press();
  assert.equal(sent[0]!.headers["X-Put-Together"], undefined);
  answer({ ok: false, words: "It asks.", why: "choose-together" });
  assert.deepEqual([said.textContent, together.hidden, submit.disabled], ["It asks.", false, false]);
  input.on["change"]!({});
  assert.equal(together.hidden, true, "another file, another question");
  press();
  answer({ ok: false, words: "It asks.", why: "choose-together" });
  together.on["click"]!({});
  assert.equal(together.hidden, true);
  assert.equal(sent.at(-1)!.headers["X-Put-Together"], "1");
  answer({ ok: true, words: "Done." });
  assert.deepEqual([said.textContent, together.hidden], ["Done.", true]);
  press();
  answer({ ok: false, words: "Too big." });
  assert.equal(together.hidden, true);
});

test("the page says what came of it and offers a way back, once; only its own form works", async () => {
  const { root, remove } = tempRoot("sync-b-back");
  const { r, c, kept, words } = await merged(root);
  try {
    assert.match(words, /^Your two memories are one now/);
    assert.ok((await recall(r, c)).includes("points the wrong way"));
    const form = formFields(await page(c), "/account/import/undo")!;
    assert.ok(form !== null);
    assert.equal((await c.browser.form("/account/import/undo", { csrf: "nope" })).status, 403);
    // A page still open from when this browser was somebody else's undoes nothing of theirs.
    await switchTo(r, c.browser, "ann@example.com");
    const ofAnn = csrfOf(await page(c));
    await switchTo(r, c.browser, OWNER);
    assert.equal((await c.browser.form("/account/import/undo", { csrf: ofAnn })).status, 403);
    assert.ok(existsSync(kept));
    const undone = await c.browser.form("/account/import/undo", form);
    assert.equal(undone.status, 200);
    assert.match(await undone.text(), /back as it was before the two were put together/);
    assert.ok(!(await recall(r, c)).includes("points the wrong way"));
    assert.ok(!(await page(c)).includes(MOVE_IN_UNDO_WORDS.button));
    assert.equal((await c.browser.form("/account/import/undo", form)).status, 409);
  } finally {
    await r.close();
    remove();
  }
});

test("the first computer to sync leaves the same way back, open once that computer is disconnected", async () => {
  const { root, remove } = tempRoot("sync-b-back");
  const r = await rig(root, { moveIn: true, sync: true });
  try {
    const c = await connect(r, { email: OWNER });
    await firstCall(r, c);
    const laptop = await computer(r, "cmp_laptop", { browser: c.browser });
    // Told to the laptop long before the two met. What is said after that, on either, an undo keeps.
    assert.equal((await laptop.append(save("mem_vane", "The weather vane on the barn points the wrong way.", { at: Date.now() - 24 * HOUR }))).status, 200);
    assert.ok((await recall(r, c)).includes("points the wrong way"));
    const held = await page(c);
    assert.ok(held.includes(MOVE_IN_UNDO_WORDS.syncing) && !held.includes(MOVE_IN_UNDO_WORDS.button));
    const [row] = await r.app.oauth.connections.computers(r.app.accounts.personByIdentity("email", OWNER)!);
    await c.browser.form("/account/disconnect", { csrf: csrfOf(held), id: row!.id });
    const undone = await c.browser.form("/account/import/undo", formFields(await page(c), "/account/import/undo")!);
    assert.equal(undone.status, 200, await undone.clone().text());
    assert.ok(!(await recall(r, c)).includes("points the wrong way"));
    const own = JSON.stringify(await tool(`${r.origin}/mcp`, "recall", { question: "walk by the river" }, bearer(c.access)));
    assert.ok(own.includes("before breakfast"), "what was said online is still there");
  } finally {
    await r.close();
    remove();
  }
});

for (const copy of ["whole", "damaged"] as const) test(`an erase that came from a computer doesn't leave its words in the copy (${copy}): the way back goes with them`, async () => {
  const { root, remove } = tempRoot("sync-b-back");
  const r = await rig(root, { moveIn: true, sync: true });
  try {
    const c = await connect(r, { email: OWNER });
    await firstCall(r, c);
    const laptop = await computer(r, "cmp_laptop", { browser: c.browser });
    const { storeId } = r.app.accounts.person(r.app.accounts.personByIdentity("email", OWNER)!)!;
    const kept = join(tenantDir(r.app.tenants.root, storeId!), BEFORE_MERGE);
    const erase = async (id: string): Promise<void> => {
      // Deleted there long before the two met, and due now.
      const heldAt = Date.now() - 23.9 * HOUR;
      assert.equal((await laptop.append(hold(id, heldAt), action("erase", { id, heldAt }))).status, 200);
      await r.app.finishDueHolds();
    };
    await laptop.append(save("mem_vane", "The weather vane on the barn points the wrong way."));
    if (copy === "damaged") writeFileSync(join(kept, DATABASE_FILE), "not a database any more");
    await erase("mem_vane");
    // Nobody can say what a damaged one holds.
    assert.equal(existsSync(kept), copy === "whole", "it never held that one");
    if (copy === "damaged") return;
    const entries = (await laptop.ask("read", { after: 0 })).body.entries as { action: { words: string[] } }[];
    const river = entries.find((e) => JSON.stringify(e).includes("walk by the river"))!.action.words[0]!;
    await erase(river);
    assert.ok(!existsSync(kept));
  } finally {
    await r.close();
    remove();
  }
});

test("a computer cut off by a delete of the account, since undone, doesn't bar the way back", async () => {
  const { root, remove } = tempRoot("sync-b-back");
  const r = await rig(root, { moveIn: true, sync: true });
  try {
    const c = await connect(r, { email: OWNER });
    await firstCall(r, c);
    await computer(r, "cmp_laptop", { browser: c.browser });
    const personId = r.app.accounts.personByIdentity("email", OWNER)!;
    await r.app.scheduleDelete(personId);
    assert.ok(r.app.keepAccount(personId));
    const again = await connect(r, { email: OWNER });
    const undone = await again.browser.form("/account/import/undo", formFields(await page(again), "/account/import/undo")!);
    assert.equal(undone.status, 200, await undone.text());
  } finally {
    await r.close();
    remove();
  }
});

test("an online memory nobody has used yet needs no way back", async () => {
  const { root, remove } = tempRoot("sync-b-back");
  const r = await rig(root, { moveIn: true, sync: true });
  try {
    const laptop = await computer(r, "cmp_laptop", { email: OWNER });
    await laptop.append(save("mem_vane", "The weather vane on the barn points the wrong way."));
    assert.ok(!(await (await laptop.signedIn.browser.go("/account")).text()).includes("were put together. Until"));
  } finally {
    await r.close();
    remove();
  }
});

test("the operator can do it with the server stopped; and a copy past its day goes, with move-ins switched off too", async () => {
  const { root, remove } = tempRoot("sync-b-back");
  const { r, kept } = await merged(root);
  try {
    await r.close();
    const info = readFileSync(join(kept, "merge.json"), "utf8");
    const done = await importCommand(join(root, "data"), null, [OWNER, "--undo"], null);
    assert.ok(done.ok, done.text);
    assert.ok(!existsSync(kept));
    const again = await importCommand(join(root, "data"), null, [OWNER, "--undo"], null);
    assert.equal(again.ok, false);
    assert.match(again.text, /no copy from before/);

    const two = tempRoot("sync-b-sweep");
    const second = await merged(two.root);
    await second.r.close();
    writeFileSync(join(second.kept, "merge.json"), JSON.stringify({ ...(JSON.parse(info) as object), until: Date.now() - 1 }));
    const later = await rig(two.root);
    try {
      assert.ok(existsSync(second.kept));
      await later.app.start();
      assert.ok(!existsSync(second.kept));
    } finally {
      await later.close();
      two.remove();
    }
  } finally {
    remove();
  }
});
