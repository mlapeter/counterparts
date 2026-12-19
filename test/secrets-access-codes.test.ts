/**
 * REDACT2 — a door, lock, gate, alarm, keypad, garage or backup code given WITH its
 * digits is a credential (ROADMAP decision, 2026-12-19).
 *
 * SX1 already took "the door code is 4821". A backlog walk found access codes kept with
 * their digits in shapes it missed: a backup code, digits in two groups ("7731-22"), a
 * leading `#`, and the code said before its name. This widens the `password` family for
 * those, and only those: area codes, zip codes, error codes, promo codes, phone numbers,
 * dates and plain numbers stay as written (the credentials-only rule: contact details and numbers are not
 * credentials).
 *
 * The unit tables run the pure function; the last block goes through `remember` on the
 * real MCP door and searches every byte of a fresh temp store. Hermetic.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { openServer } from "../src/adapters/mcp/index.js";
import type { McpServer } from "../src/adapters/mcp/index.js";
import type { SpawnPlan } from "../src/adapters/spawn.js";
import { redactSecrets, scanSecrets } from "../src/core/encode/secrets.js";

/** Each sentence, and the value that must not survive it. */
const MUST_REDACT: readonly (readonly [string, string])[] = [
  // Each kind of code.
  ["door code 4821", "4821"],
  ["the gate code is 5930", "5930"],
  ["alarm code 0000", "0000"],
  ["lock code is 1234", "1234"],
  ["the keypad code is 7712#", "7712"],
  ["garage code: 6048", "6048"],
  ["backup code: 7731-22", "7731-22"],
  ["property backup code is 88213", "88213"],
  ["the lockbox code is 3390", "3390"],
  ["Back-up code 4410", "4410"],
  // Digits with separators, `#` before or after.
  ["gate code is #1234", "1234"],
  ["the alarm code was 1-2-3-4", "1-2-3-4"],
  ["garage code: 55-21-09", "55-21-09"],
  // SX1's grouped PIN code, unchanged.
  ["pin code is 12-34-56", "12-34-56"],
  ["door code: *2580#", "2580"],
  // "code is", "code:", a dash, a clause between, quoted.
  ["Door Code: 12345", "12345"],
  ["door code - 4821", "4821"],
  ["the door code for unit 3 is 6512", "6512"],
  ['the gate code is "9047"', "9047"],
  ["the door code 4821 works for every unit", "4821"],
  // Several backup codes at once: every one of them.
  ["backup codes: 1234 5678 9012", "5678"],
  ["backup codes: 1234 5678 9012", "9012"],
  // "are" / "were", comma lists, one code a line, bullets and numbered lines (review of #1054).
  ["my backup codes are 1234-5678 2345-6789", "2345-6789"],
  ["the backup codes were 1234 5678", "5678"],
  ["backup codes: 1234, 5678, 9012", "5678"],
  ["backup codes: 1234, 5678, 9012", "9012"],
  ["backup codes: 1234, 5678 and 9012.", "9012"],
  ["backup codes:\n1234 5678\n9012 3456\nThat's all.", "3456"],
  ["backup codes:\n1234 5678\n9012 3456\nThat's all.", "1234"],
  ["backup codes:\n- 12345678\n- 23456789\n- 34567890", "34567890"],
  ["backup codes:\n- 12345678\n- 23456789\n- 34567890", "23456789"],
  ["Backup codes\n1. 1234-5678\n2. 2345-6789", "2345-6789"],
  // A four-digit code that reads as a year after a code word is still a code (as SX1 took "1975").
  ["backup code 2026", "2026"],
  // The code before its name.
  ["4821 is the door code", "4821"],
  ["#7731 was our gate code", "7731"],
  ["7731-22 is the property backup code", "7731-22"],
  ["4821 is the door code.", "4821"],
  ["4821 is the door code for unit 3", "4821"],
];

