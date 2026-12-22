/**
 * The secrets gate. THE NON-ABLATABLE ONE.
 *
 * CONTRACT §5 G1: no off switch, no A/B arm, no bypass. *A prompt is not exempt
 * from the gate.* Three things enforce that here, none of them a comment:
 *
 *   1. **No function in this file takes an options object.** There is no
 *      parameter that could carry a disable flag, so no caller can pass one.
 *   2. **`SecretsGateStatus` cannot spell `stood-down`** (types.ts) — the
 *      disabled state is not representable in the telemetry type.
 *   3. **Every text-returning export of `encode/` runs this scan on its OUTPUT**,
 *      regardless of call order, so a caller that reaches past the battery still
 *      cannot get an unredacted string out of the module.
 *
 * Brain analog: NONE. §2 of the contract names this the deliberate deviation —
 * the brain has no interlock that refuses to encode a credential.
 *
 * The incident this is paid for: v1's secrets gate worked on the steady-state
 * path and the MIGRATION PATH BYPASSED IT; three live Google API keys landed in
 * the store across 17 traces (scar §7a). The `google-api-key` family below is
 * that key's own shape.
 *
 * Telemetry rule: findings carry FAMILY and COUNT and nothing else. The secret is
 * never logged and never HASHED — a low-entropy credential's hash is reversible
 * (store §16 G9), so `hashText(secret)` would be the leak wearing a disguise.
 */

import { cardNumberAt, ssnAt } from "./numbers.js";
import type { SecretFinding } from "./types.js";

export const REDACTION_MARK = "[REDACTED:";

/** Matches a placeholder this module wrote. Used to keep redaction idempotent. */
export const REDACTION_RE = /\[REDACTED:[a-z0-9-]+\]/g;

export interface SecretPattern {
  family: string;
  re: RegExp;
  /** Which capture group holds the credential. 0 = the whole match. */
  value: number;
  /**
   * Redact every OTHER occurrence of a value this pattern captured, anywhere in
   * the text. For a credential caught by its context — a name, a nearby key id
   * — whose second copy has no context of its own (PR #189 review, M3; for
   * every family that has a name, re-review R4). See `propagatable`.
   */
  propagate?: boolean;
  /**
   * The false-positive guard that a regular expression cannot say clearly: a
   * match whose VALUE is a setting rather than a secret — a small number, a
   * boolean, a code reference, a type annotation — is left exactly as it was
   * and not counted (re-review R6). Given the value, the whole match and the
   * NAME it was caught under. It can only ever make the gate redact LESS for a
   * match its own family already made, never skip a family.
   */
  skip?: (value: string, match: string, name: string) => boolean;
  /**
   * For a family whose VALUE a regular expression cannot bound (SX1, a password
   * in a sentence): `re` finds only the anchor, and this reads the text after it,
   * returning the `[start, end)` to redact, or null for nothing. When present,
   * `value` and `skip` are not used.
   */
  extent?: (m: RegExpExecArray, text: string) => [number, number] | null;
  /** With `extent`: only a captured value this accepts is carried to its other copies. */
  propagateIf?: (value: string) => boolean;
  /** Why this family exists — lineage where there is any. */
  why: string;
}

/** Never match a placeholder we already wrote. */
const NOT_REDACTED = "(?!\\[REDACTED:)";

/**
 * The URL scheme's tail, BOUNDED. `[a-z][a-z0-9+.-]*://` retried at every word
 * boundary of a long hyphen- or dot-rich lowercase run is O(n²): the star eats
 * to the end of the run and backtracks looking for `://` from each start —
 * measured 744ms at 32KB, ~3s at 64KB, minutes at 512KB, inside the one gate
 * that has no off switch (replay review 2026-08-26, PR-1 follow-up; parallel-run
 * precondition §5.3). No registered URI scheme is longer than 32 characters,
 * so the bound changes what the family matches for no real URL.
 */
const SCHEME_TAIL = "[a-z0-9+.-]{0,32}";
/**
 * An AWS secret access key's SHAPE: exactly 40 characters of base64's alphabet,
 * fenced by lookarounds (`/`, `+` and `=` are not word characters, so `\b` would
 * not fence it), carrying at least one upper- and one lower-case letter. Only
 * ever used beside a context anchor — never on its own.
 *
 * Two kinds of PATH are not taken for one even beside a key id (review m8): a
 * run straight after `~` or `.` (`~/…`, `./…`, the path after a host name), and
 * a run that starts at a well-known absolute root (`/Users/…`, `/home/…`). A
 * secret that begins with one of those roots is a one-in-64⁶ event; a bare
 * leading `/` is NOT excluded, because one real secret in 64 begins with one.
 */
const AWS_SECRET_SHAPE =
  // Fenced by "no base64 character, `~` or `.` before" — OR straight after an
  // `identifier=`, so `key=S` and `sk=S` beside a key id are the pair's first
  // copy too (re-review R2).
  "(?:(?<![A-Za-z0-9/+=~.])|(?<=(?:^|[^A-Za-z0-9/+=~.])[A-Za-z_][A-Za-z0-9_]{0,40}=))" +
  NOT_REDACTED +
  "(?!/(?:Users|home|usr|var|tmp|opt|etc|private|Volumes|mnt|srv|root|Library|Applications|System)/)" +
  "(?=[A-Za-z0-9/+=]{0,39}[A-Z])(?=[A-Za-z0-9/+=]{0,39}[a-z])(?=[A-Za-z0-9/+=]{40}(?![A-Za-z0-9/+=]))";
const AWS_SECRET_TOKEN_AFTER_ID =
  AWS_SECRET_SHAPE + "(?<=\\[REDACTED:aws-access-key-id\\][\\s\\S]{0,200})([A-Za-z0-9/+=]{40})";
const AWS_SECRET_TOKEN_BEFORE_ID =
  AWS_SECRET_SHAPE + "([A-Za-z0-9/+=]{40})(?=[\\s\\S]{0,200}\\[REDACTED:aws-access-key-id\\])";

/**
 * IS THIS VALUE A SETTING RATHER THAN A SECRET? The catch-all's guard (review M5,
 * re-review R6), in code rather than in a lookahead nobody could read:
 *
 *   - a boolean or a null word (`true`, `none`, `undefined`, …);
 *   - a NUMBER — except under a password-shaped name, where six digits or more
 *     is a PIN or a numeric password and stays redacted (`input_token = 123456`
 *     is a setting; `DB_PASSWORD=12345678` is not);
 *   - unquoted, a CODE REFERENCE: a dotted, indexed or called identifier
 *     (`self._refresh`, `settings.DB_PASSWORD`, `Optional[str]`,
 *     `os.environ["X"]`) — a real secret has no `.x` attribute and no brackets;
 *   - unquoted and after a `:`, a TYPE NAME: a builtin (`str`, `bytes`, …), a
 *     pydantic secret type, or a CamelCase word of letters only (`SecretStr`) —
 *     `db_password: SecretStr` is an annotation. After `=` the CamelCase rule
 *     does not apply: a bare word assigned is a value;
 *   - unquoted, under a non-password name, an identifier assigned to an
 *     identifier (`pad_token` set to `eos_token`): snake_case or camelCase words, letters
 *     only. No literal, no digit — nothing a secret looks like.
 *
 * It can only make a family redact LESS on a match that family already made.
 */
