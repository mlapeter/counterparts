/**
 * CARD NUMBERS AND SOCIAL SECURITY NUMBERS (2026-12-22): the two families, what
 * they must leave alone, and every local door that writes text.
 *
 * Invented values only: the card networks' published test numbers, and SSNs made
 * up here. The false-alarm rates are MEASURED on a made-up set
 * (`number-corpus.ts`); the ceilings below are those measurements with a little room.
 *
 * The hosted shape of the doors is `hosted/test/card-ssn.test.ts`.
 * Hermetic: a fresh temp dir per test, removed after.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { openAdapter } from "../src/adapters/claude-code/index.js";
import { toHookInput } from "../src/adapters/claude-code/bin/hook.js";
import { EXIT, run } from "../src/adapters/cli/commands.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import { recordSession } from "../src/adapters/sessions.js";
import { Counterpart } from "../src/core/counterpart.js";
import { redactSecrets, scanSecrets } from "../src/core/encode/index.js";
import { redactTitle, redactedTo } from "../src/core/encode/secrets.js";
import { hashText } from "../src/core/store/index.js";
import { REFLECT_TUNABLES } from "../src/core/dream/reflect.js";
import { DREAM_TUNABLES } from "../src/core/dream/tunables.js";
import { FALSE_ALARMS, cardCases, falseAlarmCases, ssnCases } from "./number-corpus.js";

const V = "4111 1111 1111 1111";
const C = "4111111111111111";
const PASS = "tigerlily7x";
const S = "123-45-6789";
const CARD = "[REDACTED:card-number]";
const SSN = "[REDACTED:ssn]";
/** `remember/proposals.ts`'s own, which is not exported; the test below fails if the two part. */
const normalize = (text: string): string => text.trim().replace(/\s+/g, " ").toLowerCase();
const ours = (text: string): boolean => scanSecrets(text).findings.some((f) => f.family === "card-number" || f.family === "ssn");

