/**
 * PAYMENT CARD NUMBERS AND US SOCIAL SECURITY NUMBERS (2026-12-22): where one
 * stands in a text. Read only by the secrets gate (`secrets.ts`, families
 * `card-number` and `ssn`). This file returns positions, never text, and like
 * the gate it takes no options: there is nowhere to put an off switch.
 *
 * WHY THIS IS CODE AND NOT TWO EXPRESSIONS. About one digit run in ten passes
 * the Luhn check, and a wrong removal silently damages a memory. So a number
 * is read as the WHOLE run of digit groups it stands in (a 22-digit tracking
 * number printed in fours must not lose its first sixteen), with what it
 * touches and what the words beside it call it.
 *
 * Every look is bounded: at most `BACK` characters before a group and `AHEAD`
 * after it, so the scan stays linear on any text.
 *
 * No example number is written here on purpose: the release scan runs this
 * same gate over the package.
 */

/** `[start, end)` in the text. */
export type Range = [number, number];

const BACK = 96;
const AHEAD = 160;

type Sep = "space" | "wide" | "dash";
interface Group {
  readonly start: number;
  readonly end: number;
  readonly digits: string;
  /** The separator between this group and the one before it, or null at the start of the run. */
  readonly before: Sep | null;
}

const isBlank = (c: number): boolean => c === 0x20 || c === 0xa0 || c === 0x202f;
const isDash = (c: number): boolean => c === 0x2d || (c >= 0x2010 && c <= 0x2013);

/**
 * A separator inside a number: one space (or a no-break one), two (`wide`), or one
 * dash with at most a space each side (a long dash with none: spaced, it is the sentence's). `step` 1 reads ahead from `at`, -1 back from it; the
 * position past it when a digit stands there, else null.
 */
function sepFrom(text: string, at: number, step: 1 | -1): { to: number; kind: Sep } | null {
  let i = at;
  let kind: Sep | null = null;
  if (isBlank(text.charCodeAt(i))) {
    kind = "space";
    i += step;
    if (isBlank(text.charCodeAt(i)) && isDigit(text, i + step)) {
      kind = "wide";
      i += step;
    }
  }
  if (text.charCodeAt(i) === 0x2014) return kind === null && isDigit(text, i + step) ? { to: i + step, kind: "dash" } : null;
  if (isDash(text.charCodeAt(i))) {
    kind = "dash";
    i += step;
    if (isBlank(text.charCodeAt(i))) i += step;
  }
  return kind !== null && isDigit(text, i) ? { to: i, kind } : null;
}

/**
 * The run of digit groups that holds the group starting at `at`, read `AHEAD` at most.
 * One that reaches further back than `BACK` is a table: only an unbroken number in it
 * (`alone`) can be read without knowing where the run began.
 */
function runAt(text: string, at: number): Group[] | null {
  let start = at;
  for (;;) {
    const sep = sepFrom(text, start - 1, -1);
    if (sep === null) break;
    let i = sep.to + 1;
    while (i > 0 && at - i <= BACK && isDigit(text, i - 1)) i -= 1;
    if (at - i > BACK) return alone(text, at);
    start = i;
  }
  const groups: Group[] = [];
  let before: Sep | null = null;
  for (let i = start; ; ) {
    let end = i;
    while (end < text.length && end - at <= AHEAD && isDigit(text, end)) end += 1;
    if (end - at > AHEAD) return groups;
    groups.push({ start: i, end, digits: text.slice(i, end), before });
    const sep = sepFrom(text, end, 1);
    if (sep === null) return groups;
    before = sep.kind;
    i = sep.to;
  }
}

function alone(text: string, at: number): Group[] | null {
  let end = at;
  while (end - at <= 19 && isDigit(text, end)) end += 1;
  return end - at < 13 || end - at > 19 ? null : [{ start: at, end, digits: text.slice(at, end), before: null }];
}

function isDigit(text: string, i: number): boolean {
  const c = text.charCodeAt(i);
  return c >= 48 && c <= 57;
}