const PLAIN_WORDS = /^(?:true|false|null|none|nil|yes|no|on|off|undefined)$/i;
// The first identifier carries no digit (`self`, `os`, `settings`, `config`) — a
// password like `hunter2.x` is not taken for a reference — and a trailing `[` or
// `(` is allowed because the value class stops at a quote (`os.environ["X"]`).
const CODE_REFERENCE =
  /^[A-Za-z_$][A-Za-z_$]*(?:(?:(?:\.|::|->)[A-Za-z_$][A-Za-z0-9_$]*|\[[^\]\n]{0,60}\]|\([^)\n]{0,80}\))+[[(]?|[[(])[,;]?$/;
const TYPE_NAME =
  /^(?:str|int|bytes|bool|float|dict|list|tuple|set|object|Any|None|SecretStr|SecretBytes|string|number|boolean|[A-Z][a-z]+(?:[A-Z][a-z0-9]*)+)[,;]?$/;
const PASSWORD_NAME = /(?:password|passwd|passcode|pwd|pw|passphrase|pass)$/i;
// A bare identifier assigned to a credential-looking name (`pad_token` set to `eos_token`):
// letters only, joined by underscores or camelCase humps, no digit. A real secret
// has digits or no word structure; `hunter2x` and `abcdefghijkl` stay values.
// It must END in an identifier word (token, key, id), so a passphrase
// (`correct_horse_battery`) stays redacted; never an ALL-CAPS name (env vars) and
// never after `:` (YAML) — only a code assignment with `=`.
const IDENTIFIER_WORD_END = /(?:^|_)(?:token|tokens|key|keys|id|ids)$|[a-z](?:Token|Tokens|Key|Keys|Id|Ids)$/;
// No word over twelve letters: `hf_abcdefghijklmnopqrstu` is a token with a prefix.
const BARE_IDENTIFIER = /^(?:[a-z]{1,12}(?:_[a-z]{1,12})+|[a-z]{1,12}(?:[A-Z][a-z]{1,11})+)$/;

const KEY_FILE = /^([\w./~-]+)\.(?:pem|key|p12|pfx|crt|cer|der|jks)$/i;
/** A key FILE, by its shape: a path (has a `/`, or starts `./` `~/`), or a short
 *  word-structured name (`server.key`) with no digit and no long alphanumeric run. */
function isKeyFilePath(v: string): boolean {
  const m = KEY_FILE.exec(v);
  if (!m) return false;
  if (v.includes("/")) return true;
  return /^[A-Za-z_-]{1,40}(?:\.[A-Za-z_-]+)*$/.test(m[1]!);
}

function isSetting(value: string, match: string, name: string): boolean {
  const quoted = /^["']/.test(value);
  const v = quoted ? value.slice(1, -1) : value.replace(/[,;]+$/, "");
  if (PLAIN_WORDS.test(v)) return true;
  if (/^[+-]?\d+(?:\.\d+)?$/.test(v)) {
    return !(PASSWORD_NAME.test(name) && v.replace(/\D/g, "").length >= 6);
  }
  // A key FILE is a path, not the key: `private_key = "keys/a.pem"`.
  if (!PASSWORD_NAME.test(name) && isKeyFilePath(v)) return true;
  if (quoted) return false;
  if (CODE_REFERENCE.test(v)) return true;
  if (
    // `*_pass` names are skipped only for another `*_pass` (`first_pass` set to `second_pass`).
    (!PASSWORD_NAME.test(name) || (/pass$/i.test(name) && /(?:_|[a-z])[Pp]ass$/.test(v))) &&
    BARE_IDENTIFIER.test(v) &&
    (IDENTIFIER_WORD_END.test(v) || /pass$/i.test(name)) &&
    name !== name.toUpperCase() &&
    /^[^:=]*=/.test(match.slice(name.length))
  ) {
    return true;
  }
  const sep = /[:=]/.exec(match.slice(name.length))?.[0];
  return sep === ":" && TYPE_NAME.test(v);
}

/** The separators a name may be followed by in the catch-all: `=`/`:` (with a
 *  closing quote allowed first — the JSON form), or a hard-coded fallback after
 *  `||`/`??` (`process.env.API_TOKEN || "…"`). NOT the `, "…"` of a getenv
 *  default: here, with names as common as `token` and `secret`, it matched every
 *  JSON array of strings and every `"family":"…-key","count"` telemetry row. The
 *  strict AWS family keeps it, where the value itself must look like a key. */
const ASSIGNED_SEPARATOR = "(?:[\"']?\\s*[:=]|\\s*(?:\\|\\||\\?\\?))\\s*";
/** Never a placeholder, quoted or not. */
const NOT_A_PLACEHOLDER = "(?![\"']?\\[REDACTED:)";
/** A password: four characters or more, and `,` / `;` may be part of it. */
const PASSWORD_VALUE = "(\"[^\"\\n]{4,}\"|'[^'\\n]{4,}'|[^\\s\"'\\n]{4,})";
/** Any other credential: six or more, and a `,` or `;` ends it. */
const CREDENTIAL_VALUE = "(\"[^\"\\n]{4,}\"|'[^'\\n]{4,}'|[^\\s\"'\\n,;]{6,})";

/**
 * A KEY OR TOKEN BY NAME (P8 lane S review, widened in lane S2): the names, with
 * `key` alone only because the value must also look like one.
 */
const NAMED_KEY_NAME =
  "(?:api[ \\t_-]?key|api[ \\t_-]?token|access[ \\t_-]?(?:key|token)|auth[ \\t_-]?token|secret[ \\t_-]?key|private[ \\t_-]?key|client[ \\t_-]?secret|signing[ \\t_-]?(?:key|secret)|license[ \\t_-]?key|token|secret|key)";
/** "for stripe", "of the prod account": up to three words between the name and its connector. */
const NAMED_KEY_FOR = "[ \\t]+(?:for|of|to|on)[ \\t]+(?:[\\p{L}\\p{N}._-]{1,30}[ \\t]+){0,2}[\\p{L}\\p{N}._-]{1,30}";
/**
 * What a key looks like: twenty or more key characters holding a letter and a
 * digit, or thirty-two or more with neither required (a long all-letter token),
 * captured as group 1.
 */
const NAMED_KEY_VALUE =
  "((?=[A-Za-z0-9_\\-+/=.]*\\d)(?=[A-Za-z0-9_\\-+/=.]*[A-Za-z])[A-Za-z0-9_\\-+/=.]{20,}|[A-Za-z0-9_\\-+/=]{32,})";

/**
 * DOES A VALUE NAMED ONLY "KEY" LOOK LIKE ONE (lane S2; tightened in the fix round
 * of #965): one unbroken run of letters and digits (`+` and `=` allowed), not a
 * git hash, and not a path, a branch or an
 * identifier after the word "key" ("the key is docs/x.md", "sort key:
 * created_at_desc_2026")? No `/` (a path or a branch; AWS's secret keys have
 * their own family), and a run of letters and digits with no separator in it:
 * sixteen or more holding both, or thirty-two or more of either. Pure.
 */
/** The name before the value is only "key" (no api, access, token, secret …): then the value must be `keyShaped`. */
function bareKey(match: string, value: string): boolean {
  const at = match.lastIndexOf(value);
  const head = at < 0 ? match : match.slice(0, at);
  return !/(?:api|access|auth|secret|client|private|signing|license|token)/i.test(head);
}

function keyShaped(value: string): boolean {
  // One unbroken run: an identifier with parts ("transcripts_v3_9f…", "mem_01HQX…")
  // or a path is not a key under a bare name; nor is a git commit's hash.
  if (!/^[A-Za-z0-9+=]+$/.test(value)) return false;
  if (/^(?:[0-9a-f]{7,40}|[0-9a-f]{64})$/i.test(value)) return false;
  for (const run of value.match(/[A-Za-z0-9]+/g) ?? []) {
    if (run.length >= 32) return true;
    if (run.length >= 16 && /\d/.test(run) && /[A-Za-z]/.test(run)) return true;
  }
  return false;
}

/**
 * A PASSWORD NAMED IN A SENTENCE (SX1, 2026-11-09). "my password is <value>",
 * "the wifi password's <value>", "pw for the router is <value>", "passcode <digits>":
 * none has a `:` or `=` straight after the name, so the catch-all above never saw
 * them, and a reviewer's sentence was kept word for word in the memory and the raw
 * buffer. This family takes the VALUE only and keeps the sentence ("my wifi
 * password is [REDACTED:password]"), so the memory still says a password exists.
 *
 * Two halves. A regular expression finds the ANCHOR: a name, an optional short
 * clause ("for the router", "I gave you"), and a connector. Then `proseValue`
 * reads the text after it, in code, and decides how much of it is the value —
 * one token, a quoted run, a run of capitalised words, or a passphrase to the end
 * of its clause — or that it is a word of the sentence and nothing is taken.
 * A regex cannot say "a lowercase word followed by more words is the sentence"
 * clearly; code can. The fix round of #788 (an adversarial review: 26 of 53
 * phrasings leaked, 28 of 97 ordinary sentences were cut) is why.
 *
 * The costs are not symmetric: a missed password is stored (on a server, for a
 * hosted person); a false positive costs one word of a sentence ABOUT passwords.
 * Where the choice is between the two, this takes the word.
 *
 * Every group is bounded, and nothing crosses a line except a value that starts
 * on the next line and looks like a secret (two O(n²) incidents above).
 */
/**
 * WHAT A CODE OPENS (REDACT2, 2026-12-19): a door, lock, gate, alarm, keypad, garage or
 * backup code given with its digits is a credential. These words get the wider value
 * shape (`accessCode`) and the value said first ("4821 is the gate code"). `area`, `zip`,
 * `error`, `promo` and `status` are not here: those codes are not keys. SX1's other code
 * words (safe, entry, access, building, locker) keep SX1's own shape: "building code
 * 1926-501" is a regulation.
 */
const ACCESS_CODE_WORDS = "door|gate|garage|alarm|lock|lockbox|lock[ -]box|keypad|backup|back-up";
const ACCESS_CODE_NAME = new RegExp(`^(?:${ACCESS_CODE_WORDS})[ -]codes?$`);

/**
 * AN ACCESS CODE'S VALUE (REDACT2): digits, maybe in groups ("7731-22", "1-2-3-4"), maybe after a `#` or before a `#` / `*` (keypads have both), four to
 * sixteen digits in all. Letters are not taken: "promo code SAVE20" is not a lock.
 */
function accessCode(token: string): boolean {
  if (!/^#?\d{1,12}(?:[-–]\d{1,8}){0,5}[#*]?$/.test(token)) return false;
  const digits = token.replace(/\D/g, "").length;
  return digits >= 4 && digits <= 16 && !dateShaped(token);
}

/**
 * A DATE OR A RANGE OF YEARS, not a code: "2026-12-19", "12-19-2026", "19-12-2026",
 * "2024-2025", "2024-25". A bare year after a code word is still taken, as SX1 did
 * ("the garage door code is 1975"): four digits there are more often a code than a year.
 */
function dateShaped(token: string): boolean {
  const t = token.replace(/^#|[#*]$/g, "");
  const MONTH = "(?:0?[1-9]|1[0-2])";
  const DAY = "(?:0?[1-9]|[12]\\d|3[01])";
  const YEAR = "(?:19|20)\\d\\d";
  if (new RegExp(`^(?:${YEAR}[-–]${MONTH}[-–]${DAY}|${MONTH}[-–]${DAY}[-–]${YEAR}|${DAY}[-–]${MONTH}[-–]${YEAR})$`).test(t)) return true;
  const range = /^((?:19|20)\d\d)[-–]((?:19|20)\d\d|\d\d)$/.exec(t);
  if (range === null) return false;
  const from = Number(range[1]);
  const to = range[2]!.length === 2 ? Math.floor(from / 100) * 100 + Number(range[2]) : Number(range[2]);
  return to > from && to - from <= 50;
}

/** One access code at the start of a slice, ended by a space, a comma, a stop or the end. Bounded. */
const CODE_TOKEN = /^(#?\d[\d\-–]{0,30}[#*]?)(?![^\s,.;:)!?])/;
/** A bullet or a list number before a code on its own line: "- 1234", "• 1234", "1. 1234". */
const CODE_BULLET = /^[ \t]*(?:[-*•]|\d{1,2}[.)])[ \t]+/;
/** How many steps one run may take (a step is a code, or a line of codes); a longer list keeps the rest. */
const CODE_RUN_MAX = 64;

/** A code's shape, digits as `d`: "1234-5678" is `dddd-dddd`. Carried codes must match the first. */
const codeShape = (token: string): string => token.replace(/^#|[#*]$/g, "").replace(/\d/g, "d");
const BARE_YEAR = /^#?(?:19|20)\d\d$/;
const PHONE_SHAPED = /^(?:\d{3}[-–]\d{4}|\d{3}[-–]\d{3}[-–]\d{4})$/;

/** A code carried in a run after the first: an access code of the first's shape, never phone-shaped. */
function carried(token: string, shape: string): boolean {
  return accessCode(token) && codeShape(token) === shape && !PHONE_SHAPED.test(token);
}

/** A run being read: where each code ends, and whether it is a bare year (trimmed from the end). */
type CodeEnd = { end: number; year: boolean };

/**
 * A LINE THAT HOLDS ONLY CODES (REDACT2), from `at`: an optional bullet, then codes of one
 * shape separated by spaces or commas, nothing else. Its first code sets the shape when
 * `shape` is null. The start, the codes' ends and the shape, or null.
 */
function codeLine(text: string, at: number, shape: string | null): { start: number; ends: CodeEnd[]; shape: string } | null {
  const seg = text.slice(at, at + 200);
  const nl = seg.search(/\r?\n|\r/);
  const line = nl < 0 ? seg : seg.slice(0, nl);
  const off = CODE_BULLET.exec(line)?.[0].length ?? 0;
  let start = -1;
  let want = shape;
  const ends: CodeEnd[] = [];
  for (const m of line.slice(off).matchAll(/[^\s,]+/g)) {
    const core = m[0].replace(/[.;]$/, "");
    if (want === null ? !accessCode(core) || PHONE_SHAPED.test(core) : !carried(core, want)) return null;
    want ??= codeShape(core);
    if (start < 0) start = at + off + m.index;
    ends.push({ end: at + off + m.index + core.length, year: BARE_YEAR.test(core) });
  }
  return start < 0 || want === null ? null : { start, ends, shape: want };
}

/**
 * WHERE A RUN OF CODES ENDS (REDACT2), for a list only (a plural "codes", or a list opened
 * by a colon and a line break or a bullet): after the first code at `end`, more codes of its
 * shape on the same line (by spaces, commas, ";", "and", "or", "&"), and following lines that
 * hold only such codes, bulleted or numbered ("backup codes:\n1234 5678\n9012 3456"). A code
 * with a word after it is the sentence ("1500 people"), and bare years at the end of a run are
 * left ("…, 1999, 2000 were the years"). Bounded: at most `CODE_RUN_MAX` steps.
 */
function codeRun(text: string, end: number, shape: string): number {
  const ends: CodeEnd[] = [{ end, year: false }];
  let at = end;
  for (let n = 0; n < CODE_RUN_MAX; n += 1) {
    const same = /^[ \t]*[,;]?[ \t]*(?:(?:and|or|&)[ \t]+)?/.exec(text.slice(at, at + 16))?.[0] ?? "";
    const from = at + same.length;
    const tok = CODE_TOKEN.exec(text.slice(from, from + 40));
    if (same.length > 0 && tok !== null && carried(tok[1]!, shape)) {
      const after = text.slice(from + tok[1]!.length, from + tok[1]!.length + 24);
      // "1500 people", "2000 kids": a word after the number makes it the sentence's.
      if (/^[ \t]+\p{L}/u.test(after) && !/^[ \t]+(?:and|or)(?![\p{L}\p{N}_])/u.test(after)) break;
      at = from + tok[1]!.length;
      ends.push({ end: at, year: BARE_YEAR.test(tok[1]!) });
      continue;
    }
    const brk = /^[ \t]*[,;]?[ \t]*(?:\r?\n|\r)[ \t]*/.exec(text.slice(at, at + 24));
    const next = brk === null ? null : codeLine(text, at + brk[0].length, shape);
    if (next === null) break;
    ends.push(...next.ends);
    at = next.ends[next.ends.length - 1]!.end;
  }
  while (ends.length > 1 && ends[ends.length - 1]!.year) ends.pop();
  return ends[ends.length - 1]!.end;
}

const PROSE_NAME =
  "(password|passwd|pasword|passwrod|passowrd|passcode|" +
  // seed and recovery phrases: the highest-value secret a crypto user says
  "(?:seed|recovery|mnemonic|backup|secret)[ -](?:phrase|words)|mnemonic|" +
  "pass[ -]?phrase|pass[ -]code|pin(?:[ -](?:code|number))?|pw|" +
  // `pwd` only in a possessive or a "the pwd for X" frame: alone it is the working directory.
  // Every lookbehind here sits AFTER its word and is bounded: one before a word ran at every
  // position of a long run of spaces (43 s at 200 KB, caught by the scaling check).
  "pwd(?<=(?:my|our|your|his|her|their|the)[ \\t]+(?:[\\p{L}\\p{N}'’-]{1,20}[ \\t]+)?pwd)|" +
  // `pass:` only where a field starts (a line, or after `,` `;` `/` `|` `(`): "first pass: 74%" is prose.
  "pass(?<=(?:^|[\\n,;/|(])[ \\t]{0,8}pass)(?=[ \\t]*:)|" +
  `(?:${ACCESS_CODE_WORDS}|safe|entry|access|building|locker)[ -]codes?|` +
  "(?:locker|lock|safe|bike)[ -]comb(?:o|ination)|wi-?fi[ -]key|" +
  "contraseña|contrasena|mot de passe|mdp|passwort|kennwort|senha)";
const PROSE_BEFORE = "(?<![\\p{L}\\p{N}_])";
const PROSE_AFTER = "(?![\\p{L}\\p{N}_])";
/** is / was, in five languages (and a typo), as a whole word. */
const PROSE_VERB = "(?:is|iz|was|are|were|es|est|ist|war|é|era)(?![\\p{L}\\p{N}])";
/** A word of the clause before the connector: never the connector itself. A card or an SSN already taken out
 *  counts as one, so "my pin for the card <card> is <digits>" still gives up the PIN. */
const PROSE_WORD = `(?:\\[REDACTED:(?:card-number|ssn)\\]|(?!${PROSE_VERB})[^\\s.,;:!?"'\`“”‘’|[\\]]{1,40})`;
/** "for the wifi", "to my laptop", "for wifi at moms house": a preposition and up to four words, on one line. */
const PROSE_FOR = `[ \\t]+(?:for|to|on|of|at|in|with|from)[ \\t]+(?:${PROSE_WORD}[ \\t]+){0,3}${PROSE_WORD}`;
/** "I use", "we set", "I gave you" (and then, optionally, "for gmail"). */
const PROSE_WHO =
  "[ \\t]+(?:i|we|you|they|he|she)[ \\t]+" +
  "(?:use|used|set|picked|chose|have|had|got|gave|sent|told|shared|made|created|mentioned|wrote)" +
  `(?:[ \\t]+(?:you|me|him|her|them|us))?(?:${PROSE_FOR})?`;
/** An aside between the name and its verb: ", if you need it," / "(case sensitive)". Starts with a letter, so ", 5512," is a value. */
const PROSE_ASIDE = "[ \\t]*(?:,[ \\t]*\\p{L}[^,\\n]{0,40},|\\([ \\t]*\\p{L}[^)\\n]{0,40}\\))";
const PROSE_ADVERB =
  "(?:[ \\t]+(?:now|currently|still|just|actually|simply|literally|basically|probably|always|like|kinda|honestly)){0,3}";
/** The connector, captured whole (group 2) so `proseValue` can tell which one it was. */
const PROSE_CONNECTOR =
  "(" +
  // is / was, in five languages (and a typo), then "now", "set to", "the word"
  "[ \\t]+" +
  PROSE_VERB +
  "(?:[ \\t]*:)?" +
  PROSE_ADVERB +
  "(?:[ \\t]+(?:set|changed|updated|reset)[ \\t]+to)?(?:[ \\t]+the[ \\t]+(?:word|phrase|string|number))?" +
  // the contraction: "the wifi password's <value>"
  "|[ \\t]*['’]s" +
  // a colon after a short clause: "password for the router: <value>"
  "|[ \\t]*:" +
  // an arrow, a spaced dash, a table cell, a comma, a question mark ("password? it's <value>")
  "|[ \\t]*(?:->|=>|→)|[ \\t]+[-–—]|[ \\t]*\\||[ \\t]*,|[ \\t]*\\?(?:[ \\t]+it(?:['’]s|[ \\t]+is))?" +
  // "changed my password to <value>": `to`, only after a word that changes it
  "|(?<=\\b(?:change|changed|changing|set|reset|update|updated|switched)\\b[^\\n.]{0,40})[ \\t]+to" +
  // no verb at all: "pw <value>", "PIN <digits>", or the value alone on the next line
  "|(?=[ \\t\\r\\n]))" +
  // then the gap before the value: on this line, or ONE line break
  "([ \\t]*(?:\\r?\\n[ \\t]*)?)";

/** Ordinary grammar words: never a value. Four letters or more. */
const PROSE_GRAMMAR = new Set(
  (
    "that this these those what which where when there here your their mine yours ours theirs " +
    "into onto from with without under inside behind about like than then also just only even " +
    "still again already never always often usually really quite very pretty kind sort none " +
    "some each every both either neither enough more most less least much many being been " +
    "something nothing anything everything someone somewhere elsewhere another other whatever " +
    "because cause unless until since while after before above below later gone back same kinda " +
    "four five seven eight nine three eleven twelve twenty thirty forty fifty sixty hundred " +
    "mein meine minha"
  ).split(/\s+/),
);
/** Function words: a run of words holding one is a sentence, not a passphrase ("mandatory for every export"). */
const PROSE_FUNCTION = new Set(
  (
    "a an the i me my you your we our us it its he she him her his they them their to of in on at for from " +
    "with by if or and but so as than then when while because is are was were be been am do does did not no " +
    "can will would should could this that these those there here what which who whom where why how per via"
  ).split(/\s+/),
);
/** What a password IS, in a sentence about one. Kept short on purpose: the shape rules below do most of it. */
const PROSE_STOP = new Set(
  (
    "required mandatory optional needed necessary wrong incorrect correct right invalid valid " +
    "empty blank missing null expired stale weak strong secure insecure safe unsafe good fine " +
    "okay great bad simple easy hard long short complex random unique default temporary weird " +
    "known unknown visible case sensitive loose stuck ready available unavailable plaintext cleartext " +
    "lowercase uppercase length strength hash complexity requirement requirements rule rules policy " +
    "format field expiry expiration manager hint prompt entropy history characters chars value salt " +
    "secret private public personal different new old current problem issue thing part step reset " +
    "change login sign see " +
    "falsch richtig leer erforderlich incorrecta incorrecto correcta correcto vacía vacia " +
    "obligatoria requerida faux fausse vide obligatoire errada vazia obrigatória"
  ).split(/\s+/),
);
/** Irregular past participles: "the password is sent / written / kept / read …". */
const PROSE_PARTICIPLE = new Set(
  (
    "sent written kept shown stolen given read known hidden taken made held told found lost broken " +
    "chosen forgotten done seen bought paid built spent shot left meant drawn grown thrown worn torn " +
    "sworn bound wound hung stuck struck spun split shut spread cast"
  ).split(/\s+/),
);
/** The same, with a prefix: "overwritten", "rewritten", "unbroken". */
const PROSE_PARTICIPLE_END = /^\p{L}{2,6}(?:written|stolen|given|shown|taken|chosen|broken|forgotten|hidden|known|made|done|sent|kept)$/iu;
/** An adjective, adverb or participle by its ending ("complicated", "expiring", "numeric", "sensitive"). */
const PROSE_SUFFIX = /^\p{L}+(?:ly|ed|ing|able|ible|less|ful|ous|ive|ic)$/iu;
/** Algorithms and encodings: "the password is argon2id / SHA256 / UTF-8 / base64 / utf8mb4". */
const PROSE_ALGO =
  /^(?:md5|sha-?(?:1|2|3|224|256|384|512)|bcrypt|scrypt|argon2(?:id|i|d)?|pbkdf2|utf-?(?:8|16|32)(?:mb[34])?|ascii|base(?:32|64)|aes-?\d*|rsa|hmac|2fa|mfa|otp|totp|hotp)$/i;
/** Password managers and sign-in products: a name, never a value ("1Password is my password manager"). */
const PROSE_PRODUCT =
  /^(?:1password|lastpass|keepass(?:xc)?|bitwarden|dashlane|nordpass|keeper|protonpass|enpass|roboform|okta|authy|vaultwarden)$/i;
/** A measurement, a fraction or a version: "1200ms", "74%", "12/15", "v2.1". */
const PROSE_MEASURE = /^(?:[+-]?\d+(?:[.,]\d+)?(?:ms|s|secs?|m|mins?|h|hrs?|d|kb|mb|gb|tb|k|x|px|%)|\d+\/\d+|v\d+(?:\.\d+)+)$/i;
/**
 * A Playwright version after a bare `pw` ("bumped PW 1.48.2", "PW 1.49 broke it"), a false
 * positive from the 9,700-memory dry run. Bounded on purpose, because every number it admits
 * is a numeric password that leaks: major `1` (Playwright has only ever been 1.x), a minor and
 * patch of at most two digits with no leading zero, and only a named prerelease tag followed by
 * digits ("1.49.0-beta.1"). Dates, IPs, PINs, a short decimal after the word, a three-part number
 * with a two-digit major, a bare decimal and a version with a made-up suffix stay redacted; a 1.x
 * number with two-digit minor and patch is the trade, and a three-digit minor or a 2.x is redacted.
 */
const PW_VERSION = /^1\.(?:0|[1-9]\d?)(?:\.(?:0|[1-9]\d?)(?:-(?:alpha|beta|rc|next|canary|dev)[\d.-]*)?)?$/i;
/** Words a value may be followed by and still end its clause: "my password is <value> lol". */
const PROSE_FILLER = new Set("lol haha lmao btw tho though now ok okay right i iirc fyi please thanks".split(" "));

/** A participle, adjective or description: by list, by ending, or as the last part of a hyphenated word. */
function describes(word: string): boolean {
  const w = word.toLowerCase();
  if (PROSE_STOP.has(w) || PROSE_PARTICIPLE.has(w) || PROSE_PARTICIPLE_END.test(w) || PROSE_SUFFIX.test(w) || PROSE_ALGO.test(w)) return true;
  // "case-sensitive", "base64-encoded", "2FA-protected": the last part says what it is.
  const last = /-(\p{L}+)$/u.exec(w)?.[1];
  return last !== undefined && w.length > last.length + 1 && (PROSE_STOP.has(last) || PROSE_PARTICIPLE.has(last) || PROSE_SUFFIX.test(last));
}

/**
 * IS THIS TOKEN A WORD OF THE SENTENCE RATHER THAN A PASSWORD? A null word, a
 * grammar word, a description (`describes`), an algorithm, a product, a
 * measurement or version, a path or a URL, a placeholder (`$VAR`, `<password>`,
 * `{pw}`, `%s`), or no letter or digit at all (`****`). The trade: a password
 * that is itself one of those words ("my password is fabulous") is kept.
 */
function isProseWord(word: string): boolean {
  const core = word.replace(/^[([{'"“‘]+|[)\]}!'"”’]+$/g, "");
  if (core.length < 4) return true;
  if (PLAIN_WORDS.test(core) || PROSE_GRAMMAR.has(core.toLowerCase())) return true;
  if (describes(core) || PROSE_PRODUCT.test(core) || PROSE_MEASURE.test(core)) return true;
  if (/^(?:~|\.{1,2})?[/]/.test(core) || core.includes("://")) return true;
  if (/^[$<{%]/.test(core)) return true;
  return !/[\p{L}\p{N}]/u.test(core);
}

/** Looks like a secret on its own: a digit, or a symbol among letters ("Ocelot!99", "Kx7#mPq2"). A path's `/` and `.` are not symbols here. */
function secretShaped(word: string): boolean {
  const t = word.replace(/^[*_([{'"“‘`]+/u, "").replace(/[.,;:?!*_)\]}'"”’`|]+$/u, "");
  return /\d/.test(t) || (/\p{L}/u.test(t) && /[^\p{L}\p{N}\-_.'’/\\]/u.test(t));
}

/** Code, not a value: brackets, an assignment, a call, a dotted reference (`flags["x"]`, `f.color`, `passRecord(input)`). */
function codeShaped(word: string): boolean {
  return /[[\](){}<>=;]/.test(word) || (/^[A-Za-z_$][\w$]*\.[A-Za-z_$][\w$.]*$/.test(word) && !/\.\d+$/.test(word)) || CODE_REFERENCE.test(word);
}

/**
 * A value with brackets, `=` or `;` inside it, after "my password is" (2026-12-22): the
 * token up to the next space, less its closing punctuation, or null when it is code or
 * has no such character. `codeShaped` turns these away everywhere else, for lines like
 * `password is flags["x"]`; here a letter with a digit or a symbol, and no code form, is a value.
 */
function bracketed(word: string) {
  let t = word.slice(0, PROSE_QUOTE_REACH).replace(/^[*_([{'"“‘`]+/u, "");
  for (;;) {
    const end = t[t.length - 1] ?? "";
    const open = BRACKETS[end];
    if (/[.,;:?!*'"”’`|]/u.test(end) || (open !== undefined && t.split(end).length > t.split(open).length)) t = t.slice(0, -1);
    else break;
  }
  if (t.length < 4 || !/[[\](){}<>=;]/.test(t) || t.includes(REDACTION_MARK) || (!/^\$\d/.test(t) && isProseWord(t))) return null;
  if (NAME_AND_DIGITS.test(t)) return t;
  if (!/\p{L}/u.test(t) || !/[\d@#!$%^&*~+?]/.test(t) || BRACKET_CODE.test(t)) return null;
  // `getPass(input2, 3)`: a call cut at its first space.
  if (/^[A-Za-z_$][A-Za-z_$.]*\([^)]*,$/.test(word)) return null;
  const head = /^[\p{L}\p{N}-]+/u.exec(t)?.[0] ?? "";
  return describes(head) || PROSE_PRODUCT.test(head) || CODE_REFERENCE.test(t) ? null : t;
}
const BRACKETS: Record<string, string> = { ")": "(", "]": "[", "}": "{", ">": "<" };
/** A capitalised word with four digits or more, bracketed or after `=`: people write passwords so. A type's or a limit's name is code ("String(1024)"). */
const NAME_AND_DIGITS = /^(?!(?:String|Char|Text|Bytes?|Buffer|Array|Number|Integer|Int|Decimal|Float|Field|Column|Max|Min|Length|Limit|Size|Timeout|Port|Version|Line|Page|Step|Section|Error|Code|Table|Figure)[([{=])\p{Lu}\p{Ll}{2,}(?:\(\d{4,}\)|\[\d{4,}\]|\{\d{4,}\}|=\d{4,})$/u;
/** A call or an index on a plain name, a setting (`min=8`), an arrow or a comparison, a tag, a template. */
const BRACKET_CODE = /^[A-Za-z_$][A-Za-z_$.]*(?:[([{].*[)\]}](?:[.([].*)?|[([{<][A-Za-z_$.,]*|=[^\p{L}]*)$|=>|[=!<>]=|&&|\$\{|^<|["'`]/u;

/**
 * "I changed my netflix password to <value> yesterday": the anchor read " to <value> …" as a
 * "for the router" clause and the value as its last word, so nothing was taken. When that
 * reading finds no value, try the other one: `to` straight after the name, after a word that
 * changes it, is the connector.
 */
function changedTo(text: string, nameEnd: number, name: string): [number, number] | null {
  const to = /^[ \t]+to[ \t]+/.exec(text.slice(nameEnd, nameEnd + 16));
  const before = text.slice(Math.max(0, nameEnd - name.length - 48), nameEnd - name.length);
  if (to === null || !/\b(?:change|changed|changing|set|reset|update|updated|switched)\b[^\n.]*$/i.test(before)) return null;
  return proseValue(text, nameEnd + to[0].length, name, to[0].replace(/[ \t]+$/, ""), " ");
}

/** Markup and sentence punctuation around a word: `**none.**`, `(hunter2)`, `hunter2!!`. */
const TOKEN_LEAD = /^[*_([{'"“‘`]+/u;
const TOKEN_TRAIL = /[.,;:?!*_)\]}'"”’`|]+$/u;
const clean = (word: string): string => word.replace(TOKEN_LEAD, "").replace(TOKEN_TRAIL, "");

/**
 * DOES THIS RUN OF WORDS READ AS A PASSPHRASE? Two to eight words with no function
 * word in them ("correct horse battery staple", "blue skies over denver"), and at
 * least three (or all, for two) that are not words describing a password. A
 * describing clause ("mandatory for every export", "kinda long i made it from a
 * song") is the sentence.
 */
function phraseRun(tokens: readonly string[]): boolean {
  if (tokens.length < 2 || tokens.length > 8) return false;
  if (PROSE_GRAMMAR.has(clean(tokens[0] ?? "").toLowerCase())) return false;
  let content = 0;
  for (const t of tokens) {
    const w = clean(t).toLowerCase();
    if (w.length === 0 || PROSE_FUNCTION.has(w) || PROSE_MEASURE.test(w) || codeShaped(w)) return false;
    if (!PROSE_GRAMMAR.has(w) && !describes(w) && !PLAIN_WORDS.test(w)) content += 1;
  }
  return content >= Math.min(3, tokens.length);
}

const QUOTE_CLOSE: Record<string, string> = { '"': '"', "“": "”", "‘": "’", "'": "'", "`": "`" };
/** Where a clause ends: sentence punctuation before a space, a spaced dash, a conjunction, a bracket, a cell. */
const CLAUSE_END = /[.,;!?:](?=[\s"'”’)*_]|$)|[ \t]+(?:[-–—]|and|but|so|or|then|because)(?=[ \t])|[)\]|]/u;
/** The longest value read after a connector. */
const PROSE_REACH = 160;
const PROSE_QUOTE_REACH = 64;
/** At most this many symbol-only tokens (an emoji, a `**`) are stepped over before a value. */
const PROSE_SKIP_SYMBOLS = 2;
/** A seed phrase runs to its clause's end, up to this many words. */
const PROSE_SEED_WORDS = 24;

/**
 * HOW MUCH AFTER THE CONNECTOR IS THE VALUE? `[start, end)` in `text`, or null:
 * nothing is a password here and nothing is redacted or counted.
 */
function proseValue(text: string, start: number, name: string, connector: string, gap: string): [number, number] | null {
  const kind = connector.trim().toLowerCase();
  const lower = name.toLowerCase();
  const crossLine = gap.includes("\n");
  const bare = kind === "";
  if (bare && lower === "pwd") return null;
  const wordConnector = bare || /^(?:is|iz|was|are|were|es|est|ist|war|é|era|['’]s)\b|^to$/u.test(kind) || /^[-–—]$/.test(kind);
  if (wordConnector && !/[ \t]$/.test(connector + gap) && !crossLine) return null;
  if (text.startsWith(REDACTION_MARK, start)) return null;
  // Bounded BEFORE the newline search (an unbounded search per anchor is quadratic on a long
  // line), and cut at `\r\n` as at `\n`: a Windows `\r` left on the last word hid it from every list.
  const reach = text.slice(start, start + PROSE_REACH);
  const nl = reach.search(/\r?\n|\r/);
  const line = nl < 0 ? reach : reach.slice(0, nl);
  // A PIN, a door code or a lock combination is digits. Not a passcode, which may be letters.
  const combo = /comb(?:o|ination)$/.test(lower) || (/codes?$/.test(lower) && !/^pass/.test(lower));
  // A door, gate, alarm, keypad, garage or backup code (REDACT2): digits, grouped or not.
  const accessName = ACCESS_CODE_NAME.test(lower);
  const digitsOnly = /^pin/.test(lower) || combo || accessName;
  const seed = /^(?:seed|recovery|mnemonic|backup|secret)[ -]|^mnemonic$/.test(lower);
  // "are" / "were" (REDACT2) is only for codes: "my backup codes are 1234-5678 2345-6789".
  if (/^(?:are|were)\b/.test(kind) && !accessName) return null;
  // After a value on the NEXT line, a bare name, a dash, an arrow, a cell, a comma, a question
  // or `pass:`, only a value that looks like a secret on its own.
  const weak = crossLine || bare || /^(?:[-–—]|->|=>|→|\||,)$/.test(kind) || kind.startsWith("?") || lower === "pass";

  // Codes on the next line (REDACT2): a line holding only codes or bulleted codes, then the rest of the run.
  // A list only after a plural "codes", or a colon and a line break; a singular code takes one code.
  const plural = accessName && /codes$/.test(lower);
  if (accessName && crossLine && (plural || kind.endsWith(":"))) {
    const r = codeLine(text, start, null);
    if (r === null) return null;
    const last = r.ends[r.ends.length - 1]!.end;
    return [r.start, codeRun(text, last, r.shape)];
  }

  // "my password is <value>" with a bracket, `=` or `;` in the value: read whole, before a bracket ends the clause.
  // On the next line or after a dash, only one with both cases and a digit; on the next line, alone there.
  const dashOrLine = !bare && (/^[-–—]$/.test(kind) || (crossLine && (wordConnector || kind.endsWith(":"))));
  if ((!weak || dashOrLine) && !digitsOnly && !seed && (wordConnector || dashOrLine) && !/the[ \t]+(?:word|phrase|string|number)$/u.test(kind)) {
    const sent = /^[^\s"“]+/u.exec(line)?.[0] ?? "";
    const value = bracketed(sent);
    const strong = value !== null && /\p{Ll}/u.test(value) && /\p{Lu}/u.test(value) && /\d/.test(value) && (!crossLine || line.trim() === sent);
    if (value !== null && (!weak || strong)) return [start + sent.indexOf(value), start + sent.indexOf(value) + value.length];
  }

  // A QUOTED value: the quote has to close on this line, within reach, or nothing is taken.
  const close = QUOTE_CLOSE[line[0] ?? ""];
  if (close !== undefined) {
    if (crossLine) return null;
    const closeRe = close === "'" ? /'(?![\p{L}\p{N}])/u : new RegExp(close === "`" ? "`" : close);
    const at = line.slice(1, PROSE_QUOTE_REACH + 1).search(closeRe);
    if (at < 0) return null;
    const inner = line.slice(1, at + 1).trim();
    if (inner.length < 4 || inner.startsWith(REDACTION_MARK)) return null;
    if (codeShaped(inner) && (weak || digitsOnly || !wordConnector || /\s/.test(inner) || bracketed(inner) === null)) return null;
    if (digitsOnly ? !(/^\d{4,12}[#*]?$/.test(inner) || (accessName && accessCode(inner))) : weak && !secretShaped(inner)) return null;
    if (!/\s/.test(inner) && isProseWord(inner)) return null;
    return [start, start + at + 2];
  }

  const endAt = line.search(CLAUSE_END);
  const whole = (endAt < 0 ? line : line.slice(0, endAt)).replace(/[ \t]+$/, "");
  // Step over an emoji or a bare `**` before the value: "my password is 🔐 <value>".
  let skipped = 0;
  let from = 0;
  for (let i = 0; i < PROSE_SKIP_SYMBOLS; i += 1) {
    const m = /^[ \t]*(\S+)[ \t]+/u.exec(whole.slice(from));
    if (m === null || !/^(?:[*_~>#•·-]+|[\p{Extended_Pictographic}\u{FE0F}\u{200D}]+)$/u.test(m[1] ?? "")) break;
    from += m[0].length;
    skipped += 1;
  }
  const clause = whole.slice(from);
  const vstart = start + from;
  const tokens = clause.split(/[ \t]+/).filter((t) => t.length > 0);
  const raw = tokens[0];
  if (raw === undefined) return null;
  const lead = TOKEN_LEAD.exec(raw)?.[0].length ?? 0;
  const first = raw.slice(lead).replace(TOKEN_TRAIL, "");
  if (first.length < 4 || first.startsWith(REDACTION_MARK) || codeShaped(first)) return null;
  // PW also means Playwright: only a bare, same-line `pw` gets the dotted-version
  // exception. Keep explicit password statements and mixed digit/letter values redacted.
  if (lower === "pw" && bare && !crossLine && skipped === 0 && PW_VERSION.test(first)) return null;
  const one: [number, number] = [vstart + lead, vstart + lead + first.length];
  const next = clean(tokens[1] ?? "");

  // A value on the next line is one token alone there ("the pin\n1234 Main St" is an address).
  if (crossLine && (tokens.length !== 1 || skipped > 0)) return null;
  if (digitsOnly) {
    const digits = /^\d{4,12}[#*]?$/.test(first) && !(/^pin/.test(lower) && /[#*]$/.test(first));
    if (!digits && !(combo && /^\d{1,4}(?:[-–]\d{1,4}){2,5}$/.test(first)) && !(accessName && accessCode(first))) return null;
    if (accessName && dateShaped(first)) return null;
    // A year with a noun after it is not a PIN: "PIN 2024 rollout".
    if (/^(?:19|20)\d\d$/.test(first) && /^\p{Ll}+$/u.test(next) && !/^(?:for|to|on|at|in|is|was|and|or)$/.test(next)) return null;
    // Backup codes come several at once ("backup codes: 1234 5678, 9012", or one a line): every code
    // in the run, after a plural "codes" or a bullet only. "door code 4821, 1500 people" takes one code.
    if (!accessName || crossLine || !(plural || skipped > 0)) return one;
    return [one[0], codeRun(text, one[1], codeShape(first))];
  }
  if (bare && !/\d/.test(first)) return null;
  if (weak && !secretShaped(first)) return null;

  // A seed phrase: its words, to the end of the clause, whatever they are.
  if (seed && tokens.length >= 3 && tokens.length <= PROSE_SEED_WORDS && tokens.every((t) => /^\p{Ll}+$/u.test(clean(t)))) {
    return [vstart + lead, vstart + clause.replace(TOKEN_TRAIL, "").length];
  }
  // A passphrase, or a short clause after a colon, is the clause whole when it reads as one.
  if ((/phrase$|words$/.test(lower) || kind.endsWith(":")) && phraseRun(tokens)) {
    return [vstart + lead, vstart + clause.replace(TOKEN_TRAIL, "").length];
  }
  // "is the word <value>": whatever comes next is the value, even an ordinary word, but not "that".
  if (/the[ \t]+(?:word|phrase|string|number)$/u.test(kind)) {
    return PROSE_FUNCTION.has(first.toLowerCase()) || PROSE_GRAMMAR.has(first.toLowerCase()) ? null : one;
  }
  if (isProseWord(first)) return null;
  // A run of Capitalised words: "Blue Skies Over Denver"; not when a description follows ("Okta managed").
  if (/^\p{Lu}/u.test(first) && tokens.length > 1 && /^\p{Lu}[\p{L}\p{N}]*$/u.test(next)) {
    let n = 1;
    while (n < tokens.length && /^\p{Lu}[\p{L}\p{N}!#$%&*@]*$/u.test(tokens[n] ?? "")) n += 1;
    if (n < tokens.length && describes(clean(tokens[n] ?? ""))) return null;
    const run = new RegExp(`^(?:\\S+[ \\t]+){${String(n - 1)}}\\S+`).exec(clause)?.[0] ?? raw;
    return [vstart + lead, vstart + run.replace(TOKEN_TRAIL, "").length];
  }
  // A word with no digit, and a description or more of the clause after it, is the sentence
  // ("is sent over TLS", "is Okta managed").
  if (/^\p{L}+$/u.test(first) && tokens.length > 1) {
    if (describes(next)) return null;
    if (/^\p{Ll}+$/u.test(first) && !PROSE_FILLER.has(next.toLowerCase())) return null;
  }
  return one;
}

/** A password name. */
const NAME_WORD = "(?:password|passwd|pasword|passcode|passphrase|pin|pw|pwd)";
const NAME_NEARBY = new RegExp(`(?<![\\p{L}\\p{N}_])${NAME_WORD}(?![\\p{L}\\p{N}_])`, "iu");
/** "…, the password I mean", "— the wifi password": the name after a determiner, right after the value. */
const NAME_AFTER = new RegExp(
  `^[ \\t]*[,—–-]?[ \\t]*(?:the|my|our|your)[ \\t]+(?:[\\p{L}\\p{N}-]{1,20}[ \\t]+){0,2}${NAME_WORD}(?![\\p{L}\\p{N}_])`,
  "iu",
);
/**
 * "it's <value>" belongs to a password named IN ITS CLAUSE: earlier in it ("password?
 * it's <value>", "my password was <value> and now it's <value>"; a `?` or `:` does not
 * end the clause, a `.` `,` `;` `!` or line break does), or right after the value ("<value>,
 * the password I mean"). An 80-character window either side cut ordinary chat.
 */
function nameInClause(text: string, from: number, to: number): boolean {
  const before = text.slice(Math.max(0, from - 80), from);
  const cut = Math.max(...[".", ",", ";", "!", "\n"].map((c) => before.lastIndexOf(c)));
  if (NAME_NEARBY.test(cut < 0 ? before : before.slice(cut + 1))) return true;
  const after = text.slice(to, to + 48);
  return NAME_AFTER.test(after.split(/\r?\n/)[0] ?? "");
}

/** A password name anywhere on this line, within reach before or after `at`. */
function nameNear(text: string, from: number, to: number): boolean {
  // A window of 80 either side, cut at the line breaks inside it (bounded, so linear).
  const lo = Math.max(0, from - 80);
  const before = text.slice(lo, from);
  const after = text.slice(to, to + 80);
  const b = before.lastIndexOf("\n");
  const a = after.indexOf("\n");
  const window = (b < 0 ? before : before.slice(b + 1)) + text.slice(from, to) + (a < 0 ? after : after.slice(0, a));
  return NAME_NEARBY.test(window);
}

/** One secret-shaped token at `start`, on this line, or null. */
function shapedToken(text: string, start: number): [number, number] | null {
  if (text.startsWith(REDACTION_MARK, start)) return null;
  const m = /^[^\s"'`“”]{4,64}/u.exec(text.slice(start, start + 65));
  if (m === null) return null;
  const candidate = m[0].replace(/[.,;:?)\]}]+$/, "");
  return candidate.length >= 4 && secretShaped(candidate) && !isProseWord(candidate) && !codeShaped(candidate) ? [start, start + candidate.length] : null;
}

// The same lever exists one class later in `url-path-token`: an unbounded
// host/path run (`[^\s"'<>]*`) retried across a comma-joined URL list was
// quadratic too (179ms at 64KB, 2.8s at 256KB — PR-8 review). Bounded to 512:
// longer than any real magic-link path, and a single oversized span can be its
// own chunk, so the input size is not otherwise capped before the gate.

/**
 * The families, in application order: block forms first, then prefixed vendor
 * keys (precise, no false positives), then the shape-based forms, then the
 * assignment form (broadest, and the only one that keeps its key name).
 *
 * [A] The LIST is a preference and will grow. That a scan EXISTS and runs on
 * every path is mechanized (§5 G12).
 */
export const SECRET_FAMILIES: readonly SecretPattern[] = [
  // TWO NUMBERS THAT ARE NOT CREDENTIALS (2026-12-22): a payment card number and a
  // US Social Security number. The anchor is the start of any group of digits;
  // `numbers.ts` reads the whole run it stands in and the words beside it. FIRST, so a
  // code or PIN family below never takes one group of a card and leaves the other three.
  {
    family: "card-number",
    re: /(?<!\d)\d/g,
    value: 0,
    extent: (m, text) => cardNumberAt(text, m.index),
    propagate: true,
    why: "A payment card number: issuer prefix, length and Luhn, and nothing beside it that says it is another number.",
  },
  {
    family: "ssn",
    re: /(?<!\d)\d/g,
    value: 0,
    extent: (m, text) => ssnAt(text, m.index),
    propagate: true,
    why: "A US Social Security number: 3-2-4 with a valid area, group and serial, or nine digits the words beside them name.",
  },
  {
    family: "private-key-block",
    re: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
    value: 0,
    why: "PEM/OpenSSH private key, whole block.",
  },
  {
    family: "private-key-header",
    re: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/g,
    value: 0,
    why: "A truncated key block is still a key block: never let the header through.",
  },
  {
    family: "aws-access-key-id",
    re: /\b(?:AKIA|ASIA|AGPA|AIDA|AROA|ANPA|ANVA)[0-9A-Z]{16}\b/g,
    value: 0,
    why: "AWS key id prefixes.",
  },
  // THE OTHER HALF OF THE PAIR (handoff INTERFACE-GAPS §6, the 2026-09-20
  // review): the id above was redacted and the SECRET beside it was stored
  // verbatim, in a handoff, and in the journal and the self page by the same
  // battery. The secret has no prefix — it is 40 characters of base64's
  // alphabet — so its SHAPE alone would also match a CamelCase identifier or a
  // path, and a bare-shape family is a declared non-goal (encode NOTES, item 18).
  // It is caught by CONTEXT, three ways, and all three share one family name
  // because they are one credential. Every value any of them captures is then
  // redacted EVERYWHERE it appears in the text (`propagate`): one verbatim copy
  // further down is the whole leak (PR #189 review, M3).
  {
    family: "aws-secret-access-key",
    // 1. NAMED: `aws_secret_access_key = …`, `AWS_SECRET_ACCESS_KEY=…`, the JSON
    //    `"SecretAccessKey": "…"`, `aws configure`'s `AWS Secret Access Key
    //    [None]: …`, and the four forms with no `=` beside the name (review M4):
    //    `aws configure set aws_secret_access_key …`, a Dockerfile's `ENV
    //    AWS_SECRET_ACCESS_KEY …`, `os.environ["AWS_SECRET_ACCESS_KEY"] = "…"`,
    //    and STS/IAM XML `<SecretAccessKey>…`. Keeps the name, redacts the value
    //    — the ops rule. The VALUE must carry a digit, `/` or `+` as well as a
    //    letter, so the word after the name in prose ("SecretAccessKey:
    //    ConfigurationDocumentation…") is not taken for one (review m8).
    //    Fenced by "no letter or digit before", not `\b`, so a prefixed name
    //    (`MY_AWS_SECRET_ACCESS_KEY`) is still a name.
    re: new RegExp(
      "(?<![A-Za-z0-9])((?:aws[_ \\t-]?secret[_ \\t-]?(?:access[_ \\t-]?)?key|secret[_ \\t-]?access[_ \\t-]?key)" +
        "(?:[ \\t]*\\[[^\\]\\n]{0,24}\\])?" +
        // The separators: `=`, `:` and XML's `>`; a hard-coded FALLBACK — `, "…"`,
        // `|| "…"`, `?? "…"` (re-review R3: `os.getenv("…", "S")`,
        // `process.env.X || "S"`); and bare whitespace (`ENV`, `aws configure set`).
        "(?:[\"']?\\]?[ \\t]*(?:[:=>]|,|\\|\\||\\?\\?)[ \\t]*[\"']?|[\"']?[ \\t]+[\"']?))" +
        NOT_REDACTED +
        // A value with a digit, `/` or `+` in it; OR exactly 40 mixed-case
        // letters — the one in ~4,000 real secrets with none of the three
        // (re-review R10). A prose word after the name is never 40 letters.
        "((?=[A-Za-z0-9/+=]{0,200}?[0-9/+])(?=[A-Za-z0-9/+=]{0,200}?[A-Za-z])[A-Za-z0-9/+=]{16,}" +
        "|(?=[A-Za-z]{0,39}[A-Z])(?=[A-Za-z]{0,39}[a-z])[A-Za-z]{40}(?![A-Za-z0-9/+=]))",
      "gi",
    ),
    value: 2,
    propagate: true,
    why: "An AWS secret access key under its own name (env, credentials file, CLI, Dockerfile, code, JSON, XML).",
  },
  {
    family: "aws-secret-access-key",
    // 2. AFTER A KEY ID, within 200 characters: the 09-20 review's own shape,
    //    "…AKIA… and the secret wJalr…". Anchored on the id's PLACEHOLDER, which
    //    the key-id family has already written by the time this runs — so text
    //    an older build redacted half of is finished by a re-scan. The anchor is
    //    a LOOKBEHIND, not part of the match: one id cannot be used up by the
    //    first token after it, so a second copy, an old and a new secret, and
    //    two ids followed by two secrets are all taken (review M3).
    re: new RegExp(AWS_SECRET_TOKEN_AFTER_ID, "g"),
    value: 1,
    propagate: true,
    why: "An AWS secret access key written after its key id.",
  },
  {
    family: "aws-secret-access-key",
    // 3. BEFORE A KEY ID, within 200 characters — the same pair, the other way
    //    round ("secret wJalr…, id AKIA…"), with the anchor a LOOKAHEAD for the
    //    same reason.
    re: new RegExp(AWS_SECRET_TOKEN_BEFORE_ID, "g"),
    value: 1,
    propagate: true,
    why: "An AWS secret access key written before its key id.",
  },
  {
    family: "google-api-key",
    // A live key is AIza + exactly 35, but an exact-length pattern misses a
    // truncated or typo'd paste — which is still a credential shape in the store.
    re: /\bAIza[0-9A-Za-z_-]{30,}/g,
    value: 0,
    why: "The v1 incident's own shape (scar §7a): 3 live keys, 17 traces.",
  },
  {
    family: "github-token",
    re: /\bgh[pousr]_[A-Za-z0-9]{16,}\b/g,
    value: 0,
    why: "GitHub PAT / OAuth / refresh token prefixes.",
  },
  {
    family: "gitlab-token",
    re: /\bglpat-[A-Za-z0-9_-]{16,}/g,
    value: 0,
    why: "GitLab personal access token.",
  },
  {
    family: "npm-token",
    re: /\bnpm_[A-Za-z0-9]{30,}\b/g,
    value: 0,
    why: "npm automation token.",
  },
  {
    family: "slack-token",
    re: /\bxox[abprse]-[A-Za-z0-9-]{10,}/g,
    value: 0,
    why: "Slack bot/user/app tokens.",
  },
  {
    family: "stripe-key",
    re: /\b[rs]k_(?:live|test)_[A-Za-z0-9]{10,}\b/g,
    value: 0,
    why: "Stripe secret/restricted keys.",
  },
  {
    family: "model-provider-key",
    re: /\bsk-(?:ant-)?[A-Za-z0-9_-]{16,}/g,
    value: 0,
    why: "Anthropic / OpenAI style `sk-` keys.",
  },
  {
    family: "jwt",
    re: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}(?![A-Za-z0-9_-])/g,
    value: 0,
    why: "A signed JWT is a bearer credential.",
  },
  {
    family: "bearer-token",
    re: new RegExp(`\\bBearer\\s+${NOT_REDACTED}([A-Za-z0-9._~+/-]{16,}=*)`, "gi"),
    value: 1,
    why: "Authorization header pasted into a note.",
  },
  {
    family: "url-credentials",
    re: new RegExp(
      `\\b([a-z]${SCHEME_TAIL}://[^\\s/:@]+):${NOT_REDACTED}([^\\s/@]+)@`,
      "gi",
    ),
    value: 2,
    why: "user:password@host — connection strings are the classic silent leak.",
  },
  {
    family: "url-path-token",
    re: new RegExp(
      `\\b[a-z]${SCHEME_TAIL}://[^\\s"'<>]{0,512}/` +
        "(?:login|logout|auth|magic|magic-?link|token|invite|reset|verify|otp|signin|sso|session)" +
        // One optional lowercase segment ("auth/callback/<token>") — but the
        // auth-shaped word itself is never optional. The second lookahead
        // rejects a pure lowercase hyphen-slug ("getting-started-guide"): a
        // token has digits or case or underscores; a slug is words. Without it
        // this family redacted the last path segment of ordinary docs URLs —
        // the PR-1 review's blocker 1, caught with 11 live counterexamples.
        `[a-z-]*(?:/[a-z-]{1,24})?/${NOT_REDACTED}` +
        "(?![a-z]+(?:-[a-z]+)*(?![A-Za-z0-9_~-]))" +
        "([A-Za-z0-9_~-]{12,})(?![A-Za-z0-9_~-])",
      "gi",
    ),
    value: 1,
    why:
      "A magic-login / invite / reset link carries its bearer token as a URL path " +
      "segment. The 2026-08-26 replay review found a live staff login link minted " +
      "whole (its Gap A: `url-credentials` only matches user:pass@host). Scoped to " +
      "auth-shaped path words so a commit hash in a repo URL does not fire it.",
  },
  // THE CATCH-ALL, three ways, one family. Every one keeps the KEY NAME and
  // redacts only the value — a name is not a claim (§3, the ops rule) — and
  // every one is FENCED by "no letter or digit before", not `\b` (review M5):
  // an underscore is a word character, so `\b` never fired inside a
  // snake_case name. The TRAILING `\b` stays and is the first false-positive
  // guard: a name must END in its keyword, so `MAX_TOKENS`, `TOKEN_URL` and
  // `PASSWORD_MIN_LENGTH` never match. The second guard is `isSetting`.
  {
    family: "assigned-credential",
    // 1. PASSWORDS. Four characters are enough, and `,` / `;` may be inside
    //    one (re-review R4: `DB_PASSWORD=abc,defghij`, `DB_PASSWORD=Ab3$x`).
    //    `pgpassword` is Postgres's own variable, glued with no separator.
    re: new RegExp(
      "(?<![A-Za-z0-9])(pgpassword|password|passwd|passcode|pwd|pw|passphrase|(?<=[A-Za-z0-9][_-])pass)\\b" +
        ASSIGNED_SEPARATOR +
        NOT_A_PLACEHOLDER +
        PASSWORD_VALUE,
      "gi",
    ),
    value: 2,
    propagate: true,
    skip: isSetting,
    why: "A password under its own name, in any of the ways code and config spell it.",
  },
  {
    family: "assigned-credential",
    // 2. EVERY OTHER CREDENTIAL NAME. `secret_key_base` is Rails's, whose
    //    keyword is not last (re-review R4).
    re: new RegExp(
      "(?<![A-Za-z0-9])(api[_-]?key|apikey|access[_-]?key|secret[_-]?key[_-]?base|secret[_-]?key|" +
        "client[_-]?secret|auth[_-]?token|access[_-]?token|refresh[_-]?token|session[_-]?token|" +
        "bearer[_-]?token|private[_-]?key|signing[_-]?key|session[_-]?key|secret|token|credentials?)\\b" +
        ASSIGNED_SEPARATOR +
        NOT_A_PLACEHOLDER +
        CREDENTIAL_VALUE,
      "gi",
    ),
    value: 2,
    propagate: true,
    skip: isSetting,
    why: "The catch-all assignment form. Keeps the KEY NAME, redacts only the value: a name is not a claim (§3, the ops rule).",
  },
  {
    family: "assigned-credential",
    // 3. NAMES GLUED ON WITH NO SEPARATOR (re-review R4), which need case to
    //    see: camelCase (`dbPassword`, `apiToken`, `webhookSecret`) — a
    //    lowercase letter or digit, then a capitalised keyword — and a
    //    SCREAMING prefix glued to PASSWORD (`MYSQLPASSWORD`). CASE-SENSITIVE,
    //    because under the `i` flag `[A-Z]` is every letter. A bare `Key` is not
    //    a keyword here: `primaryKey`, `sortKey` and `cacheKey` are not secrets.
    re: new RegExp(
      "((?<=[a-z0-9])(?:Password|Passwd|Pwd|Passphrase|Secret|Token|ApiKey|SecretKey|AccessKey|PrivateKey|Credentials?)" +
        "|(?<![A-Za-z0-9])[A-Z][A-Z0-9]*(?:PASSWORD|PASSWD))\\b" +
        ASSIGNED_SEPARATOR +
        NOT_A_PLACEHOLDER +
        PASSWORD_VALUE,
      "g",
    ),
    value: 2,
    propagate: true,
    skip: (value, match, name) =>
      isSetting(value, match, name) ||
      // A password may be four characters; anything else needs six.
      (!/(?:password|passwd|pwd)$/i.test(name) && value.replace(/^["']|["']$/g, "").length < 6),
    why: "A credential under a camelCase or glued name.",
  },
  {
    family: "assigned-credential",
    // 4. A PIN, as a whole name or `user_pin` / `PIN_CODE` / `pinCode` (`pin_memory=True` and `spin` never match) and only
    //    with a numeric value of four to twelve digits, quoted or not.
    re: new RegExp(
      "(?:(?<![A-Za-z0-9])|(?<=[_-]))(pin(?:[_-]?code)?|passcode)\\b" +
        ASSIGNED_SEPARATOR +
        NOT_A_PLACEHOLDER +
        "(\"\\d{4,12}\"|'\\d{4,12}'|\\d{4,12})(?![\\w.])",
      "gi",
    ),
    value: 2,
    propagate: true,
    why: "A PIN under its own name.",
  },
  {
    family: "assigned-credential",
    // 5. BARE `AUTH=` / `BEARER=` in capitals, `=` only: the env-var form. Lowercase
    //    `auth` is prose and code (`auth: failed`, `auth = request.auth`).
    re: new RegExp(
      "(?:(?<![A-Za-z0-9])|(?<=[A-Z0-9]_))(AUTH|BEARER)\\b" + "\\s*=\\s*" + NOT_A_PLACEHOLDER + CREDENTIAL_VALUE,
      "g",
    ),
    value: 2,
    propagate: true,
    skip: isSetting,
    why: "A bare AUTH / BEARER environment variable.",
  },
  // A PASSWORD NAMED IN A SENTENCE (SX1). Last, so the catch-all keeps every
  // `name:` / `name=` form with its code guards, and a value it already took is a
  // placeholder here. Each pattern finds an ANCHOR; `extent` reads the value. Only
  // a secret-shaped value is carried to its other copies: a plain word ("my password is" a weekday)
  // must not take every copy of that word in the text with it.
  {
    family: "password",
    // 1. The name, an optional clause or aside, a connector: "my password is <value>",
    //    "the wifi password's <value>", "pw for the router: <value>", "PIN <digits>".
    re: new RegExp(
      PROSE_BEFORE + PROSE_NAME + PROSE_AFTER + `(?:${PROSE_FOR}|${PROSE_WHO}|${PROSE_ASIDE})?` + PROSE_CONNECTOR,
      "giu",
    ),
    value: 0,
    extent: (m, text) =>
      proseValue(text, m.index + m[0].length, m[1] ?? "", m[2] ?? "", m[3] ?? "") ?? changedTo(text, m.index + (m[1] ?? "").length, m[1] ?? ""),
    propagate: true,
    propagateIf: secretShaped,
    why: "A password, passcode, passphrase, seed phrase, PIN or door code named in a sentence.",
  },
  {
    family: "password",
    // 2. "it's <value>" / "that was <value>" / "my home one is <value>", with a password
    //    named in the same clause before it, or right after the value ("<value>, the
    //    password I mean"). Only a value that looks like a secret on its own.
    re: /(?<![\p{L}\p{N}_])(?:it|that|one)(?:['’]s|[ \t]+(?:is|was))[ \t]+/giu,
    value: 0,
    extent: (m, text) => {
      const r = shapedToken(text, m.index + m[0].length);
      return r !== null && nameInClause(text, m.index, r[1]) ? r : null;
    },
    propagate: true,
    propagateIf: secretShaped,
    why: "A password said as 'it's …' in the clause that names it.",
  },
  {
    family: "password",
    // 3. "set it to <value> when you reset the admin password". A bare number is a
    //    setting (a timeout "set to" a number, beside a password setting) unless the name is a PIN or code.
    re: /(?<![\p{L}\p{N}_])(?:set|change|changed|reset|update|updated)[ \t]+(?:it|this|that)[ \t]+to[ \t]+/giu,
    value: 0,
    extent: (m, text) => {
      const r = shapedToken(text, m.index + m[0].length);
      if (r === null || !nameNear(text, m.index, r[1])) return null;
      if (/^\d+$/.test(text.slice(r[0], r[1]))) {
        const line = text.slice(m.index, Math.min(text.length, r[1] + 80)).split(/\r?\n/)[0] ?? "";
        if (!/(?<![\p{L}\p{N}_])(?:pin|passcode|code)(?![\p{L}\p{N}_])/iu.test(line)) return null;
      }
      return r;
    },
    propagate: true,
    propagateIf: secretShaped,
    why: "A password set 'to …' with its name on the same line.",
  },
  {
    family: "password",
    // 4. The value first: "<value> is my password for everything". Not a product
    //    ("1Password is my password manager"): `isProseWord` knows those.
    re: /(?<![^\s"'(])[^\s"'`“”]{4,64}(?=[ \t]+(?:is|was)[ \t]+(?:my|our|the|your|his|her|their)[ \t]+(?:[\p{L}-]{1,20}[ \t]+){0,2}(?:password|passcode|passphrase|pin|pw)(?![\p{L}\p{N}_]))/giu,
    value: 0,
    extent: (m, text) => shapedToken(text, m.index),
    propagate: true,
    propagateIf: secretShaped,
    why: "A password said before its name.",
  },
  {
    family: "password",
    // 5. The code first (REDACT2): "4821 is the door code", "#1234 was our gate code". Digits
    //    only (`accessCode`: four digits or more), with a code word from the same list.
    re: new RegExp(
      `(?<![^\\s"'(])#?\\d[\\d\\-–]{0,30}[#*]?(?=[ \\t]+(?:is|was)[ \\t]+(?:my|our|the|your|his|her|their)[ \\t]+(?:[\\p{L}-]{1,20}[ \\t]+){0,2}(?:${ACCESS_CODE_WORDS})[ -]code[ \\t]*(?:[.,;:!?)]|\\r?\\n|\\r|$|[ \\t](?:for|to|at|on|of|in|and|but|so|if|when|now|until)(?![\\p{L}\\p{N}_])))`,
      "giu",
    ),
    value: 0,
    // The code's name ends its clause ("… is the door code." / "… for unit 3"): "Room 1204 is the
    // door code room" is a room. A bare year or a date said first is not taken.
    extent: (m) => (accessCode(m[0]) && !/^(?:19|20)\d\d$/.test(m[0]) ? [m.index, m.index + m[0].length] : null),
    propagate: true,
    propagateIf: secretShaped,
    why: "A door, gate, alarm, keypad, garage or backup code said before its name.",
  },
  {
    family: "named-credential",
    // A KEY OR TOKEN NAMED IN A SENTENCE (P8 lane S review, 2026-12-06; widened in lane
    // S2, 12-07): "the api key is", "my access token" and a colon, "the secret for stripe
    // is", "the key is", or the bare word key and an equals sign, each followed by a value.
    // Only a value that looks like one (`NAMED_KEY_VALUE`), so "the api key is in the
    // vault" stays.
    re: new RegExp(
      `(?<![\\p{L}\\p{N}_])${NAMED_KEY_NAME}(?:${NAMED_KEY_FOR})?(?:['’]s|[ \\t]+(?:is|was)(?:[ \\t]*:)?|[ \\t]*[:=])[ \\t]*["'\`]?${NAMED_KEY_VALUE}`,
      "giu",
    ),
    value: 1,
    skip: (v, match) => bareKey(match, v) && !keyShaped(v),
    why: "A key or token named in a sentence and given after it.",
  },
  {
    family: "named-credential",
    // "here's the key" then a value, "heres my stripe token" then a colon and a value (lane S2).
    re: new RegExp(
      `(?<![\\p{L}\\p{N}_])(?:here(?:['’]s|[ \\t]+is|s)|this[ \\t]+is)[ \\t]+(?:the|my|our|your|an?)?[ \\t]*(?:[\\p{L}\\p{N}._-]{1,30}[ \\t]+){0,2}${NAMED_KEY_NAME}[ \\t]*[:=-]?[ \\t]*["'\`]?${NAMED_KEY_VALUE}`,
      "giu",
    ),
    value: 1,
    skip: (v, match) => bareKey(match, v) && !keyShaped(v),
    why: "A key or token handed over as 'here's the key …'.",
  },
  {
    family: "named-credential",
    // The value first: "use <value> as the API key", "<value> is the stripe token" (lane S2).
    // The name must end its clause ("… as the API key.", "… is the key for prod"):
    // "<sha> is the key commit" names a commit, not a key (review of #965).
    re: new RegExp(
      `(?<![^\\s"'(])${NAMED_KEY_VALUE}["'\`]?(?=[ \\t]+(?:as|is|was)[ \\t]+(?:the|my|our|your|an?)[ \\t]+(?:[\\p{L}\\p{N}._-]{1,30}[ \\t]+){0,2}${NAMED_KEY_NAME}(?![\\p{L}\\p{N}_])[ \\t]*(?:[.,;:!?)]|\\r?\\n|$|for(?![\\p{L}\\p{N}_])))`,
      "giu",
    ),
    value: 1,
    skip: (v, match) => bareKey(match, v) && !keyShaped(v),
    why: "A key or token said before its name.",
  },
];

export interface SecretsScan {
  /** The text with every credential replaced by `[REDACTED:family]`. */
  redacted: string;
  /** Family + count + site. Never the secret, never its hash. */
  findings: SecretFinding[];
  fired: boolean;
  /** True when nothing but redaction placeholders and punctuation remain. */
  emptyAfterRedaction: boolean;
}

function redactOne(
  text: string,
  p: SecretPattern,
  hit: () => void,
  captured?: (value: string) => void,
): string {
  // A fresh regex per call: a module-level /g regex carries `lastIndex` state,
  // and a shared mutable cursor across callers is a bug waiting for a Tuesday.
  const re = new RegExp(p.re.source, p.re.flags);
  if (p.extent !== undefined) return redactByExtent(text, re, p, hit, captured);
  return text.replace(re, (...args: unknown[]): string => {
    const match = String(args[0] ?? "");
    const mark = `[REDACTED:${p.family}]`;
    if (p.value === 0) {
      hit();
      captured?.(match);
      return mark;
    }
    const raw = args[p.value];
    const val = typeof raw === "string" ? raw : "";
    const name = typeof args[1] === "string" ? args[1] : "";
    // A setting, not a secret: left exactly as it was, and not counted.
    if (val.length > 0 && p.skip?.(val, match, name) === true) return match;
    hit();
    if (val.length === 0) return mark;
    captured?.(val);
    const at = match.lastIndexOf(val);
    if (at < 0) return mark;
    return `${match.slice(0, at)}${mark}${match.slice(at + val.length)}`;
  });
}

/**
 * The anchor-and-extent form: every anchor `re` finds, `p.extent` says what after
 * it is the value. Ranges never overlap and never move backwards, and the scan
 * resumes after a taken value, so the pass stays linear.
 */
function redactByExtent(
  text: string,
  re: RegExp,
  p: SecretPattern,
  hit: () => void,
  captured?: (value: string) => void,
): string {
  const mark = `[REDACTED:${p.family}]`;
  let out = "";
  let from = 0;
  for (let m = re.exec(text); m !== null; m = re.exec(text)) {
    if (m[0].length === 0) re.lastIndex += 1;
    const range = p.extent?.(m, text) ?? null;
    if (range === null) continue;
    const [start, end] = range;
    if (start < from || end <= start || end > text.length) continue;
    hit();
    const value = text.slice(start, end);
    if (p.propagateIf === undefined || p.propagateIf(value)) captured?.(value);
    out += text.slice(from, start) + mark;
    from = end;
    if (re.lastIndex < end) re.lastIndex = end;
  }
  return from === 0 ? text : out + text.slice(from);
}

function unquote(value: string): string {
  return /^(["']).*\1$/s.test(value) ? value.slice(1, -1) : value.replace(/[,;]+$/, "");
}

/**
 * Which captured values are carried to their other copies. Eight characters at
 * least, and something no ordinary word has — a digit, both cases, or a symbol
 * other than `-`, `_` and `.` — so `secret: "production"` never takes every
 * "production" in the text with it.
 */
function propagatable(value: string): boolean {
  if (value.length < 8 || /\s/.test(value)) return false;
  return /\d/.test(value) || (/[a-z]/.test(value) && /[A-Z]/.test(value)) || /[^A-Za-z0-9._-]/.test(value);
}

const COPY_FENCE = /[A-Za-z0-9+]/;

/** Replace every fenced literal occurrence of `value`. Linear per value. */
function replaceLiteral(text: string, value: string, mark: () => string): string {
  let out = "";
  let from = 0;
  for (let at = text.indexOf(value); at !== -1; at = text.indexOf(value, at + 1)) {
    if (at < from) continue;
    const before = at > 0 ? text[at - 1] ?? "" : "";
    const after = text[at + value.length] ?? "";
    if (COPY_FENCE.test(before) || COPY_FENCE.test(after)) continue;
    out += text.slice(from, at) + mark();
    from = at + value.length;
  }
  return from === 0 ? text : out + text.slice(from);
}

/** Everything this module wrote, removed — used to answer "is there anything left?". */
export function stripRedactions(text: string): string {
  return text.replace(new RegExp(REDACTION_RE.source, REDACTION_RE.flags), " ");
}

/**
 * THE scan. No options parameter, by design (see the header): there is nowhere
 * for a caller to put a disable flag.
 *
 * `site` is telemetry only — body, alias, handle, feeling, context — and can
 * never change the verdict.
 */
export function scanSecrets(text: string, site = "body"): SecretsScan {
  const counts = new Map<string, number>();
  const bump = (family: string): void => {
    counts.set(family, (counts.get(family) ?? 0) + 1);
  };
  // Values a `propagate` pattern captured, by family. Never logged, never
  // hashed — they live for the length of this call and leave only as marks.
  const spread = new Map<string, Set<string>>();
  let out = text;
  for (const p of SECRET_FAMILIES) {
    out = redactOne(
      out,
      p,
      () => bump(p.family),
      p.propagate === true
        ? (value) => {
            const set = spread.get(p.family) ?? new Set<string>();
            set.add(value);
            spread.set(p.family, set);
          }
        : undefined,
    );
  }
  // EVERY COPY, NOT THE FIRST ONE (review M3, re-review R2/R4). A value caught
  // by its context is taken out wherever else it stands — as a LITERAL, not as
  // a run of base64: a copy glued on by `=`, `/`, `?`, `&`, `:` or `@`
  // (`export SK=S1`, `?sk=S1&`, `s3://bucket/S1/obj`) sits inside a longer run
  // and a run match never saw it. A copy is fenced only by "no letter, digit or
  // `+` either side", so a longer token that merely CONTAINS the value is left to
  // its own families. `propagatable` decides which values travel at all.
  if (spread.size > 0) {
    const familyOf = new Map<string, string>();
    for (const [family, values] of spread) {
      for (const value of values) {
        const bare = unquote(value);
        if (propagatable(bare)) familyOf.set(bare, family);
      }
    }
    // Longest first, so a value that contains another is taken whole.
    for (const [value, family] of [...familyOf.entries()].sort((a, b) => b[0].length - a[0].length)) {
      out = replaceLiteral(out, value, () => {
        bump(family);
        return `[REDACTED:${family}]`;
      });
    }
  }
  const findings: SecretFinding[] = [...counts.entries()].map(([family, count]) => ({
    family,
    count,
    site,
  }));
  const residue = stripRedactions(out).replace(/[^\p{L}\p{N}]/gu, "");
  return {
    redacted: out,
    findings,
    fired: findings.length > 0,
    emptyAfterRedaction: findings.length > 0 && residue.length === 0,
  };
}

/**
 * The convenience form: redacted text, nothing else. Every text-returning export
 * of `encode/` funnels its output through this, so the gate is universal by
 * construction rather than by everyone remembering (scar §7).
 */
export function redactSecrets(text: string): string {
  return scanSecrets(text).redacted;
}

/**
 * Redacted, THEN cut to `max` characters (2026-12-22). Never ends inside a mark.
 */
export function redactedTo(text: string, max: number): string {
  const whole = redactSecrets(text);
  if (whole.length <= max) return whole;
  const cut = whole.slice(0, max);
  const at = cut.lastIndexOf("[");
  return at !== -1 && whole.startsWith(REDACTION_MARK, at) && !cut.includes("]", at) ? cut.slice(0, at) : cut;
}

/** The values the scan takes out of `text`, as they were written there: what stands where each mark does. */
export function takenOut(text: string): string[] {
  const { fired, redacted } = scanSecrets(text);
  if (!fired) return [];
  const between = redacted.split(new RegExp(REDACTION_RE.source, REDACTION_RE.flags));
  const values: string[] = [];
  let at = between[0]!.length;
  between.slice(1).forEach((piece, n) => {
    const to = n === between.length - 2 ? text.length - piece.length : text.indexOf(piece, at + 1);
    if (to < at) return;
    values.push(text.slice(at, to).trim());
    at = to + piece.length;
  });
  return values.filter((v) => v.length >= 4);
}

/** `words` with a mark for each of `values` in it, whatever its case, or for nine digits or more in another grouping. */
export function withoutValues(words: string, values: readonly string[]) {
  let out = words;
  for (const v of values) {
    const exact = v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${exact}(?![\\p{L}\\p{N}])`, "giu"), () => TAKEN);
    const digits = v.replace(/\D/g, "");
    if (digits.length >= 9 && /^[\d .–—-]+$/.test(v)) out = out.replace(/\d[\d .–—-]{7,}\d/g, (run) => (run.replace(/\D/g, "") === digits ? TAKEN : run));
  }
  return out;
}
const TAKEN = `${REDACTION_MARK}value]`;

const TITLE_JOINS = new Set("vs versus from to and or of for the an is was in on at by with as my our your his her their its not than then no number numbers num card cards ssn ssns".split(" "));
/**
 * A title without its secrets (2026-12-22): taken out rather than marked, since a
 * title is a name and a line in every list. A value the scan takes out of the `text` it
 * names goes too, though it looks like one only there. Empty when only joining words are
 * left. A title with none in it comes back as it was sent.
 */
export function redactTitle(title: string, text = "") {
  const scan = scanSecrets(title === "" ? "" : withoutValues(title, takenOut(text)), "handle");
  if (!scan.fired && scan.redacted === title) return title;
  const rest = stripRedactions(scan.redacted)
    .replace(/[([{"'`]\s*[)\]}"'`]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/ (?=[)\]}:;,.])/g, "")
    .replace(/^[\s:;,.=#|/–—-]+|[\s:;,=#|/–—-]+$/g, "");
  return (rest.match(/\p{L}{2,}/gu) ?? []).some((w) => !TITLE_JOINS.has(w.toLowerCase())) ? redactSecrets(rest) : "";
}

/** The families that are a number someone wrote, not a credential: in a title they are taken out, and the memory is kept. */
export const NUMBER_FAMILIES: ReadonlySet<string> = new Set(["card-number", "ssn"]);

/** True when a string carries any credential shape at all. */
export function containsSecret(text: string): boolean {
  return scanSecrets(text).fired;
}
