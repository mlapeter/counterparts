/**
 * A MADE-UP SET FOR THE CARD AND SSN FAMILIES (`src/core/encode/numbers.ts`).
 * Every value is generated from a seed: nothing here is anybody's number.
 *
 * `FALSE_ALARMS` are numbers that must be kept, drawn as they are issued: an IMEI
 * carries its own Luhn digit, and about one tracking number in ten passes Luhn by
 * chance, as in life. `cardCases` and `ssnCases` must go.
 */

export type Rand = () => number;
export function rng(seed: number): Rand {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = <T>(r: Rand, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!;
const from = (r: Rand, alphabet: string, n: number): string => Array.from({ length: n }, () => pick(r, [...alphabet])).join("");
export const digits = (r: Rand, n: number): string => from(r, "0123456789", n);
const int = (r: Rand, lo: number, hi: number): number => lo + Math.floor(r() * (hi - lo + 1));
const pad = (n: number, w: number): string => String(n).padStart(w, "0");
const same = (s: string): string => s;
const inFours = (s: string): string => s.replace(/(\d{4})(?=\d)/g, "$1 ");

/** The body with the check digit that makes it pass Luhn. */
export function luhnComplete(body: string): string {
  let sum = 0;
  for (let i = 0; i < body.length; i += 1) {
    let d = Number(body[body.length - 1 - i]);
    if (i % 2 === 0) d = d * 2 > 9 ? d * 2 - 9 : d * 2;
    sum += d;
  }
  return body + String((10 - (sum % 10)) % 10);
}

const usPhone = (r: Rand): string => {
  const a = String(int(r, 201, 989));
  const b = String(int(r, 200, 999));
  const c = digits(r, 4);
  return pick(r, [`${a}-${b}-${c}`, `(${a}) ${b}-${c}`, `${a} ${b} ${c}`, `${a}${b}${c}`, `+1 ${a} ${b} ${c}`, `1-${a}-${b}-${c}`, `+1${a}${b}${c}`, `${a}.${b}.${c}`]);
};
const intlPhone = (r: Rand): string =>
  pick(r, [
    `+44 20 ${digits(r, 4)} ${digits(r, 4)}`,
    `+44 7${digits(r, 3)} ${digits(r, 6)}`,
    `+49 1${digits(r, 2)} ${digits(r, 8)}`,
    `+41 44 ${digits(r, 3)} ${digits(r, 2)} ${digits(r, 2)}`,
    `+358 40 ${digits(r, 7)}`,
    `+370 ${digits(r, 3)} ${digits(r, 2)} ${digits(r, 4)}`,
    `+33 6 ${digits(r, 2)} ${digits(r, 2)} ${digits(r, 2)} ${digits(r, 2)}`,
    `+55 11 9${digits(r, 4)}-${digits(r, 4)}`,
    `+86 1${digits(r, 2)} ${digits(r, 4)} ${digits(r, 4)}`,
    `0044 20 ${digits(r, 4)} ${digits(r, 4)}`,
    `+91${digits(r, 10)}`,
  ]);
const uuid = (r: Rand): string => {
  const h = pick(r, ["0123456789abcdef", "0123456789"]);
  return `${from(r, h, 8)}-${from(r, h, 4)}-4${from(r, h, 3)}-${pick(r, ["8", "9"])}${from(r, h, 3)}-${from(r, h, 12)}`;
};
const moment = (r: Rand): string => {
  const at = new Date(Date.UTC(int(r, 1990, 2030), int(r, 0, 11), int(r, 1, 28), int(r, 0, 23), int(r, 0, 59), int(r, 0, 59), int(r, 0, 999)));
  const iso = at.toISOString();
  const ms = String(at.getTime());
  return pick(r, [
    iso.slice(0, 10),
    iso.replace("Z", `${digits(r, 3)}Z`),
    iso.slice(0, 19).replace(/\D/g, ""),
    iso.slice(0, 19).replace(/[T:]/g, " "),
    `${iso.slice(5, 7)}-${iso.slice(8, 10)}-${iso.slice(0, 4)}`,
    ms,
    ms.slice(0, -3),
    `${ms}${digits(r, 3)}`,
    `${ms}${digits(r, 6)}`,
  ]);
};

/** Sentences that say nothing about what the number is. */
const PLAIN = ["We wrote {} down before lunch.", "It was {} in the end.", "Sam sent {} over this morning.", "{} is what the page showed.", "Look at {} again tomorrow."];

export interface NumberKind {
  readonly name: string;
  readonly make: (r: Rand) => string;
  /** Sentences that name it, `{}` where it stands. */
  readonly named: readonly string[];
}

export const FALSE_ALARMS: readonly NumberKind[] = [
  { name: "US phone", make: usPhone, named: ["Call the shop on {}.", "Phone: {}", "Her cell is {}, after six."] },
  { name: "two US phones", make: (r) => `${usPhone(r)} ${usPhone(r)}`, named: ["Phones: {}", "Try {} for the shop."] },
  { name: "international phone", make: intlPhone, named: ["Call the studio on {}.", "WhatsApp: {}", "His number is {}."] },
  { name: "date or timestamp", make: moment, named: ["The run started at {}.", "timestamp: {}", '{"at": {}, "ok": true}'] },
  {
    name: "order number",
    make: (r) => pick(r, [`11${int(r, 1, 4)}-${digits(r, 7)}-${digits(r, 7)}`, digits(r, 10), digits(r, 13), digits(r, 15), digits(r, 16), `${digits(r, 2)}-${digits(r, 5)}-${digits(r, 5)}`, `2000${digits(r, 3)}-${digits(r, 8)}`]),
    named: ["Order number {} shipped.", "order #{}", "The order is {}.", "My order: {}", "Order {} arrived broken."],
  },
  { name: "UPS tracking", make: (r) => pick(r, [`1Z${from(r, "0123456789ABCDEFGHJKLMNPQRSTUVWXYZ", 6)}${digits(r, 10)}`, `1Z${digits(r, 16)}`, `1Z ${digits(r, 3)} ${digits(r, 3)} ${digits(r, 2)} ${digits(r, 4)} ${digits(r, 4)}`]), named: ["UPS tracking {}", "The UPS label says {}."] },
  { name: "FedEx tracking", make: (r) => pick(r, [digits(r, 12), inFours(digits(r, 12)), digits(r, 15), digits(r, 20), `96${digits(r, 20)}`]), named: ["FedEx tracking number: {}", "FedEx has it as {}.", "Tracking for the boots is {}."] },
  { name: "USPS tracking", make: (r) => pick(r, [same, inFours])(pick(r, [`94001${digits(r, 17)}`, `92055${digits(r, 17)}`, `7018${digits(r, 16)}`, `420${digits(r, 5)}9400${digits(r, 18)}`])), named: ["USPS tracking {}", "tracking #: {}", "The parcel is {}."] },
  { name: "other carrier, 16 digits", make: (r) => pick(r, [same, inFours])(digits(r, 16)), named: ["Tracking number {}", "The waybill is {}."] },
  { name: "invoice number", make: (r) => pick(r, [`INV-${digits(r, 8)}`, digits(r, 8), digits(r, 12), digits(r, 14), digits(r, 16), `${digits(r, 3)}-${digits(r, 2)}-${digits(r, 5)}`]), named: ["Invoice {} is unpaid.", "invoice no. {}", "Invoice number is {}."] },
  { name: "ISBN", make: (r) => pick(r, [same, (s: string) => `${s.slice(0, 3)}-${s.slice(3, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}-${s.slice(12)}`])(`${pick(r, ["978", "979"])}${digits(r, 10)}`), named: ["ISBN {}", "The book's ISBN is {}."] },
  { name: "barcode (EAN-13)", make: (r) => `${pick(r, ["40", "45", "49", "50", "54", "36", "87", "00"])}${digits(r, 11)}`, named: ["Barcode {}", "EAN: {}"] },
  { name: "IMEI", make: (r) => luhnComplete(`${pick(r, ["35", "35", "35", "01", "86", "99"])}${digits(r, 12)}`), named: ["IMEI: {}", "The phone's IMEI is {}."] },
  { name: "IMEISV", make: (r) => `35${digits(r, 14)}`, named: ["IMEISV {}"] },
  { name: "bank routing", make: (r) => `${pad(int(r, 1, 32), 2)}${digits(r, 7)}`, named: ["Routing number {}", "The routing is {}, account to follow."] },
  { name: "bank account", make: (r) => digits(r, int(r, 8, 12)), named: ["Account number {}", "Deposit it to {}."] },
  { name: "IBAN", make: (r) => pick(r, [`DE${digits(r, 20)}`, `DE${digits(r, 2)} ${inFours(digits(r, 18))}`, `FR${digits(r, 2)} ${inFours(digits(r, 23))}`, `GB${digits(r, 2)} NWBK ${inFours(digits(r, 14))}`]), named: ["IBAN {}", "Send it to {}."] },
  { name: "git sha", make: (r) => from(r, "0123456789abcdef", pick(r, [7, 8, 12, 40, 64])), named: ["Fixed in {}.", "commit {}", "Merged as {} on master."] },
  { name: "our own ids", make: (r) => pick(r, [`mem_${from(r, "0123456789abcdef", 12)}`, `mem_${digits(r, 16)}`, `prp_${digits(r, 12)}`, `pair_${digits(r, 15)}`, `log:${uuid(r)}#4-9`]), named: ["updates: {}", "See {} for the rest."] },
  { name: "session id (uuid)", make: uuid, named: ["session {}", "Session id: {}"] },
  { name: "chat message id", make: (r) => digits(r, pick(r, [17, 18, 19])), named: ["message id {}", '"id": {}'] },
  { name: "number in code", make: (r) => pick(r, [`0x${digits(r, 16)}`, `${digits(r, 16)}n`, `0.${digits(r, 16)}`, `${int(r, 1, 999)}.${digits(r, 15)}`, `user_${digits(r, 16)}`, "1_000_000_000_000", "9007199254740991", `/orders/${digits(r, 16)}/edit`, `id=${digits(r, 16)}`]), named: ["const n = {};", "`{}` is the seed.", "expect(x).toBe({})"] },
  { name: "coordinates", make: (r) => pick(r, [`${(r() * 180 - 90).toFixed(6)}, ${(r() * 360 - 180).toFixed(6)}`, `${(r() * 180 - 90).toFixed(14)},${(r() * 360 - 180).toFixed(13)}`, `${(r() * 90).toFixed(15)} ${(r() * 180).toFixed(14)}`]), named: ["The trailhead is at {}.", "lat/long {}"] },
  { name: "price or big count", make: (r) => pick(r, [`$${int(r, 1, 999)},${digits(r, 3)},${digits(r, 3)}`, `${int(r, 1, 999)},${digits(r, 3)},${digits(r, 3)},${digits(r, 3)},${digits(r, 3)}`, `$${digits(r, 6)}.${digits(r, 2)}`]), named: ["It cost {}.", "The total was {}."] },
  { name: "four 4-digit numbers", make: (r) => [0, 0, 0, 0].map(() => int(r, 1000, 9999)).join(" "), named: ["Readings: {}", "| {} |"] },
  { name: "part number 3-2-4", make: (r) => `${digits(r, 3)}-${digits(r, 2)}-${digits(r, 4)}`, named: ["Part number {}", "SKU {}", "model {}"] },
  { name: "three numbers, 3-2-4", make: (r) => `${int(r, 100, 999)} ${int(r, 10, 99)} ${int(r, 1000, 9999)}`, named: ["Sizes: {}", "| {} |", "It printed {} and stopped."] },
  { name: "ZIP+4 and EIN", make: (r) => pick(r, [`${digits(r, 5)}-${digits(r, 4)}`, `${digits(r, 2)}-${digits(r, 7)}`]), named: ["ZIP {}", "The EIN is {}."] },
  { name: "nine digits", make: (r) => digits(r, 9), named: ["Ticket {}", "The meter read {}.", "We had {} rows."] },
  { name: "random 13 to 19 digits", make: (r) => digits(r, int(r, 13, 19)), named: ["Reading {}", "The value was {}."] },
  { name: "random 16 digits", make: (r) => digits(r, 16), named: ["Reading {}", "The value was {}."] },
];

/** `n` sentences holding one number of a kind; `bare`: nothing beside it says what it is. */
export function falseAlarmCases(kind: NumberKind, n: number, bare: boolean): string[] {
  const r = rng(1000 + FALSE_ALARMS.indexOf(kind) * 7 + (bare ? 3 : 0));
  return Array.from({ length: n }, () => pick(r, bare ? PLAIN : kind.named).replace("{}", kind.make(r).replace(/\$/g, "$$$$")));
}

/** Network, prefix, length and printed groups, as issued. */
const ISSUED: readonly (readonly [string, string, readonly number[]])[] = [
  ["Visa", "4", [4, 4, 4, 4]],
  ["Mastercard", "53", [4, 4, 4, 4]],
  ["Mastercard 2-series", "2412", [4, 4, 4, 4]],
  ["American Express", "34", [4, 6, 5]],
  ["American Express", "37", [4, 6, 5]],
  ["Discover", "6011", [4, 4, 4, 4]],
  ["Discover", "65", [4, 4, 4, 4]],
  ["JCB", "3541", [4, 4, 4, 4]],
  ["Diners Club", "36", [4, 6, 4]],
  ["Diners Club", "3056", [4, 6, 4]],
  ["UnionPay", "6221", [4, 4, 4, 4]],
  ["UnionPay", "6217", [4, 4, 4, 4, 3]],
  ["Maestro", "6759", [4, 4, 4, 4]],
];
const CARD_SAID = [
  "My card is {}.",
  "Card number: {}, exp 04/29, cvv 123",
  "Use {} for the booking.",
  "The visa, the one that ends the usual way: {}",
  "{}",
  "Pay with {} 04/29 123",
  "Here it is again {} thanks",
  "card={}",
  "I put the {} one on the account.",
  "Sam read out {} over the phone.",
];
export function cardCases(n: number): { text: string; value: string; network: string }[] {
  const r = rng(77);
  return Array.from({ length: n }, () => {
    const [network, prefix, groups] = pick(r, ISSUED);
    const pan = luhnComplete(prefix + digits(r, groups.reduce((a, b) => a + b, 0) - prefix.length - 1));
    const sep = pick(r, ["", "", " ", "-"]);
    let at = 0;
    const value = groups.map((g) => pan.slice(at, (at += g))).join(sep);
    return { text: pick(r, CARD_SAID).replace("{}", value), value, network };
  });
}

const SSN_SAID = [
  "My SSN is {}.",
  "SSN: {}",
  "Her social security number is {}, for the form.",
  "my social is {}",
  "{} is my social security number",
  "Social Security #{}",
  "ssn={}",
  "The SSN on file: {}",
  "My SSN for the lease is {}.",
];
const SSN_BARE = ["It's {}.", "{}", "Sam wrote {} on the form.", "He gave {} and 04/12/1970."];
/** `named` false: the dashed or spaced form only, with no word that says what it is. */
export function ssnCases(n: number, named: boolean): { text: string; value: string }[] {
  const r = rng(named ? 88 : 89);
  return Array.from({ length: n }, () => {
    const area = int(r, 1, 899);
    const parts = [pad(area === 666 ? 667 : area, 3), pad(int(r, 1, 99), 2), pad(int(r, 1, 9999), 4)];
    const value = parts.join(pick(r, named ? ["-", " ", ""] : ["-", " "]));
    return { text: pick(r, named ? SSN_SAID : SSN_BARE).replace("{}", value), value };
  });
}