describe("what goes", () => {
  test("every published test number, in the shapes people write", () => {
    const published = ["4111111111111111", "4242424242424242", "5555555555554444", "5105105105105100", "2223003122003222", "378282246310005", "371449635398431", "6011111111111117", "6011000990139424", "3530111333300000", "3566002020360505", "30569309025904", "38520000023237", "6200000000000005"];
    for (const n of published) {
      expect({ n, out: redactSecrets(`Sam read out ${n} on the phone.`) }).toEqual({ n, out: `Sam read out ${CARD} on the phone.` });
    }
    for (const [text, out] of [
      [`${V} 12/27 123`, `${CARD} 12/27 123`],
      ["4111-1111-1111-1111", CARD],
      ["3782 822463 10005", CARD],
      [`exp 12/27 ${V}`, `exp 12/27 ${CARD}`],
      [`${V} 5555 5555 5555 4444`, `${CARD} ${CARD}`],
      [`${C},5555555555554444`, `${CARD},${CARD}`],
      [`visa${C}`, `visa${CARD}`],
      [`{"cardNumber":"${C}"}`, `{"cardNumber":"${CARD}"}`],
      [`the order: ${V}`, `the order: ${CARD}`],
      [`https://pay.example.com/a?card=${C}&b=2`, `https://pay.example.com/a?card=${CARD}&b=2`],
      ["41111111 11111111 exp 12/27", `${CARD} exp 12/27`],
      // A length or a grouping cards rarely have, with a card word beside it.
      ["my old visa 4222222222222", `my old visa ${CARD}`],
      ["card 41111111 11111111", `card ${CARD}`],
      // In a row of a table, beside its ZIP code, in emphasis, in escaped text, after another card.
      [`${C},123,12/28`, `${CARD},123,12/28`],
      [`${V} 59715 today`, `${CARD} 59715 today`],
      [`card __${V}__ was`, `card __${CARD}__ was`],
      [`{"text":"card number\\n${V}\\n12/28"}`, `{"text":"card number\\n${CARD}\\n12/28"}`],
      [`${C}/5555555555554444`, `${CARD}/${CARD}`],
      ["4111\u20141111\u20141111\u20141111", CARD],
      ["4111  1111  1111  1111", CARD],
      ["4111.1111.1111.1111", CARD],
      ...["charge my business card", "my business card is", "Put it on my business card,"].flatMap((w) => [[`${w} ${V} exp 12/28 cvv 123`, `${w} ${CARD} exp 12/28 cvv 123`], [`${w} ${C}`, `${w} ${CARD}`]] as const),
      ...["card details:", "card info", "the card I use is", "| Card |"].map((w) => [`${w} 4222222222222`, `${w} ${CARD}`] as const),
      [`https://pay.example.com/?number=${C}&exp=1228`, `https://pay.example.com/?number=${CARD}&exp=1228`],
      // The card is what is named, whatever it is for.
      [`credit card for the hotel booking is ${C}`, `credit card for the hotel booking is ${CARD}`],
      [`card for the package is ${V}`, `card for the package is ${CARD}`],
      [`the card over the phone: ${V}`, `the card over the phone: ${CARD}`],
    ] as const) {
      expect({ text, out: redactSecrets(text) }).toEqual({ text, out });
    }
  });

  test("a PIN or code family never takes one group of a card and leaves the rest", () => {
    expect(redactSecrets(`the safe code is ${V}`)).toBe(`the safe code is ${CARD}`);
    expect(redactSecrets(`my pin for the card ${V} is 4821`)).toBe(`my pin for the card ${CARD} is [REDACTED:password]`);
    expect(redactSecrets(`my pin for visa ${C} is 4821`)).toBe(`my pin for visa ${CARD} is [REDACTED:password]`);
  });

  test("an SSN: dashed anywhere; spaced or unbroken only when the words say so", () => {
    for (const [text, out] of [
      [`It's ${S}.`, `It's ${SSN}.`],
      ["Sam wrote her SSN, 123 45 6789, on the form.", `Sam wrote her SSN, ${SSN}, on the form.`],
      ["social security 123 45 6789", `social security ${SSN}`],
      ["Her social is 123 45 6789", `Her social is ${SSN}`],
      ["my SSN is 123456789, again 123456789", `my SSN is ${SSN}, again ${SSN}`],
      ["My wife's social is 123456789", `My wife's social is ${SSN}`],
      ["123456789 is her social security number", `${SSN} is her social security number`],
      ["social security number:\n123456789", `social security number:\n${SSN}`],
      ["SSNs: 123456789, 234567890", `SSNs: ${SSN}, ${SSN}`],
      ["ssn 123-456789", `ssn ${SSN}`],
      // The nearer label wins, and "on file" is not one.
      [`Policy holder's SSN: ${S}`, `Policy holder's SSN: ${SSN}`],
      [`the SSN for the policy is ${S}`, `the SSN for the policy is ${SSN}`],
      ...["my Social Security account number is", "Social Security claim number", "my social security file:", "for the marriage license:", "his W-2 file for the lodge:", "for my loan:", "background check for the job:", "in case they ask:"].map((w) => [`${w} ${S}`, `${w} ${SSN}`] as const),
      [`on file: ${S}`, `on file: ${SSN}`],
      [`5 \u2014 ${S}`, `5 \u2014 ${SSN}`],
      [`Sam Lee,${S},555 Lake Rd`, `Sam Lee,${SSN},555 Lake Rd`],
      ["my SS# 123456789", `my SS# ${SSN}`],
      ["SS number is 123 45 6789", `SS number is ${SSN}`],
      ['{"socialSecurityNumber":"123456789"}', `{"socialSecurityNumber":"${SSN}"}`],
      ["SSN is **123456789**", `SSN is **${SSN}**`],
      ["your SSN? 123456789", `your SSN? ${SSN}`],
      ["SSNs 123 45 6789 and 234 56 7890", `SSNs ${SSN} and ${SSN}`],
    ] as const) {
      expect({ text, out: redactSecrets(text) }).toEqual({ text, out });
    }
  });

  test("measured: none of 3,000 cards and 4,000 SSNs is missed, whole or in part", () => {
    for (const c of [...cardCases(3000), ...ssnCases(2000, true), ...ssnCases(2000, false)]) {
      const out = redactSecrets(c.text);
      if (out.includes(c.value) || /\d{5}|\d{4}[ -]\d{4}/.test(out)) throw new Error(`missed: ${c.text} -> ${out}`);
    }
  });

  test("a long line of cards goes whole; a long table of short numbers stays", () => {
    expect(redactSecrets(Array(30).fill(C).join(" "))).toBe(Array(30).fill(CARD).join(" "));
    const table = Array.from({ length: 80 }, (_, i) => String(4000 + i * 37)).join(" ");
    expect(redactSecrets(table)).toBe(table);
  });

  test("a second pass finds nothing", () => {
    const once = redactSecrets(`${V}, ${C} and SSN ${S}`);
    expect(scanSecrets(once)).toMatchObject({ redacted: once, fired: false });
  });
});