/** Text that must come out exactly as it went in. */
const MUST_KEEP: readonly string[] = [
  // No access phrase: codes that are not keys.
  "area code 406",
  "my area code is 406",
  "zip code 59801",
  "the zip code is 59801",
  "the code review took 3 days",
  "error code 500",
  "the error code is 5003",
  "promo code SAVE20",
  "status code 404",
  "PR #1021",
  "code 3 of the plan",
  "code 4821 for the front door",
  // Dates, phone numbers, plain numbers.
  "2026-12-19",
  "call 406-555-1212",
  "we moved in on 12/19/2026 and paid 1450 for the month",
  "room 4821 is booked",
  // An access phrase, but no code after it.
  "door code changes on 12/20",
  "gate code: call 406-555-1212 for it",
  "backup code review in 2 weeks",
  "the door code changed 3 times",
  "the door code PR #1021 is merged",
  "door code reset in 2025 rollout",
  "the door code is on the fridge",
  "the backup code is in the safe",
  "3 is the gate code count",
  // SX1's other code words keep SX1's own shape: a regulation number, a year said first.
  "building code 1926.501",
  "building code 1926-501",
  "2018 is the building code we follow",
  // Dates and year ranges after a code word are dates.
  "door code 2026-12-19",
  "the door code changed 2026-12-19",
  "door code 12-19-2026",
  "backup code 2024-2025",
  "door code 2024-25",
  "2026-12-19 is the door code day",
  // The code word said first must end its clause: these name a room and a PR.
  "Room 1204 is the door code room",
  "1054 is the backup code PR",
  // "are" is for codes only.
  "the passwords are hunter22",
  "the door codes are on the fridge",
  // The run stops at a line that is more than codes.
  // A dotted number is not a keypad code.
  "keypad code 55.21.09 in the manual",
  // A letters-only "code" after an access word is not digits.
  "the door code is SAVE20",
];

describe("REDACT2: access codes with their digits are credentials", () => {
  for (const [text, value] of MUST_REDACT) {
    test(`redacts: ${text}`, () => {
      const out = redactSecrets(text);
      expect(out).not.toContain(value);
      expect(out).toContain("[REDACTED:password]");
      // Telemetry: family and count, never the value.
      expect(JSON.stringify(scanSecrets(text).findings)).not.toContain(value);
    });
  }

  // A singular code takes one code; a list's run stops at numbers that are the sentence's (delta review of #1054).
  const ONE_CODE_ONLY: readonly string[] = [
    "door code 4821, 1500 people came",
    "the gate code is 4821 and 2 kids",
    "the gate code is 4821 and 2000 kids came",
    "door code: 1234\n1. call mom\n2. buy 2000 nails",
    "door code: 1234\n2024\n2025\nnotes",
    "door code: 1234\n1500\n1600\nmore text",
    "door code 4821 and 1500 people",
    "door code 4821 or 2000 bucks",
    "door code 4821 & 2000",
    "door code 4821, 1999, 2000 were the years",
    "door code 4821\n- 1500 nails\n- 2000 screws",
    "door code 4821\n1. 1500\n2. 2000",
    "| door code | 4821 |\n| 1500 | 2000 |",
    "door code 4821\n| 1500 | 2000 |",
    "door code 4821\n\n1500 people came",
    "door code is 4821\n555-1234\n406-555-1212",
    "door code 4821, 2024-2025 season",
    "door code 4821 on 2026-12-19",
    "door code 4821; 1500 total",
    "door code 4821. 1500 came",
    "door code 4821\n12:30 lunch",
    "door code 4821\n$1500",
    "door code 4821, 15:00 checkin",
    "door code 4821 or 5512",
    // Plural, but the numbers after are the sentence's: a word after, a year at the end, another shape, a phone.
    "backup codes 4821, 1500 people came",
    "backup codes: 4821, 1999, 2000 were the years",
    "backup codes:\n4821\n2024\n2025\nnotes",
    "backup codes: 4821 2024",
    "backup codes:\n4821-5678\n555-1234",
    "backup codes are 4821\n1. 15\n",
    "backup codes:\n4821\nThen we went home",
  ];
  for (const text of ONE_CODE_ONLY) {
    test(`takes the one code and keeps the rest: ${JSON.stringify(text)}`, () => {
      const code = /4821(?:-5678)?|1234/.exec(text)![0];
      expect(redactSecrets(text)).toBe(text.replace(code, "[REDACTED:password]"));
    });
  }

  test("a list of backup codes is taken whole, years inside it included", () => {
    const codes = Array.from({ length: 35 }, (_, i) => String(1000 + i * 241)).join(" ");
    expect(redactSecrets(`backup codes: ${codes} 1999 2020 4545`)).toBe("backup codes: [REDACTED:password]");
    expect(redactSecrets("door codes 4821 & 5512")).toBe("door codes [REDACTED:password]");
    expect(redactSecrets("backup codes: 1234; 5678")).toBe("backup codes: [REDACTED:password]");
  });

  test("a run of codes stops where the codes do", () => {
    expect(redactSecrets("backup codes:\n1234 5678\n9012 3456\nThat's all.")).toBe("backup codes:\n[REDACTED:password]\nThat's all.");
    expect(redactSecrets("door code 4821\n2025 plans: more units")).toBe("door code [REDACTED:password]\n2025 plans: more units");
    expect(redactSecrets("door code 4821, 15 guests coming")).toBe("door code [REDACTED:password], 15 guests coming");
  });

  test("the sentence stays, the digits go", () => {
    expect(redactSecrets("the gate code is #1234, ask Sam for the key")).toBe("the gate code is [REDACTED:password], ask Sam for the key");
    expect(redactSecrets("4821 is the door code")).toBe("[REDACTED:password] is the door code");
  });

  for (const text of MUST_KEEP) {
    test(`keeps: ${text}`, () => {
      expect(redactSecrets(text)).toBe(text);
      expect(scanSecrets(text).fired).toBe(false);
    });
  }
});

