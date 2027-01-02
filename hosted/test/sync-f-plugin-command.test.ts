/**
 * `/counterparts:sync`, as both plugins carry it: every command line its file
 * holds, run from the written plugin the way Claude Code's Bash tool would, on
 * a temp home, against a server of the test's own. Two things stand in: that
 * server's address for app.counterparts.ai, in the built copy alone (the
 * command never names a server), and a script called `open` for the browser.
 * Invented text.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";

import { openServer } from "../../src/adapters/mcp/index.js";
import { SYNC_SERVER } from "../../src/adapters/sync/account.js";
import { readUnanswered, signInPath, unansweredPath, writeUnanswered } from "../../src/adapters/sync/sign-in-file.js";
import { Store } from "../../src/core/store/index.js";
import { Browser, csrfOf, followAllow, rig, signInByLink } from "./oauth-rig.js";
import { useHome } from "./own-home.js";
import type { Rig } from "./oauth-rig.js";

const REPO = join(import.meta.dirname, "../..");
const BUN = process.versions["bun"] !== undefined;
let root: string;
let r: Rig;
before(async () => {
  root = mkdtempSync(join(tmpdir(), "counterparts-sync-f-"));
  r = await rig(join(root, "hosted"), { sync: true });
});
after(async () => {
  await r.close();
  rmSync(root, { recursive: true, force: true });
});

/** What the person does in the page that opened. */
async function press(browser: Browser, email: string, url: string, decision: "allow" | "deny"): Promise<void> {
  let res = await browser.go(url);
  for (let i = 0; i < 12; i += 1) {
    if (res.status === 200) {
      const html = await res.text();
      if (!html.includes("decision")) break;
      res = await followAllow(browser, await browser.form(new URL(res.url).pathname, { csrf: csrfOf(html), decision }));
      continue;
    }
    const at = new URL(res.headers.get("location") ?? "", r.origin);
    if (at.origin !== r.origin) return void (await fetch(at));
    res = at.pathname === "/login" ? await signInByLink(r, browser, email, "", at.searchParams.get("next")!) : await browser.go(at.toString());
  }
  throw new Error(`the browser stopped at ${res.url}: ${String(res.status)}`);
}

/** The plugin, written, with the test's server where Counterparts Online was. */
async function plugin(flavor: "core" | "directory"): Promise<string> {
  const { planBundle, writeBundle } = await import("../../tools/plugin-bundle/build.js");
  const out = join(root, flavor);
  writeBundle(planBundle(REPO, flavor), out);
  let named = 0;
  for (const f of readdirSync(join(out, "src"), { recursive: true }) as string[]) {
    if (!f.endsWith(".js")) continue;
    const file = join(out, "src", f);
    const text = readFileSync(file, "utf8");
    const swapped = text.replaceAll(`SYNC_SERVER = "${SYNC_SERVER}"`, `SYNC_SERVER = "${r.origin}"`);
    if (swapped === text) continue;
    named += 1;
    writeFileSync(file, swapped);
  }
  assert.equal(named, 1, "the address is in one place");
  return out;
}