describe("what stays", () => {
  test("word for word", () => {
    for (const text of [
      // Its own label, whatever stands between; a card nobody pays with; a link's key or path; a barcode in a row that takes Visa.
      ...["Policy", "Case", "Permit number", "claim", "Reservation", "docket", "Lot", "Account no.", "licence #", "loan number", "Member", "the roof claim number with the insurer is"].map((w) => `${w} 123-45-6789`),
      "123-45-6789 is the claim number",
      "On the business card: 435 289 4391 938 925 8900", `my loyalty card number is ${C}`, "| 4222222222222 | 12.99 | Visa |", "Birthday card, 4222222222222, 3 in stock",
      `https://parts.example.com/p?item=${C}`, `the card is at https://parts.example.com/c/${C}`, `https://parts.example.com/cards/${C}/edit`,
      "000-12-3456", "666-12-3456", "912-34-5678", "123-00-4567", "123-45-0000", "SSN 912345678",
      "Ticket 123456789", "Sam wrote 123 45 6789 on the form.", "scores of 123 45 6789 this week", "a social media post, 123456789", "call 1-123-45-6789", "123-45-6789-01", "part number 123-45-6789",
      "021000021 is the social security office's routing number",
      "4111 1111 1111 1112", "4111 1111 1111 1111 1111 1111", `${C}n`, `abc${C}`, `mem_${C}`, `0.${C}`, "/orders/4111111111111111/edit",
      `tracking ${V}`, `order # ${V}`, `Order ${C} shipped`, `${C} is my tracking number`, `IMEISV ${C}`,
      `the tracking number for the card package is ${C}`, `card for order number ${C}`, `user__${C}`, `id_${C}_x`, "4111.1111.1111.1112", `1.${"4111.1111.1111.1111"}`, "192.168.1000.1000", "Sizes 123  45  6789", "the class number is 123456789",
      "9400 1111 1111 1111 1111 11", "1Z 411 111 11 1111 1111", "DE89 3704 0044 0532 0130 00",
    ]) {
      expect({ text, out: redactSecrets(text) }).toEqual({ text, out: text });
    }
  });

  // The kinds that can be cut, with the ceiling (per cent) named by its words, and bare.
  const CEILING: Record<string, readonly [number, number]> = {
    "order number": [0, 0.6],
    "FedEx tracking": [0, 0.3],
    "other carrier, 16 digits": [0, 4],
    "invoice number": [0, 1],
    IMEISV: [0, 8],
    "chat message id": [0, 0.3],
    // Four readings in a row look exactly like a printed card; three in a hundred also pass Luhn.
    "four 4-digit numbers": [4.5, 4.5],
    // A bare 3-2-4 IS the shape of an SSN; only its label saves it.
    "part number 3-2-4": [0, 100],
    "random 13 to 19 digits": [1, 1],
    "random 16 digits": [4, 4],
  };
  test("measured on 60,000 sentences: every other kind of number is never cut", () => {
    for (const kind of FALSE_ALARMS) {
      for (const [i, bare] of [false, true].entries()) {
        const cut = falseAlarmCases(kind, 1000, bare).filter(ours);
        const ceiling = (CEILING[kind.name] ?? [0, 0])[i]!;
        if (cut.length / 10 > ceiling) throw new Error(`${kind.name}${bare ? " (bare)" : ""}: ${String(cut.length)} of 1000 cut, e.g. ${cut[0]!}`);
      }
    }
  }, 30_000);

  test("the scan stays linear on digit-rich text", () => {
    for (const unit of ["1 ", "12-", "4111 ", "4", "123-45-6789 ", "ssn 1 "]) {
      const time = (kb: number): number => {
        const text = unit.repeat(Math.ceil((kb * 1024) / unit.length));
        const t0 = performance.now();
        scanSecrets(text);
        return performance.now() - t0;
      };
      time(16);
      expect(time(256)).toBeLessThan(5000); // quadratic would be minutes
    }
  }, 60_000);
});

// ── the doors ────────────────────────────────────────────────────────────────

const SCOPE = "/scope/card-ssn";
const SESSION = "s-card-ssn";
const NEEDLES = [PASS, V, C, S, "4111-1111-1111-1111", "123456789", "123 45 6789"];
const SAID = `Sam booked the cabin. The card is ${V} and the SSN on the form is ${S}, both for the deposit.`;