/** The Luhn check every card number passes (and one random run in ten). */
function luhn(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i += 1) {
    let d = digits.charCodeAt(digits.length - 1 - i) - 48;
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

/**
 * THE NETWORKS: prefix range, every length issued, and the lengths `usual` enough
 * to be taken with no card word beside them. The rest need one: thirteen digits
 * from 4 is also a European barcode, and eighteen a chat service's message id.
 */
const NETWORKS: readonly { from: number; to: number; lengths: readonly number[]; usual: readonly number[] }[] = [
  // Visa
  { from: 4, to: 4, lengths: [13, 16, 19], usual: [16] },
  // Mastercard
  { from: 51, to: 55, lengths: [16], usual: [16] },
  // Mastercard
  { from: 2221, to: 2720, lengths: [16], usual: [16] },
  // American Express
  { from: 34, to: 34, lengths: [15], usual: [15] },
  { from: 37, to: 37, lengths: [15], usual: [15] },
  // Discover
  { from: 6011, to: 6011, lengths: [16, 17, 18, 19], usual: [16] },
  { from: 644, to: 649, lengths: [16, 17, 18, 19], usual: [16] },
  { from: 65, to: 65, lengths: [16, 17, 18, 19], usual: [16] },
  // UnionPay
  { from: 62, to: 62, lengths: [16, 17, 18, 19], usual: [16, 19] },
  // JCB
  { from: 3528, to: 3589, lengths: [16, 17, 18, 19], usual: [16] },
  // Diners Club
  { from: 300, to: 305, lengths: [14, 16, 17, 18, 19], usual: [14] },
  { from: 3095, to: 3095, lengths: [14, 16, 17, 18, 19], usual: [14] },
  { from: 36, to: 36, lengths: [14, 16, 17, 18, 19], usual: [14] },
  { from: 38, to: 39, lengths: [14, 16, 17, 18, 19], usual: [14] },
  // Maestro
  ...[5018, 5020, 5038, 5893, 6304, 6759, 6761, 6762, 6763].map((p) => ({ from: p, to: p, lengths: [13, 14, 15, 16, 17, 18, 19], usual: [16] })),
  // Mir
  { from: 2200, to: 2204, lengths: [16, 17, 18, 19], usual: [16] },
  // RuPay
  { from: 508, to: 508, lengths: [16], usual: [16] },
  { from: 607, to: 608, lengths: [16], usual: [16] },
  { from: 81, to: 82, lengths: [16], usual: [16] },
  // Verve
  { from: 506099, to: 506198, lengths: [16, 18, 19], usual: [16] },
  { from: 507865, to: 507964, lengths: [16, 18, 19], usual: [16] },
  // Troy
  { from: 9792, to: 9792, lengths: [16], usual: [16] },
];

/** Is this a card number by prefix, length and Luhn? "usual" needs no card word beside it. */
function cardDigits(digits: string): "usual" | "rare" | null {
  if (digits.length < 13 || digits.length > 19) return null;
  let found: "usual" | "rare" | null = null;
  for (const n of NETWORKS) {
    const head = Number(digits.slice(0, String(n.from).length));
    if (head < n.from || head > n.to || !n.lengths.includes(digits.length)) continue;
    if (n.usual.includes(digits.length)) {
      found = "usual";
      break;
    }
    found = "rare";
  }
  return found !== null && luhn(digits) ? found : null;
}

/** The ways a card is printed, as group lengths. Any other grouping needs a card word. */
const PRINTED = new Set(["4-4-4-4", "4-6-5", "4-6-4", "4-4-4-4-3"]);

/** Cards nobody pays with: "business card" is not a card word, and a number one of these names is its own. */
const OTHER_CARD = "business|loyalty|library|membership|member|insurance|health|medicare|sim|sd|rewards?|punch|report|score|index|birthday|greeting|christmas|holiday|post|playing|trading|graphics|video|sound|memory|network|gift|store|phone|calling|transit|bus|id|key|time|trello";
const CARD_NAMES =
  `(?:(?<!(?<!\\p{L})(?:${OTHER_CARD})[ -])cards?|cardnumber|creditcard|visa(?![ \\t]+(?:application|appointment|interview|case|grant|status|office))|master[ -]?card|amex|american express|diners|jcb|union[ -]?pay|maestro|rupay|credit(?![ \\t]+(?:report|union|score|loss(?:es)?|notes?|memo|check|line|on)(?!\\p{L}))|debit|cc|ccnum|cvv2?|cvc2?|ccv|expiry|expires|tarjeta|carte|karte|kreditkarte|cartão|cartao|carta)`;
const CARD_WORD = new RegExp(`(?<![\\p{L}\\p{N}])${CARD_NAMES}(?![\\p{L}\\p{N}])|卡|カード`, "iu");
/** A card word written straight against its number, with nothing between. */
const CARD_GLUED = /(?<![\p{L}])(?:card|visa|mastercard|mc|amex|cc)$/iu;

/** What may stand between a label and its number: "number", "is", ":", "for the boots". */
const LABEL_FILL =
  "(?:[ \\t_]*(?:numbers?|no\\.|no|num|nbr|nr|ids?|codes?|label|ref|reference|is|was|are|says|shows|[:=#\"'`(>-]|['’]s|(?:for|of|on)[ \\t]+(?:[\\p{L}'’]{1,20}[ \\t]+){0,3}[\\p{L}'’]{1,20}))";
/** Words that name another kind of number, whatever its grouping. */
const OTHER_NOUN =
  "(?:loyalty|library|membership|insurance|health|sim)[ -]card|tracking|imei(?:sv)?|meid|iccid|serial|s/n|isbn|issn|ean|upc|gtin|barcode|routing|iban|sku|waybill|shipment|parcel|package|fedex|ups|usps|dhl|commit|sha|session|timestamp|phone|telephone|tel|mobile|cell|fax|whatsapp|fingerprint|checksum|part|model|catalog";
/** Words that name another number only when it is unbroken, or when they say "number" or "#": "the order: <card>" can be a payment. */
const OTHER_NOUN_WEAK = "order|invoice|confirmation|booking|reservation|case|ticket|reference|ref|po|transaction|claim|policy|ids?";
const NUMBER_WORD = "[ \\t_]*(?:numbers?|no\\.|no|num|nbr|nr|ids?|#)";
const LABELLED = new RegExp(`(?<!\\p{L})(?:${OTHER_NOUN})${LABEL_FILL}{0,4}[ \\t]*$`, "iu");
const LABELLED_WEAK = new RegExp(`(?<!\\p{L})(?:${OTHER_NOUN_WEAK})${LABEL_FILL}{0,4}[ \\t]*$`, "iu");
const LABELLED_WEAK_SAID = new RegExp(`(?<!\\p{L})(?:${OTHER_NOUN_WEAK})${NUMBER_WORD}${LABEL_FILL}{0,4}[ \\t]*$`, "iu");
/** "My card for the hotel booking is", "the card over the phone:": the card is what is named, unless the other noun says "number" or names only a number. */
const CARD_FOR = /(?<!\p{L})(?:cards?|visa|master[ -]?card|amex)(?:[ \t]+numbers?)?[ \t]+(?:for|over|on|by|from|to|with)[ \t]+(?:[\p{L}'’]{1,20}[ \t]+){0,4}[\p{L}'’]{1,20}[ \t]*(?:(?:is|was)[ \t]*)?[:=]?[ \t]*$/iu;
const LABELLED_ITSELF = new RegExp(
  `(?<!\\p{L})(?:(?:${OTHER_NOUN})${NUMBER_WORD}|tracking|imei(?:sv)?|meid|iccid|serial|s/n|isbn|issn|ean|upc|gtin|barcode|routing|iban|sku|waybill|commit|sha|timestamp|fingerprint|checksum)${LABEL_FILL}{0,4}[ \\t]*$`,
  "iu",
);
const LABEL_AFTER = new RegExp(
  `^[ \\t]*(?:is|was|\\()[ \\t]*(?:(?:the|my|our|your|his|her|their|an?)[ \\t]+)?(?:[\\p{L}]{1,20}[ \\t]+)?(?:${OTHER_NOUN}|order|invoice|confirmation|booking|reservation|case|ticket|reference|transaction|claim|policy)(?!\\p{L})`,
  "iu",
);
/**
 * THE WORD THAT NAMES THIS NUMBER A CARD, not one elsewhere on the line: straight before it
 * (the line above, for a value on its own line), or an expiry or a card word straight after.
 * What an odd grouping, a rare length and a number inside a link or a path need.
 */
const CARD_BEFORE = new RegExp(`(?:(?<![\\p{L}\\p{N}])${CARD_NAMES}(?![\\p{L}\\p{N}])|卡|カード)(?:${LABEL_FILL}|[ \\t]*[,*?/\\\\.|]|[ \\t]+(?:details?|info|I use)){0,5}[ \\t]*$`, "iu");
const CARD_AFTER = new RegExp(`^[ \\t,;|(/-]*(?:exp(?!\\p{L})|expiry|expires|cvv|cvc|valid|(?:0?[1-9]|1[0-2])/\\d\\d(?!\\d)|(?:is|was)?[ \\t]*(?:(?:my|our|your|his|her|their|the)[ \\t]+)?${CARD_NAMES}(?!\\p{L}))`, "iu");
function namedCard(text: string, start: number, end: number): boolean {
  const own = lineBefore(text, start, 80);
  const before = own.trim() === "" ? text.slice(Math.max(0, start - 80), start).replace(/[\r\n]+/g, " ") : own;
  // Inside a link or a path, only its own key or folder: "?card=", not a card said before the link.
  const token = /[^\s"'<>()]*$/.exec(before)?.[0] ?? "";
  if (/:[/]{2}|[?&/].*[=/]/.test(token)) return LINK_KEY.test(token) || /[?&](?:exp\w*|cvv2?|cvc2?)=/i.test(token + (/^\S*/.exec(lineAfter(text, end, 80))?.[0] ?? ""));
  return CARD_BEFORE.test(before) || CARD_AFTER.test(lineAfter(text, end, 40));
}
const LINK_KEY = /(?:card|visa|(?<![a-z])(?:cc|pan))(?:[[\]_-]|%5[BD]|number|num|no)*=$/i;

/** For a Social Security number: the same, less "id" (an employee id often is one). */
/** Words that name another number; the last few often say only what the number is for ("for my loan:"), so they need "number", "no." or "#". */
const NOT_SSN = `${OTHER_NOUN}|order|invoice|confirmation|booking|ticket|policy|(?<!in )case|claim|reservation|docket|lot|member(?:ship)?|batch|receipt|reference|ref|po|project|contract|quote|stock|catalogue|(?:loan|licen[cs]e|job|file|accounts?|acct|permit|registration)(?=${NUMBER_WORD})|certificate|transaction|patent`;
const LABELLED_NOT_SSN = new RegExp(`(?<!\\p{L})(?:${NOT_SSN})(?:${LABEL_FILL}|[ \\t]+(?:with|from|at|in|to|by)[ \\t]+(?:[\\p{L}'’]{1,20}[ \\t]+){0,3}[\\p{L}'’]{1,20}){0,4}[ \\t]*$`, "iu");
/** "<number> is the claim number", "<number> (policy)". */
const NOT_SSN_AFTER = new RegExp(`^[ \\t]*(?:is|was|\\()[ \\t]*(?:(?:the|my|our|your|his|her|their|an?)[ \\t]+)?(?:[\\p{L}]{1,20}[ \\t]+)?(?:${NOT_SSN})(?!\\p{L})`, "iu");

const LATIN = /[A-Za-z0-9_\u00c0-\u024f]/;

/**
 * WHAT THE NUMBER TOUCHES. `hard`: it is part of something longer (a letter or an
 * underscore, a decimal, a "+" country code, a price). Underscores with no letter or
 * digit beyond them are emphasis, and an escaped line break (`\\n`) is a break. A comma is a
 * list or a CSV row: neither number is ever written with a thousands comma. `soft`: a slug, a path or
 * a link's query, which only its own card word overrules. Null: it stands alone.
 */
function touchesBefore(text: string, start: number): "hard" | "soft" | null {
  if (/(?:^|[^\\])\\[nrt]$|(?:^|[^A-Za-z0-9_\u00c0-\u024f])_{1,3}$/.test(text.slice(Math.max(0, start - 4), start))) return null;
  const c = text[start - 1] ?? "";
  const b = text[start - 2] ?? "";
  if (LATIN.test(c)) return "hard";
  if (c === "+" || c === "$" || c === "€" || c === "£") return "hard";
  if (c === "." && isDigit(text, start - 2)) return "hard";
  if (c === "/" || c === "\\" || c === "." || c === "%" || c === "@") return "soft";
  // The value of a link's key: "?item=<number>".
  if (c === "=" && /[?&][\w.[\]%-]{1,40}=$/.test(text.slice(Math.max(0, start - 42), start))) return "soft";
  if (c === "-" && LATIN.test(b)) return "soft";
  return null;
}

function touchesAfter(text: string, end: number): "hard" | "soft" | null {
  if (/^(?:\\[nrt]|_{1,3}(?![A-Za-z0-9_\u00c0-\u024f]))/.test(text.slice(end, end + 4))) return null;
  const c = text[end] ?? "";
  const n = text[end + 1] ?? "";
  if (LATIN.test(c)) return "hard";
  if (c === "." && isDigit(text, end + 1)) return "hard";
  if (c === "@" || c === "\\") return "soft";
  if ((c === "-" || c === "/") && /[A-Za-z_]/.test(n)) return "soft";
  return null;
}

/** The line a number stands on, before it and after it, bounded. */
function lineBefore(text: string, start: number, reach: number): string {
  const s = text.slice(Math.max(0, start - reach), start);
  return s.slice(Math.max(s.lastIndexOf("\n"), s.lastIndexOf("\r")) + 1);
}
function lineAfter(text: string, end: number, reach: number): string {
  return text.slice(end, end + reach).split(/[\r\n]/, 1)[0] ?? "";
}

/** A card word near the number: the line before it (or the line above, for a value on its own line) or just after it. */
function cardWordNear(text: string, start: number, end: number): boolean {
  return CARD_WORD.test(text.slice(Math.max(0, start - 80), start)) || CARD_WORD.test(lineAfter(text, end, 40));
}

/** An expiry printed as four digits after a card: a month and a near year. */
const EXPIRY = /^(?:0[1-9]|1[0-2])(?:2\d|3\d)$/;

/** The card standing at group `i`, as the index after its last group, or null. */
function cardFrom(text: string, groups: readonly Group[], i: number, afterCard: boolean): number | null {
  const first = groups[i]!;
  // Longest first, so nineteen digits in fours are not read as sixteen and a tail.
  let digits = "";
  const ends: { to: number; digits: string }[] = [];
  for (let j = i; j < groups.length && digits.length < 19; j += 1) {
    // One separator throughout: "<date with dashes> <number>" is two numbers.
    if (j > i + 1 && groups[j]!.before !== groups[i + 1]!.before) break;
    digits += groups[j]!.digits;
    if (digits.length >= 13 && digits.length <= 19) ends.push({ to: j + 1, digits });
  }
  for (const e of ends.reverse()) {
    const kind = cardDigits(e.digits);
    if (kind === null) continue;
    const last = groups[e.to - 1]!;
    const unbroken = e.to === i + 1;
    const near = cardWordNear(text, first.start, last.end);
    const said = (): boolean => namedCard(text, first.start, last.end);
    const printed = unbroken || PRINTED.has(groups.slice(i, e.to).map((g) => String(g.digits.length)).join("-"));
    // Nineteen printed in fours is a card's own shape; unbroken, a rare length must be called a card.
    if ((!printed || (kind === "rare" && unbroken)) && !said()) continue;

    // WHERE IT STARTS. At the run's start; after another card; after a short group ("2 <card>");
    // or where the separator changes ("<date with dashes> <card>").
    const inside = unbroken ? null : groups[i + 1]!.before;
    if (i === 0) {
      const t = touchesBefore(text, first.start);
      if (t === "hard" && !CARD_GLUED.test(text.slice(Math.max(0, first.start - 12), first.start))) continue;
      if (t === "soft" && !said() && !afterCardSlash(text, first.start)) continue;
    } else if (!afterCard) {
      if (touchesBefore(text, groups[0]!.start) === "hard") continue;
      const prev = groups[i - 1]!;
      const changed = first.before !== inside || (prev.before !== null && prev.before !== first.before);
      if (first.before === "dash" ? !near || inside !== null : !(unbroken || changed || prev.digits.length <= 3)) continue;
    }

    // WHERE IT ENDS: not in the middle of a longer number.
    const next = groups[e.to];
    if (next === undefined) {
      const t = touchesAfter(text, last.end);
      if (t === "hard" && !/^(?:exp|cvv|cvc)/i.test(text.slice(last.end, last.end + 3))) continue;
      if (t === "soft" && !said()) continue;
    } else if (!near && next.before === (inside ?? "dash") && next.digits.length >= 4 && !(inside === "space" && next.digits.length === 5)) {
      // Five digits after a card written with spaces are its ZIP code.
      if (!EXPIRY.test(next.digits) && cardFrom(text, groups, e.to, true) === null) continue;
    }

    // WHAT THE WORDS CALL IT: a tracking number that passes Luhn is still a tracking number.
    if (calledOther(text, first.start, last.end, unbroken)) continue;
    return e.to;
  }
  return null;
}

function calledOther(text: string, start: number, end: number, unbroken: boolean): boolean {
  const before = lineBefore(text, start, 80);
  if (LABEL_AFTER.test(lineAfter(text, end, 60)) || LABELLED_WEAK_SAID.test(before)) return true;
  if (CARD_FOR.test(before) && !LABELLED_ITSELF.test(before)) return false;
  return LABELLED.test(before) || (unbroken && LABELLED_WEAK.test(before));
}

/** "<card>/<card>": the slash is between two cards, not in a path. */
function afterCardSlash(text: string, start: number): boolean {
  const m = /(?<!\d)(\d[\d -]{11,22}\d)\/$/.exec(text.slice(Math.max(0, start - 26), start));
  return m !== null && cardDigits(m[1]!.replace(/\D/g, "")) !== null;
}

/** Sixteen digits in fours with dots between: only a usual card, standing alone. */
function dottedCard(text: string, at: number): Range | null {
  if (!/^\d{4}(?:\.\d{4}){3}(?!\.?\d)/.test(text.slice(at, at + 21))) return null;
  const end = at + 19;
  if (cardDigits(text.slice(at, end).replace(/\./g, "")) !== "usual") return null;
  if (touchesBefore(text, at) !== null || touchesAfter(text, end) !== null) return null;
  return calledOther(text, at, end, false) ? null : [at, end];
}

/** The payment card number that starts at the digit group at `at`, or null. */
export function cardNumberAt(text: string, at: number): Range | null {
  const dotted = dottedCard(text, at);
  if (dotted !== null) return dotted;
  const groups = runAt(text, at);
  if (groups === null) return null;
  let afterCard = false;
  for (let i = 0; i < groups.length; ) {
    if (groups[i]!.start > at) return null;
    const to = cardFrom(text, groups, i, afterCard);
    if (groups[i]!.start === at) return to === null ? null : [at, groups[to - 1]!.end];
    afterCard = to !== null;
    i = to ?? i + 1;
  }
  return null;
}

/** Nine digits the Social Security Administration could have issued: no 000, 666 or 9xx area, no 00 group, no 0000 serial. */
const SSN_DIGITS = /^(?!000|666|9)\d{3}(?!00)\d{2}(?!0000)\d{4}$/;
const SSN_NAME = "(?:ssns?|s\\.s\\.n\\.?|ss(?=[ \\t]*#|[ \\t]+(?:numbers?|no|num)(?!\\p{L}))|soc(?:ial)?\\.?[ \\t_-]*sec(?:urity)?\\.?(?:numbers?|num|no)?|social)";
const SSN_FILL =
  "(?:[ \\t_]*(?:numbers?|no\\.|no|num|nbr|card|is|was|are|and|on[ \\t]+file|account|claim|file|\\d{3}[ -]?\\d{2}[ -]?\\d{4}(?!\\d)|[:=#\"'`(|,*?-]|['’]s|(?:for|of|on)[ \\t]+(?:[\\p{L}'’]{1,20}[ \\t]+){0,3}[\\p{L}'’]{1,20}))";
const SSN_BEFORE = new RegExp(`(?<!\\p{L})${SSN_NAME}(?!\\p{L})${SSN_FILL}{0,8}[ \\t]*$`, "iu");
const SSN_AFTER = new RegExp(
  `^[ \\t]*(?:[(,-]|is|was)?[ \\t]*(?:(?:my|his|her|their|the|our|your)[ \\t]+)?(?:[\\p{L}]{1,20}['’]s?[ \\t]+)?${SSN_NAME}(?!\\p{L}|[ \\t]+(?:office|administration|benefits?|media|post|page))`,
  "iu",
);

/** The US Social Security number that starts at the digit group at `at`, or null. */
export function ssnAt(text: string, at: number): Range | null {
  const groups = runAt(text, at);
  if (groups === null) return null;
  const i = groups.findIndex((g) => g.start === at);
  if (i < 0) return null;
  for (const take of [3, 2, 1]) {
    const part = groups.slice(i, i + take);
    if (part.length < take) continue;
    const digits = part.map((g) => g.digits).join("");
    if (!SSN_DIGITS.test(digits)) continue;
    const shape = part.map((g) => String(g.digits.length)).join("-");
    const last = part[take - 1]!;
    // A value on the line under its label ("Social Security number:" and a break) reads the label.
    const own = lineBefore(text, at, 80);
    const before = own.trim() === "" ? text.slice(Math.max(0, at - 80), at).replace(/[\r\n]+/g, " ") : own;
    const named = SSN_BEFORE.test(before) || SSN_AFTER.test(lineAfter(text, last.end, 60));
    const next = groups[i + take];
    if (touchesBefore(text, at) !== null && !(named && touchesBefore(text, at) === "soft")) continue;
    // A letter or a decimal against its end, or a slug ("<number>-abc"): part of something else.
    if (next === undefined && touchesAfter(text, last.end) !== null) continue;
    if (shape !== "3-2-4") {
      // Any other grouping (nine unbroken, "3-6", "5-4") only when the words say what it is.
      if (!named || !["9", "3-6", "5-4"].includes(shape) || (i > 0 && groups[i]!.before === "dash") || next?.before === "dash") continue;
      return [at, last.end];
    }
    const sep = part[1]!.before;
    if (part[2]!.before !== sep) continue;
    // Spaces are also how a row of plain numbers is written: those need the words (2026-12-22).
    if (sep !== "dash" && !named) continue;
    // Alone in its run, or set off from the rest by a different separator or a slashed date.
    const alone = (i === 0 || groups[i]!.before !== sep) && (next === undefined || next.before !== sep || text[next.end] === "/");
    if (!alone && sep === "dash") continue;
    if (i > 0 && groups[i]!.before === "dash") continue;
    if (i > 0 && touchesBefore(text, groups[0]!.start) === "hard") continue;
    if (!named && (LABELLED_NOT_SSN.test(before) || NOT_SSN_AFTER.test(lineAfter(text, last.end, 60)))) continue;
    return [at, last.end];
  }
  return null;
}