for (const flavor of ["core", "directory"] as const) {
  test(`${flavor}: on, off and now, each line as commands/sync.md holds it`, { skip: BUN ? false : "the plugins are built with Bun" }, async () => {
    const built = await plugin(flavor);
    const browser = new Browser(r.origin);
    const md = readFileSync(join(built, "commands/sync.md"), "utf8");
    assert.match(md, /^disable-model-invocation: true$/m);
    const lines = [...md.matchAll(/^```\n(.+)\n```$/gm)].map((m) => m[1]!);
    const line = (end: string): string => {
      const found = lines.filter((l) => l.endsWith(end));
      assert.equal(found.length, 1, `${end}: ${lines.join(" | ")}`);
      return found[0]!;
    };
    assert.equal(lines.length, 6);
    for (const l of lines) assert.doesNotMatch(l, /--(server|port|dir)/);
    // Nothing may run unasked but the look.
    assert.match(/^allowed-tools: (.+)$/m.exec(md)![1]!, / sync\)$|" sync\)$/);

    const home = join(root, `home-${flavor}`);
    const bin = join(root, `bin-${flavor}`);
    const opened = join(root, `opened-${flavor}`);
    for (const d of [join(home, "project"), bin]) mkdirSync(d, { recursive: true });
    for (const name of ["open", "xdg-open"]) {
      writeFileSync(join(bin, name), `#!/bin/sh\nprintf '%s\\n' "$1" > "${opened}.part" && mv "${opened}.part" "${opened}"\n`);
      chmodSync(join(bin, name), 0o755);
    }
    const env = { HOME: home, PATH: `${bin}:${dirname(process.execPath)}:/usr/bin:/bin`, COUNTERPARTS_UPDATE_CHECK: "off", COUNTERPARTS_BINARY_DOWNLOAD: "off" };
    const sh = async (command: string, input = "", over: Record<string, string> = {}, decision: "allow" | "deny" = "allow"): Promise<{ code: number; text: string; shownFirst: boolean }> => {
      rmSync(opened, { force: true });
      const p = spawn("sh", ["-c", command.replaceAll("${CLAUDE_PLUGIN_ROOT}", built)], { cwd: join(home, "project"), env: { ...env, ...over }, stdio: ["pipe", "pipe", "pipe"] });
      p.stdin.end(input);
      let text = "";
      for (const s of [p.stdout, p.stderr]) s.on("data", (d: Buffer) => void (text += d.toString()));
      let pressed: Promise<void> | null = null;
      let shownFirst = false;
      const look = setInterval(() => {
        if (pressed !== null || !existsSync(opened)) return;
        const url = readFileSync(opened, "utf8").trim();
        // The address can be read while the command still waits.
        shownFirst = text.includes(`${r.origin}/oauth/authorize?`) && !text.includes(url);
        if (shownFirst) pressed = press(browser, `${flavor}@example.com`, url, decision);
      }, 50);
      const code = await new Promise<number>((done) => p.once("close", (c) => done(c ?? -1)));
      clearInterval(look);
      await pressed;
      return { code, text, shownFirst };
    };

    // The plugin's first session makes the memory, as its own hook does.
    const hooks = JSON.parse(readFileSync(join(built, "hooks/hooks.json"), "utf8")) as { hooks: Record<string, { hooks: { command: string }[] }[]> };
    const wake = await sh(hooks.hooks["SessionStart"]![0]!.hooks[0]!.command, JSON.stringify({ hook_event_name: "SessionStart", session_id: "s1", cwd: join(home, "project"), source: "startup" }), { CLAUDE_PLUGIN_ROOT: built });
    assert.equal(wake.code, 0, wake.text);
    const store = join(home, ".counterparts", "store");
    const server = openServer({ dir: store, session: "sess_f", scope: join(home, "project"), timeZone: "UTC" });
    const id = String((await server.call("remember", { text: `The ${flavor} ladder is behind the shed.` })).structuredContent["id"]);
    server.counterpart.close();

    const look = await sh(line(" sync"));
    assert.equal(look.code, 0, look.text);
    assert.match(look.text, /Sync is off/);
    assert.notEqual((await sh(line(" --now"))).code, 0);
    assert.equal(existsSync(opened), false, "nothing opened, nobody asked");

    const no = await sh(line(" --on"), "", {}, "deny");
    assert.match(no.text, /Not turned on: you said no in the browser\. Nothing was changed\./);

    // Signed in, and nothing more until the person says whose account it is, with the code it was asked with.
    const syncs = (dir = store): boolean => {
      const s = Store.open({ dir, observer: true });
      try {
        return s.syncRead((t) => t.on()) === true || s.syncRead((t) => t.computer()) !== null || existsSync(signInPath(dir));
      } finally {
        s.close();
      }
    };
    const ask = async (): Promise<string> => {
      const said = await sh(line(" --on"));
      assert.equal(said.code, 0, said.text);
      assert.equal(said.shownFirst, true);
      assert.ok(said.text.includes(`You signed in as ${flavor}@example.com.`), said.text);
      assert.match(said.text, /Nothing has been sent yet\./);
      return /`\/counterparts:sync yes (\d{4})`/.exec(said.text)?.[1] ?? assert.fail(said.text);
    };
    const reply = (word: "yes" | "no", code: string): ReturnType<typeof sh> => sh(line(` --${word} CODE`).replace("CODE", code));
    const first = await ask();
    assert.equal(syncs(), false);
    assert.equal(statSync(unansweredPath(store)).mode & 0o777, 0o600);
    const other = first === "1234" ? "4321" : "1234";
    for (const wrong of [other, "", `${first} ${first}`]) {
      assert.notEqual((await reply("yes", wrong)).code, 0);
      assert.equal(syncs(), false);
    }
    // Looking shows the question again, and answers nothing.
    assert.match((await sh(line(" sync"))).text, new RegExp(`sync yes ${first}`));
    const refused = await reply("no", first);
    assert.match(refused.text, /This computer is signed out again, and nothing was sent or changed/);
    assert.equal(existsSync(unansweredPath(store)), false);
    assert.notEqual((await reply("yes", first)).code, 0);
    // One that waited too long is over, whatever is run next.
    const late = await ask();
    const back = useHome(home);
    writeUnanswered(store, { ...readUnanswered(store)!, until: Date.now() - 1 });
    back();
    assert.match((await reply("yes", late)).text, /waited too long/);
    assert.equal(existsSync(unansweredPath(store)), false);
    assert.equal(syncs(), false);

    const on = await reply("yes", await ask());
    assert.equal(on.code, 0, on.text);
    assert.match(on.text, /Sync is on/);
    assert.match(on.text, /counterparts import "/);
    const now = await sh(line(" --now"));
    assert.equal(now.code, 0, now.text);
    const read = Store.open({ dir: store, observer: true });
    assert.notEqual(read.row(id), undefined);
    assert.equal(read.syncRead((t) => t.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM sync_queue WHERE state = 'queued'")?.n), 0);
    read.close();

    const off = await sh(line(" --off"));
    assert.equal(off.code, 0, off.text);
    assert.match(off.text, /Sync is off, and this computer is signed out/);

    // The memory it turns on is the one the hooks use: the configuration's own, never the default beside it.
    const config = join(home, ".counterparts", "claude-code.json");
    const elsewhere = join(home, "elsewhere", "store");
    writeFileSync(config, JSON.stringify({ ...(JSON.parse(readFileSync(config, "utf8")) as object), dataDir: elsewhere }));
    Store.open({ dir: elsewhere }).close();
    const moved = await reply("yes", await ask());
    assert.equal(moved.code, 0, moved.text);
    const isOn = (dir: string): boolean | undefined => {
      const s = Store.open({ dir, observer: true });
      try {
        return s.syncRead((t) => t.on()) ?? undefined;
      } finally {
        s.close();
      }
    };
    assert.deepEqual([isOn(elsewhere), isOn(store)], [true, false]);
  });
}
