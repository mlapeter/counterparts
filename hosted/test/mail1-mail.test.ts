/**
 * MAIL1: `main.ts mail` as a process on a throwaway data root seeded through a real `createApp`: sign-ups by emailed
 * link, the welcome and nudge claimed through `Accounts`, a one-off batch audited `mail.note.nudge8` (as the operator
 * script does), a failed send, a real OAuth connect, a real opt-out, a delete, our own accounts. Then: the rows, the
 * masking (no full address, no id), the opt-out and connected columns, the per-kind counts, and that nothing changes.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { after, before, describe, test } from "node:test";

import { scriptArgs } from "../../src/adapters/runtime.js";
import { foldWal, openDb } from "../../src/core/store/db.js";
import { localDay, maskEmail, pairFailures } from "../src/mail.js";
import { MAIN, tempRoot } from "./helpers.js";
import { CLAUDE_CODE_CIMD, CLAUDE_CODE_CIMD_URL, connect, rig } from "./oauth-rig.js";

let tmp: { root: string; remove: () => void };
let data: string;
const secrets: string[] = [];
const today = localDay(Date.now());

function settle(path: string): void {
  const db = openDb(path);
  foldWal(db);
  db.close();
  for (const f of [`${path}-wal`, `${path}-shm`]) rmSync(f, { force: true });
}

function everything(root: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else out[relative(root, p)] = createHash("sha256").update(readFileSync(p)).digest("hex") + String(statSync(p).mtimeMs);
    }
  };
  walk(root);
  return out;
}

function mail(args: string[] = [], dataRoot: string = data): { status: number | null; stdout: string; stderr: string } {
  const env = { PATH: process.env["PATH"] ?? "/usr/bin:/bin", HOME: tmp.root, COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1", HOSTED_DATA_ROOT: dataRoot, PUBLIC_ORIGIN: "https://app.counterparts.ai", TZ: process.env["TZ"] ?? "UTC" };
  return spawnSync(process.execPath, [...scriptArgs(MAIN), "mail", ...args], { env, encoding: "utf8", timeout: 60_000 });
}

const line = (out: string, who: string): string => out.split("\n").find((l) => l.trim().startsWith(who)) ?? "";

describe("MAIL1: main.ts mail on a volume seeded through createApp", () => {
  before(async () => {
    tmp = tempRoot("mail1");
    data = join(tmp.root, "data");
    const r = await rig(tmp.root, { onboardingMail: true, cookieKeys: ["a".repeat(40)] });
    r.cimd.set(CLAUDE_CODE_CIMD_URL, CLAUDE_CODE_CIMD);
    const accounts = r.app.accounts;
    const up = (email: string): string => {
      const link = accounts.requestLink({ email, inviteCode: accounts.createInvite().code, timeZone: "America/Denver", browser: "mail1" });
      assert.ok(link.send);
      const used = accounts.useLink({ token: link.token, browser: "mail1" });
      assert.ok(used.ok && used.created);
      secrets.push(email, used.personId);
      return used.personId;
    };
    try {
      // ann: welcome, the one-off batch, and the nudge; never connected.
      const ann = up("ann@example.com");
      assert.equal(accounts.claimWelcome(ann), true);
      accounts.audit(ann, null, "mail.note.nudge8", null);
      accounts.audit(ann, null, "mail.nudge", null); // the claim, audited before the send
      accounts.audit(ann, null, "mail.nudge.failed", null); // then the failure, as onboarding.ts writes it
      // bo: welcome; connected by a real OAuth grant; opted out through the real door.
      const bo = up("bo@example.com");
      assert.equal(accounts.claimWelcome(bo), true);
      const c = await connect(r, { clientId: CLAUDE_CODE_CIMD_URL, redirectUri: "http://127.0.0.1/callback", email: "bo@example.com", invite: "" });
      assert.ok(c.access.length > 0);
      assert.equal(accounts.unsubscribe("bo@example.com", bo), true);
      // cy: no mail at all.
      up("cy@example.com");
      // dee: welcomed, then deleted: no address left, listed by id prefix.
      const dee = up("dee@example.com");
      assert.equal(accounts.claimWelcome(dee), true);
      await r.app.deleteAccount(dee);
      // ours: left out unless --include-ours.
      const ours = up("etienne@counterparts.ai");
      accounts.audit(ours, null, "mail.note.nudge8", null);
      // a mail no account owns.
      accounts.audit(null, null, "mail.failed", null);
    } finally {
      await r.close();
    }
    settle(join(data, "control", "accounts.sqlite"));
    settle(join(data, "control", "oauth.sqlite"));
  });
  after(() => tmp.remove());

  test("one row per account: masked, connected, opted out, every mail kind and day; counts by kind; nothing changes", () => {
    const before = everything(data);
    const out = mail();
    assert.equal(out.status, 0, out.stderr);
    const text = out.stdout;
    if (process.env["MAIL1_SHOW"] === "1") console.log(text);

    assert.match(text, /^excluded: 1 \(our own, test and reviewer accounts; built-in patterns only/m);
    assert.match(text, /^listed: 4; deleted accounts with no mail on record, not listed: 0/m);
    const ann = line(text, "a***@example.com");
    assert.match(ann, new RegExp(`${today}\\s+no\\s+no\\s+welcome ${today}, note.nudge8 ${today}, nudge \\(failed\\) ${today}$`));
    const bo = line(text, "b***@example.com");
    assert.match(bo, new RegExp(`${today}\\s+yes\\s+yes\\s+welcome ${today}$`));
    assert.match(line(text, "c***@example.com"), /no\s+no\s+none$/);
    assert.ok(text.includes("(deleted)"));

    assert.ok(!text.includes("mail.nudge "), "the claim row of a failed send is not counted as sent");
    const kinds = Object.fromEntries([...text.matchAll(/^ {2}(mail\.\S+)\s+(\d+)/gm)].map((m) => [m[1], Number(m[2])]));
    assert.deepEqual(kinds, { "mail.failed": 1, "mail.nudge.failed": 1, "mail.note.nudge8": 1, "mail.unsubscribed": 1, "mail.welcome": 3 });
    assert.match(text, /mail\.failed\s+1\s+\(no listed account\)/);

    assert.ok(!/[a-z0-9]@/i.test(text.replace(/\*\*\*@/g, "")), text);
    for (const s of secrets) assert.ok(!text.includes(s), `the output carries ${s.slice(0, 6)}`);
    assert.deepEqual(everything(data), before);
  });

  test("--include-ours lists everyone; a bad flag and a missing database are refused in fixed words", () => {
    const all = mail(["--include-ours"]);
    assert.equal(all.status, 0, all.stderr);
    assert.match(all.stdout, /^excluded: none /m);
    assert.match(all.stdout, /^listed: 5; /m);
    assert.match(all.stdout, /e\*\*\*@counterparts\.ai/);
    assert.equal(mail(["--everyone"]).status, 1);
    assert.match(mail(["--everyone"]).stderr, /usage: mail \[--include-ours\]/);
    const none = mail([], join(tmp.root, "empty"));
    assert.equal(none.status, 1);
    assert.match(none.stderr, /mail: there is no control\/accounts\.sqlite on this volume/);
  });

  test("beside a running server: -wal and -shm present, a writer connection open; reads the same, changes nothing", () => {
    const writer = openDb(join(data, "control", "accounts.sqlite"));
    try {
      writer.exec("PRAGMA journal_mode = WAL");
      writer.prepare("INSERT INTO audit (at, person_id, store_id, action, detail) VALUES (?, NULL, NULL, 'mail.failed', NULL)").run(Date.now());
      assert.ok(existsSync(join(data, "control", "accounts.sqlite-wal")), "the live-shaped -wal is there");
      assert.ok(existsSync(join(data, "control", "accounts.sqlite-shm")));
      // The -shm is SQLite's shared wal-index: any reader updates it, by design. The database and its -wal must not move.
      const stable = (): Record<string, string> => Object.fromEntries(Object.entries(everything(data)).filter(([k]) => !k.endsWith("-shm")));
      const before = stable();
      const out = mail();
      assert.equal(out.status, 0, out.stderr);
      assert.match(out.stdout, /^listed: 4; /m);
      assert.match(out.stdout, /mail\.failed\s+2\s+\(no listed account\)/);
      assert.match(line(out.stdout, "b***@example.com"), /yes\s+yes\s+welcome/);
      assert.deepEqual(stable(), before);
    } finally {
      writer.close();
    }
  });

  test("a failure absorbs only an earlier claim: a later send of the same kind stays a send", () => {
    const ev = (action: string, at: number) => ({ action, at });
    assert.deepEqual(pairFailures([ev("mail.nudge.failed", 1), ev("mail.nudge", 2)]), [ev("mail.nudge.failed", 1), ev("mail.nudge", 2)]);
    assert.deepEqual(pairFailures([ev("mail.nudge", 1), ev("mail.nudge.failed", 2), ev("mail.nudge", 3)]), [ev("mail.nudge.failed", 2), ev("mail.nudge", 3)]);
  });

  test("masking never shows more than the first character and the domain", () => {
    assert.equal(maskEmail("mike@example.com"), "m***@example.com");
    assert.equal(maskEmail("nonsense"), "***");
    assert.equal(maskEmail("\u{1F600}x@example.com"), "\u{1F600}***@example.com");
  });
});