let root: string;
let dir: string;
let open: Counterpart[];

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "counterparts-card-ssn-")));
  dir = join(root, "store");
  open = [];
});
afterEach(() => {
  for (const c of open) {
    try {
      c.close();
    } catch {
      /* already closed */
    }
  }
  rmSync(root, { recursive: true, force: true });
});

/** Every file under the test's folder, WAL and indexes too, that holds any form of either number. */
function survivors(): string[] {
  const out: string[] = [];
  const walk = (d: string): void => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else {
        const bytes = readFileSync(p);
        for (const n of NEEDLES) if (bytes.includes(Buffer.from(n))) out.push(`${p}: ${n}`);
      }
    }
  };
  if (existsSync(dir)) walk(dir);
  return out;
}

function brain(): { c: Counterpart; call: (name: string, args: Record<string, unknown>) => Promise<Record<string, unknown>>; events: unknown[] } {
  const events: unknown[] = [];
  const c = Counterpart.open({ dir, identity: { name: "Sam" }, onEvent: (e) => events.push(e) });
  open.push(c);
  recordSession(dir, { sessionId: SESSION, scope: SCOPE, phase: "start" });
  const s = new McpServer({ counterpart: c, scope: SCOPE, registryDir: dir });
  const call = async (name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> => {
    const res = await s.handle({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } });
    // Everything a caller gets back, the text form included.
    const wire = JSON.stringify(res);
    for (const n of NEEDLES) expect(wire).not.toContain(n);
    return (res as { result?: { structuredContent?: Record<string, unknown> } }).result?.structuredContent ?? {};
  };
  return { c, call, events };
}