// ── The real write path ──────────────────────────────────────────────────

const SCOPE = "/scope/redact2";
let root: string;
let dir: string;
const closers: (() => unknown)[] = [];

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "counterparts-redact2-")));
  dir = join(root, "store");
});

afterEach(() => {
  for (const c of closers.splice(0).reverse()) {
    try {
      c();
    } catch {
      /* already closed */
    }
  }
  rmSync(root, { recursive: true, force: true });
});

function filesHolding(at: string, needle: string): string[] {
  const out: string[] = [];
  const bytes = Buffer.from(needle, "utf8");
  const walk = (d: string): void => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (readFileSync(p).includes(bytes)) out.push(p);
    }
  };
  if (existsSync(at)) walk(at);
  return out;
}

function server(): McpServer {
  const s = openServer({
    dir,
    scope: SCOPE,
    env: {},
    manifestVersion: () => null,
    lifecycle: { spawner: (_plan: SpawnPlan) => ({ pid: 4242 }) },
  });
  closers.push(() => s.counterpart.close());
  return s;
}

async function call(s: McpServer, name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const res = await s.handle({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } });
  const result = (res as { result?: { structuredContent?: Record<string, unknown> } } | null)?.result;
  return result?.structuredContent ?? {};
}

describe("REDACT2 through remember (the MCP door)", () => {
  test("a memory of a property's codes keeps the sentence and loses every code", async () => {
    const s = server();
    const out = await call(s, "remember", {
      text:
        "Check-in notes for the lake cabin: the backup code is 7731-22 if the keypad dies, " +
        "the gate code is #90417, and 58203 is the garage code. The area code there is 406 " +
        "and the zip code is 59801; the code review for the booking site took 3 days.",
    });
    expect(out["stored"]).toBe(true);
    s.counterpart.close();
    closers.length = 0;

    // In context: five digits alone could turn up inside an id or a timestamp.
    for (const needle of ["7731-22", "#90417", "58203 is the garage", "backup code is 7731"]) {
      expect(filesHolding(dir, needle)).toEqual([]);
    }
    // The contact details and plain numbers are kept as written (credentials only).
    expect(filesHolding(dir, "area code there is 406").length).toBeGreaterThan(0);
    expect(filesHolding(dir, "zip code is 59801").length).toBeGreaterThan(0);
    expect(filesHolding(dir, "the backup code is [REDACTED:password] if the keypad dies").length).toBeGreaterThan(0);
  });
});