describe("remember, over MCP", () => {
  test("keeps the sentence, says what it removed, and nothing on disk or in an event holds a number", async () => {
    const { c, call, events } = brain();
    const out = await call("remember", {
      text: SAID,
      title: "Sam's cabin deposit",
      feelings: [{ emotion: "worry", strength: 0.4, carried_by: `reading out ${V}`, whose: "owner" }],
    });
    expect(out["stored"]).toBe(true);
    expect(out["removed"]).toBe("A card number and a Social Security number were removed before saving; the rest was kept.");
    expect(c.store.readProse(out["id"] as string).body).toContain(`The card is ${CARD} and the SSN on the form is ${SSN}`);
    const wire = JSON.stringify(events);
    for (const n of NEEDLES) expect(wire).not.toContain(n);
    c.close();
    expect(survivors()).toEqual([]);
  });

  test("says it for a password and a key too, and says nothing when nothing was removed", async () => {
    const { call } = brain();
    const one = await call("remember", { text: "Sam set up the cabin router today; the wifi password is sunflower42 for guests." });
    expect(one["removed"]).toBe("A password or code was removed before saving; the rest was kept.");
    const two = await call("remember", { text: "Sam rotated the maps key today: AIzaSyD-1234567890abcdefghijklmnopqrstuv is the new one." });
    expect(two["removed"]).toBe("A key or token was removed before saving; the rest was kept.");
    const none = await call("remember", { text: "Sam likes the cabin's porch in the early morning." });
    expect("removed" in none).toBe(false);
    // Only the reason beside a feeling held one.
    const side = await call("remember", { text: "Sam paid the cabin deposit over the phone this morning.", feelings: [{ emotion: "relief", strength: 0.4, carried_by: `the card ${V} went through`, whose: "owner" }] });
    expect(side["removed"]).toBe("A card number was removed before saving; the rest was kept.");
  });

  test("a memory that was only the number, or has a password in its title, is refused in a sentence", async () => {
    const { c, call } = brain();
    const only = await call("remember", { text: V });
    expect(only).toMatchObject({ stored: false, removed: "Nothing was saved: without a card number there was too little left to keep." });
    const short = await call("remember", { text: `My SSN is ${S}.` });
    expect(short).toMatchObject({ stored: false, removed: "Nothing was saved: without a Social Security number there was too little left to keep." });
    const titled = await call("remember", { text: "Sam keeps the cabin paperwork in the blue folder.", title: `the wifi password is ${PASS}` });
    expect(titled).toMatchObject({ stored: false, removed: "Nothing was saved: the title held a password or code. Send it again with another title." });
    // No memory written: the reason of a re-mark held it.
    const kept = await call("remember", { text: "Sam keeps the cabin paperwork in the blue folder." });
    const remark = await call("remember", { remark: { id: kept["id"], about: "work", why: `it names the card ${V}` } });
    expect(remark).toMatchObject({ stored: false, removed: "A card number was removed before saving." });
    c.close();
    expect(survivors()).toEqual([]);
  });

  test("a changed value is not a repeat: the update and its date land", async () => {
    const { c, call } = brain();
    for (const [first, second] of [
      ["Sam changed the wifi password to sunflower42 for the guests.", "Sam changed the wifi password to moonlight77 for the guests."],
      ["The card for the cabin is 4111 1111 1111 1111 this year.", "The card for the cabin is 5555 5555 5555 4444 this year."],
    ]) {
      const old = await call("remember", { text: first });
      const next = await call("remember", { text: second, updates: old["id"], occurredOn: "2026-12-21" });
      expect(next).toMatchObject({ stored: true, facts: { stored: true, occurredOn: "2026-12-21" } });
      expect(next["settled"]).toMatchObject({ ok: true, over: old["id"] });
    }
    const end = await call("session_end", { session: SESSION, memories: [{ content: "The barn wifi password is sunflower42 now." }, { content: "The barn wifi password is moonlight77 now." }] });
    expect(end).toMatchObject({ deposited: 2, refused: 0 });
    // Nothing taken out: the same words again are still a repeat.
    await call("remember", { text: "Sam keeps a red canoe behind the boathouse." });
    expect(await call("remember", { text: "Sam keeps a red canoe behind the boathouse." })).toMatchObject({ stored: false, reason: "duplicate-content" });
    c.close();
    expect(survivors()).toEqual([]);
  });

  test("a tag that repeats a value taken out of the text is dropped, and what is too short says why", async () => {
    const { c, call } = brain();
    const one = await call("remember", { text: "My SSN is 123 45 6789 for the ferry form at the lake.", tags: ["ferry", "123456789"] });
    expect(one["tags"]).toMatchObject({ stored: true, tags: ["ferry"], dropped: ["a tag that looked like a secret"] });
    const end = await call("session_end", { session: SESSION, memories: [{ content: `The barn password is ${PASS} now.`, tags: [PASS, "barn"] }, { content: `Gasket ${S}.` }] });
    const [two, three] = (end["outcomes"] ?? end["results"]) as Record<string, unknown>[];
    expect(two!["tags"]).toMatchObject({ tags: ["barn"] });
    expect(three).toMatchObject({ stored: false, removed: "Nothing was saved: without a Social Security number there was too little left to keep." });
    c.close();
    expect(survivors()).toEqual([]);
  });

  test("a title that repeats a value taken out of its text loses it: a memory's, a chapter's, a dream's, a reflection's", async () => {
    const { c, call } = brain();
    const text = `The barn password is ${PASS} now, and it works on both doors.`;
    const one = await call("remember", { text, title: `Barn door: ${PASS.toUpperCase()}` });
    const two = await call("remember", { text: "My SSN is 123 45 6789 for the ferry form at the lake.", title: "123456789" });
    expect(c.store.row(one["id"] as string)?.title).toBe("Barn door");
    expect(c.store.row(two["id"] as string)?.title ?? null).toBeNull();
    const end = await call("session_end", { session: SESSION, memories: [{ content: `The shed password is ${PASS} now.`, title: `Shed, ${PASS}` }] });
    expect(end).toMatchObject({ deposited: 1 });
    await call("chapter", { session: SESSION, text: `We worked through the barn doors together today. ${text}`, title: `Barn day ${PASS}` });
    const dream = (await call("dream", { phase: "begin", session: SESSION }))["dream"];
    await call("dream", { phase: "journal", session: SESSION, dream, title: `Doors ${PASS}`, text: `I dreamed of a long counter. ${text}` });
    const reflection = (await call("reflect", { phase: "begin", session: SESSION, dream }))["reflection"];
    await call("reflect", { phase: "finish", session: SESSION, reflection, title: `A day ${PASS}`, entry: `A full day with Sam. ${text}` });
    expect(c.store.dreams({ limit: 1 })[0]?.title).toBe("Doors");
    c.close();
    const found = readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((n) => statSync(join(dir, n)).isFile() && readFileSync(join(dir, n)).toString("latin1").toLowerCase().includes(PASS));
    expect(found).toEqual([]);
  }, 60_000);

  test("a card or SSN in a title is taken out of it, and the memory is kept", async () => {
    const { c, call, events } = brain();
    const titled = await call("remember", { text: "Sam keeps the cabin paperwork in the blue folder.", title: `Cabin form (SSN ${S})` });
    expect(titled).toMatchObject({ stored: true, removed: "A Social Security number was removed before saving; the rest was kept." });
    expect(c.store.row(titled["id"] as string)?.title).toBe("Cabin form (SSN)");
    // Nothing left of the title: the memory is kept without one.
    const bare = await call("remember", { text: "Sam paid for the ferry tickets early this year.", title: V });
    expect(bare).toMatchObject({ stored: true, removed: "A card number was removed before saving; the rest was kept." });
    expect(c.store.row(bare["id"] as string)?.title ?? null).toBeNull();
    expect(NEEDLES.filter((n) => JSON.stringify(events).includes(n))).toEqual([]);
    c.close();
    expect(survivors()).toEqual([]);
  });

  test("no hash of the original words is kept: the ledger's is of the redacted ones", async () => {
    const { c, call, events } = brain();
    expect((await call("remember", { text: SAID }))["stored"]).toBe(true);
    // Said again word for word, it lands again: whether the value changed is not kept.
    expect((await call("remember", { text: SAID }))["stored"]).toBe(true);
    const wire = JSON.stringify(events);
    c.close();
    // The ledger's own arithmetic (`hashText(normalize(…))`): it finds the redacted words' hash, so the search can see one.
    const raw = [SAID, normalize(SAID)].map(hashText);
    const kept = hashText(normalize(redactSecrets(SAID)));
    const files: Buffer[] = [];
    const walk = (d: string): void => {
      for (const n of readdirSync(d)) {
        const p = join(d, n);
        if (statSync(p).isDirectory()) walk(p);
        else files.push(readFileSync(p));
      }
    };
    walk(dir);
    expect(files.some((b) => b.includes(Buffer.from(kept)))).toBe(true);
    for (const h of raw) {
      expect(wire).not.toContain(h);
      expect(files.some((b) => b.includes(Buffer.from(h)))).toBe(false);
    }
  });
});

describe("the other local doors", () => {
  test("session_end with its handoff, a chapter, the self page, a dream and a reflection", async () => {
    const { c, call } = brain();
    const marked = (): string => JSON.stringify(c.store.eventLog({ limit: 500 }));
    const end = await call("session_end", { session: SESSION, memories: [{ content: SAID, kind: "fact" }], handoff: `Next: send the deposit form. ${SAID}` });
    expect(JSON.stringify(end)).toContain('"stored":true');
    expect(end["handoff"]).toMatchObject({ written: true, redacted: true });
    const chapter = await call("chapter", { session: SESSION, text: `We worked through the cabin booking together today. ${SAID}`, title: "The cabin booking" });
    expect(chapter["reason"] ?? "").not.toMatch(/refused/);
    const page = await call("self_page", { body: `I help Sam plan trips and keep the paperwork straight. ${SAID}`, reason: "a first page" });
    expect(JSON.stringify(page)).not.toContain('"written":false');

    const begun = await call("dream", { phase: "begin", session: SESSION });
    const dream = begun["dream"] as string;
    expect(typeof dream).toBe("string");
    await call("dream", { phase: "journal", session: SESSION, dream, text: `I dreamed of a long counter. ${SAID}` });
    const rb = await call("reflect", { phase: "begin", session: SESSION, dream });
    const reflection = rb["reflection"] as string;
    expect(typeof reflection).toBe("string");
    await call("reflect", { phase: "finish", session: SESSION, reflection, entry: `A full day with Sam. ${SAID}` });

    expect(c.self.page()?.body).toContain(CARD);
    expect(marked()).not.toContain(V);
    c.close();
    expect(survivors()).toEqual([]);
    // Each door's words did land, with the marks in place of the numbers.
    const bytes = Buffer.concat(readdirSync(dir).filter((n) => statSync(join(dir, n)).isFile()).map((n) => readFileSync(join(dir, n))));
    for (const words of ["Next: send the deposit form.", "We worked through the cabin booking", "I help Sam plan trips", "I dreamed of a long counter.", "A full day with Sam."]) {
      expect({ words, at: bytes.includes(Buffer.from(words)) }).toEqual({ words, at: true });
    }
  }, 60_000);

  // The fields beside a text go through the same filter.
  for (const [kind, secret] of [["a card number", `the card ${V}`], ["a password", `the password is ${PASS}`]] as const) {
    test(`the fields beside a text, with ${kind}: settlesWhen, titles, reasons and a core decision`, async () => {
      const { c, call, events } = brain();
      const core = (body: string): string => c.store.put({ type: "memory", kind: "fact", body, salience: { relevance: 0.9, emotional: 0.9, predictive: 0.9 }, physics: { birthDay: 0, lastUsedDay: 0, promotedIdentity: true } });
      const kept = core("Sam keeps a red canoe behind the boathouse.");
      const retired = core("Sam keeps a green canoe in the garage.");
      const item = await call("remember", { text: "Waiting on Sam about the cabin deposit going through.", unresolved: true, settlesWhen: `when ${secret}, or it clears` });
      expect(item["stored"]).toBe(true);
      expect(item["removed"]).toMatch(/ removed before saving; the rest was kept\.$/);
      expect(JSON.stringify(c.store.readProse(item["id"] as string).meta)).toContain("[REDACTED:");
      await call("recall", { ids: [kept, retired] });
      for (const [id, decision] of [[kept, "keep"], [retired, "retire"]]) {
        const out = await call("remember", { core: { id, decision, why: `it says ${secret}` } });
        expect(out).toMatchObject({ core: { ok: true } });
        expect(out["removed"]).toMatch(/ removed before saving\.$/);
      }
      const end = await call("session_end", { session: SESSION, memories: [{ content: "Sam likes the cabin's porch in the early morning.", unresolved: true, settlesWhen: `when ${secret}` }, { content: "Sam repainted the boathouse door last spring." }] });
      const [one, two] = (end["outcomes"] ?? end["results"] ?? end["memories"]) as Record<string, unknown>[];
      expect(one!["removed"]).toMatch(/ removed before saving; the rest was kept\.$/);
      expect("removed" in two!).toBe(false);
      await call("chapter", { session: SESSION, text: "We worked through the cabin booking together for most of today.", title: `Cabin day, ${secret}` });
      const page = await call("self_page", { body: "I help Sam plan trips and keep the paperwork straight through the year.", reason: `because ${secret}` });
      expect(JSON.stringify(page)).not.toContain('"written":false');
      c.self.clearPage({ reason: `cleared: ${secret}` });

      const begun = await call("dream", { phase: "begin", session: SESSION });
      const dream = begun["dream"] as string;
      // The value stands across the cut.
      const across = (max: number, inside: number): string => {
        const lead = "A long counter, and the tide. ".repeat(Math.ceil(max / 30)).slice(0, max - inside - secret.length + (secret.includes(V) ? V.length : PASS.length));
        return `${lead}${secret} and the rest of it`;
      };
      await call("dream", { phase: "journal", session: SESSION, dream, title: `Counter, ${secret}`, text: across(DREAM_TUNABLES.MAX_JOURNAL_CHARS, 9) });
      const reflection = (await call("reflect", { phase: "begin", session: SESSION, dream }))["reflection"] as string;
      await call("reflect", { phase: "finish", session: SESSION, reflection, title: `A day, ${secret}`, entry: across(REFLECT_TUNABLES.MAX_ENTRY_CHARS, 9) });
      // Without the ids and the moments: random hex, or a time in ms (1798078714111), can hold "4111" by chance.
      // Any engine id and any session's, not a list of prefixes: one added later is random hex too.
      const [dreams, reflections] = [c.store.dreams({ limit: 5 }), c.store.reflections({ limit: 5 })];
      const texts = JSON.stringify([dreams, reflections])
        .replace(/\b([a-z]{3})_[0-9a-f]+\b/g, "$1_")
        .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/g, "id")
        .replace(/"(\w+_at)":\d+/g, '"$1":0');
      // And the words stored by themselves, which no id or time is in (the hosted line's form of this check).
      const words = JSON.stringify([dreams.map((d) => [d.title, d.journal]), reflections.map((r) => [r.entry, r.share, r.questions])]);
      expect(words).toContain("A long counter");
      for (const half of ["4111", PASS.slice(0, 6)]) for (const said of [texts, words]) expect(said).not.toContain(half);
      expect(NEEDLES.filter((n) => JSON.stringify(events).includes(n))).toEqual([]);
      c.close();
      expect(survivors()).toEqual([]);
    }, 60_000);
  }

  test("refused ids and a project's name hold no number", async () => {
    const { c, call } = brain();
    await call("remember", { text: "Sam keeps a red canoe behind the boathouse." });
    for (const said of [`the card ${V}`, `my password is ${PASS}`]) {
      // An answer names the id it refused to its caller; only what is stored is checked here.
      c.joinProject({ folder: join(root, "lake"), project: `Cabin, ${said}`, by: "owner" });
      c.joinProject({ folder: join(root, "shore"), project: `Cabin, ${said}`, by: "owner" });
    }
    const s = new McpServer({ counterpart: c, scope: SCOPE, registryDir: dir });
    const raw = async (name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> =>
      ((await s.handle({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } })) as unknown as { result: { structuredContent: Record<string, unknown> } }).result.structuredContent;
    const ids = [`the card ${V}`, C, `my password is ${PASS}`];
    await raw("session_end", { session: SESSION, memories: [], nothing: "read only", drewOn: ids });
    await raw("chapter", { session: SESSION, text: "We worked through the cabin booking together for most of today.", drewOn: ids });
    const dream = (await raw("dream", { phase: "begin", session: SESSION }))["dream"];
    await raw("dream", { phase: "journal", session: SESSION, dream, text: "I dreamed of a long counter." });
    const reflection = (await raw("reflect", { phase: "begin", session: SESSION, dream }))["reflection"];
    await raw("reflect", { phase: "finish", session: SESSION, reflection, entry: "A full day with Sam at the lake.", cites: ids });
    const rows = JSON.stringify([c.store.eventLog({ limit: 500 }), c.store.reflections({ limit: 5 })]);
    expect(rows).toContain("refusedIds");
    expect(rows).toContain(`${CARD}:not-shown`);
    c.close();
    expect(survivors()).toEqual([]);
  }, 60_000);

  test("a scope's note, from the console and from the scope tool", async () => {
    const config = join(root, "config.json");
    writeFileSync(config, JSON.stringify({ dataDir: dir }));
    const code = await run(["scope", root, "--observer", "--note", `Sam's card ${V}`, "--config", config], { io: { out: () => undefined, err: () => undefined }, env: {}, home: root });
    expect(code).toBe(EXIT.ok);
    expect(readFileSync(join(root, "scopes.json"), "utf8")).toContain(`Sam's card ${CARD}`);
    const { c } = brain();
    const s = new McpServer({ counterpart: c, scope: root, registryDir: dir, scopesFile: join(root, "scopes.json") });
    await s.handle({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "scope", arguments: { mode: "on", note: `my password is ${PASS}` } } });
    expect(readFileSync(join(root, "scopes.json"), "utf8")).toContain('"note": "my password is [REDACTED:password]"');
  });

  test("a cut never leaves half a number or half a mark; a title keeps its words", () => {
    const text = `Some words, then ${V} and more`;
    for (let max = 1; max < text.length; max += 1) expect(redactedTo(text, max)).not.toMatch(/4111|\[(?!REDACTED:card-number\])/);
    for (const [title, out] of [
      [`Sam's card ${V}: the cabin`, "Sam's card: the cabin"],
      [`${V} - ferry card`, "ferry card"],
      [`form (${S})`, "form"],
      [V, ""],
      // Only joining words left: no title, as when none is sent.
      [`${S} vs 234-56-7890`, ""],
      [`From ${C} to ${C}`, ""],
      [`Card ${V}`, ""],
      ["Order 4111, the café’s", "Order 4111, the café’s"],
    ] as const) {
      expect({ title, out: redactTitle(title) }).toEqual({ title, out });
    }
  });

  test("capture at Stop: both sides of the conversation", () => {
    const transcript = join(root, "transcript.jsonl");
    const entries = [
      { type: "user", message: { role: "user", content: SAID } },
      { type: "assistant", message: { role: "assistant", content: [{ type: "text", text: `Noted: card ${C}, SSN ${S}.` }] } },
    ];
    writeFileSync(transcript, `${entries.map((e) => JSON.stringify(e)).join("\n")}\n`, "utf8");
    const a = openAdapter({ dataDir: dir }, { command: "/bin/true", args: ["runner"], spawner: () => ({ pid: 4242 }), scope: { mode: "on", matched: SCOPE, entry: null } });
    open.push(a.counterpart);
    recordSession(a.counterpart.store.dir, { sessionId: SESSION, scope: SCOPE, phase: "start" });
    const input = toHookInput({ session_id: SESSION, hook_event_name: "Stop", transcript_path: transcript }, { scope: SCOPE });
    const result = a.hook("stop", input);
    expect(result.spansAppended).toBeGreaterThan(0);
    const counted = a.counterpart.events("remember.span.redacted");
    expect(counted.map((e) => [e.data?.["card-number"], e.data?.["ssn"]])).toEqual([[1, 1], [1, 1]]);
    a.counterpart.close();
    expect(survivors()).toEqual([]);
  });
});
