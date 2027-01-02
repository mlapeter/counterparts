# `encode/` — NOTES

Working notes beside the contract. **`CONTRACT.md` is the spec; this file never
edits it.** Where the contract was silent, or where two readings were available,
the choice made in the code is recorded here so the next reader does not have to
re-derive it — and so the owner can overrule any of it cheaply (constitution
line 13: decisions are defaults).

*(First build, 2026-08-25.)*

## Ambiguities resolved — simplest reading, recorded

1. **Encode returns INTENTS; it never writes.** The contract says a fully-gated
   proposal moves zero durable state, but never says who moves state on the happy
   path. Simplest reading: encode is pure, and its entire output surface for
   durable change is `DurableEffect[]`, which `remember/` applies. That makes
   guarantee 3 structural — encode holds no store handle, so "moves zero durable
   state" is not a discipline anyone has to keep — and it makes the enumeration
   scar §7 asks for cheap: the effect union names every state kind a chunk could
   move, so the test asserts per state kind rather than per happy path.

2. **The universality test is a two-part promise, and only one part can exist
   yet.** Guarantee 1's full form source-scans *every caller* of the paths where
   text becomes canonical, "including every outpost". `remember/`, the adapters,
   and any import path do not exist yet, so that half is **deferred to the
   coordinator** — it is a suite-level test, not an `encode/` test. What ships
   here instead is the half that does not depend on callers: **every
   text-returning export of this module runs its output through `redactSecrets`
   before returning**, whatever order a caller invoked things in. A caller that
   reaches past the battery still cannot get an unredacted string out.

3. **Non-ablatability is enforced four ways, none of them a comment.** (a) No
   function in `secrets.ts` takes an options object, so there is nowhere to put a
   flag; (b) `SecretsGateStatus` excludes `"stood-down"`, so the disabled state
   is not representable in telemetry; (c) `assertNoSecretsBypass()` refuses at
   runtime any option key matching `/secret|redact|credential/i`, which stops an
   untyped JavaScript caller too; (d) the output-side redaction of (2).

4. **"All five checks run" is literal — no short-circuit on refusal.** The
   battery runs precision, aliases, emotion, and the floor even after secrets has
   already rejected the proposal. A short-circuit would report one reason and hide
   three, and "all five ran" would stop being checkable from the records. Cost:
   a few microseconds on a proposal that is going to die anyway.

5. **Refusal reasons collect like physics' verdicts.** `blockedBy` carries every
   blocking reason and `reason` is the first — the same shape as
   `promotionEligibility()` and `pruneVerdict()`. An all-secret proposal reports
   BOTH `empty-after-redaction` and `content-empty`, because both are true.

6. **A secret is never hashed.** The contract's telemetry vocabulary says "gate
   name, kind, hashes", but `hashText()` of a low-entropy credential is
   reversible — the store already names this hazard (§16 G9, `RemovalNote`
   carries no content hash for exactly this reason). Findings therefore carry
   **family + count + site**, and the only hash logged is the hash of the
   REDACTED content.

7. **Whole-word matching is case-insensitive, with no option.** "Verbatim in the
   source" is a claim about the words, not about the shift key. An option is how
   two callers drift apart, and §8 G3 requires *one* definition shared with schema
   birth — so `occursAsWholeWord()` takes no flags. `schemas/` must import it
   rather than write its own.

8. **Hyphens and apostrophes are word characters.** This is what makes "self" fail
   to match "self-contained" — v1's measured false positive, worth 21% of the self
   schema's matches. It also means a hyphenated name ("claude-code") matches as
   one word, which is the behavior you want anyway.

9. **A secret in an alias DROPS THE ALIAS; a secret in a name REJECTS THE
   PROPOSAL.** Both come from §3, and the asymmetry is deliberate: an alias is a
   retrieval handle, so losing it costs a retrieval, while a *name* becomes an
   entity the store indexes, and "a credential must never become an entity the
   store indexes" is the ops rule. Aliases and handles are both exempt from
   *hedging* ("a name is not a claim") and neither is exempt from the secrets scan.

10. **Precision hedging runs in ONE pass over the original content.** A second
    pass turns "mid-July 2026" into "mid-July around 2026". Alternation order is
    therefore load-bearing: a quoted region is consumed whole before anything
    inside it is considered, and a month+year is consumed before the bare year
    inside it can be hedged separately.

11. **Month+year is consumed but not changed.** Month-level *is* the hedge
    granularity v1 chose ("mid-July"), so "July 2026" is already at the target
    precision. It is matched only so the `2026` inside it cannot be separately
    hedged to "around 2026".

12. **The floor measures redaction-stripped text.** `[REDACTED:google-api-key]` is
    26 characters of nothing; counting it would let a proposal that was entirely
    a credential clear a length floor. Stripping first is also what makes an
    all-secret proposal report both of its true reasons (note 5).

13. **The emotion exemption waives the quote requirement, nothing else.** §5 G5
    says the exemption is evaluated "against that proposal's own span, only when
    the subject is the author itself and the feeling is non-empty". Reading: when
    the span *is* the author stating its own feeling, requiring a citation from
    the span is circular, so the citation is waived — the type and subject
    requirements are not. A flag set on a claim about someone else's interior is
    `exemption-not-available`, refused at the refusal site.

14. **No emotion classifier is built.** §4 says the channel does not ship enabled
    until it re-earns a ≥0.80 fired-cue precision bar. Building it disabled would
    be machinery in anticipation of a failure (Amendment 15), so it does not
    exist — and because it does not exist, `emotionClassifierRecord(true)` reports
    `skipped`, not `ran`. Asking for a channel that is not there is loud; leaving
    it off is silence.

15. **Novelty is computed against the SHOWN slice, not against every schema.**
    Prediction error is error against what the author could actually see; a schema
    preselection never showed cannot have been predicted from. A consequence worth
    naming: a blind chunk has a null novelty *by construction*, so the blind rate
    and the null-novelty rate are the same measurement, which is the property
    §5 G7 wants (the prompt builder and the counter cannot disagree).

16. **Task-state discrimination is not a battery gate.** §3 keeps "task-state is
    not memory, discriminated at encode time by one question: would this still be
    a true memory worth holding after the date passes?" That question is answered
    by the *author*, not by an engine-side check — there is no computable test for
    it — so it belongs to `remember/`'s authorship ask and `prospective/`'s
    arming, not to a gate that runs with no model in the loop. Named here so the
    omission is a decision rather than an oversight.

17. **Observer suppresses effects but still computes.** Encode holds nothing
    durable, so there is no store seam here to refuse at; the honest v2 shape is
    that an instrument may *measure* the gates and emits no intents. The
    stand-down is logged (`encode.observer.standdown`), so a stood-down instrument
    stays distinguishable from a broken hook (scar E7, observer-mode G5/G6).

18. **The AWS SECRET access key is caught by context, never by shape alone** (2026-09-23,
    handoff INTERFACE-GAPS §6; hardened by the PR #189 review). The key id has a prefix
    (`AKIA…`) and always had a family; the 40-character secret beside it has none — it is
    base64's alphabet, and that shape alone also matches a CamelCase identifier or a path.
    The 09-20 review measured the consequence: id redacted, secret stored verbatim, in a
    handoff and, by the same battery, the journal and the self page.
    `aws-secret-access-key` is three patterns under one family name:
    (a) the value under its own NAME — `aws_secret_access_key`, `AWS_SECRET_ACCESS_KEY`,
    `"SecretAccessKey"`, `aws configure`'s prompt, and the four forms with no `=` (review
    M4): `aws configure set aws_secret_access_key …`, a Dockerfile `ENV …`,
    `os.environ["…"] = "…"`, XML `<SecretAccessKey>…`. The value must carry a digit, `/`
    or `+` as well as a letter, so a prose word after the name is not taken (review m8);
    (b) a fenced, mixed-case 40-character token within 200 characters AFTER a key id; (c)
    the same BEFORE one. (b) and (c) anchor on the id's PLACEHOLDER — so text an older
    build half-redacted is finished by a re-scan — through a LOOKBEHIND and a LOOKAHEAD,
    not inside the match: the first version consumed its anchor, so one id redacted one
    token and a repeated secret, an old and a new one, or two ids followed by two secrets
    left the second verbatim (review M3). And every value any of the three captures is
    then redacted EVERYWHERE else it stands, in one linear pass over the text's maximal
    base64 runs (`propagate`): one verbatim copy further down is the whole leak.
    Near a key id, two kinds of PATH are left alone (review m8): a run straight after `~`
    or `.`, and one that starts at a well-known absolute root (`/Users/`, `/home/`, …). A
    bare leading `/` is NOT excluded — one real secret in 64 begins with one, and the cost
    of the other error is a redacted path. A bare 40-character token with no name and no
    id nearby is LEFT ALONE: a declared non-goal. Proved in `test/secrets-aws.test.ts`,
    including every entrance.

19. **The catch-all's fence was the ROOT cause, and is fixed for every name** (2026-09-23,
    PR #189 review M5). `assigned-credential` began with `\b`, and an underscore is a word
    character, so it never fired inside a snake_case name: `DB_PASSWORD=…`, `JWT_SECRET=…`,
    `AWS_SESSION_TOKEN=…`, `HF_TOKEN=…` were stored verbatim through every entrance. It is
    fenced now by "no letter or digit before" (`(?<![A-Za-z0-9])`), the JSON form's closing
    quote may sit before the `:`, and `session_token` joins the list. The TRAILING `\b`
    stays and is the false-positive guard: a name must END in the keyword, so
    `MAX_TOKENS`, `TOKEN_URL`, `SECRET_ROTATION_DAYS` and `PASSWORD_MIN_LENGTH` never match.
    A value that is a small integer (five digits or fewer), a boolean or a null word is a
    setting, not a credential, and is left alone; six digits or more under a
    password-shaped name is still redacted, because a numeric password is a password. A
    QUOTED placeholder is recognised as a placeholder too — without that, the widened
    fence let this family re-redact the AWS family's own `KEY="[REDACTED:…]"`.

20. **The re-review's residuals (PR #189, R2–R4, R6, R10), and the trades they cost**
    (2026-09-23).
    - **Every copy, as a literal** (R2). Propagation now replaces every LITERAL
      occurrence of a caught value, fenced only by "no letter, digit or `+` either side",
      so a copy glued on by `=`, `/`, `?`, `&`, `:` or `@` (`export SK=S1`, `?sk=S1&`,
      `s3://bucket/S1/obj`) is taken; the run-match it replaces never saw those. And
      beside a key id, a token straight after `identifier=` (`key=S`, `sk=S`) is the
      pair's first copy. Values travel only if `propagatable`: eight characters or more,
      no whitespace, and a digit, both cases, or a symbol other than `-_.` — so
      `secret: "production"` does not take every "production" in the text with it.
      Propagation now covers every NAMED family, not only AWS (R4).
    - **Hard-coded fallbacks** (R3): the AWS name may be followed by `, "…"`, `|| "…"` or
      `?? "…"` (`os.getenv("…", "S")`, `process.env.X || "S"`). The generic catch-all takes
      `||` and `??` but NOT the `, "…"` form: with names as common as `token`, it matched
      every JSON array of strings and every `"family":"…-key","count"` telemetry row, found
      the first time the store-walk test ran. So `os.getenv("DB_PASSWORD", "x")` is caught
      only if its value is caught some other way.
    - **More names** (R4): passwords get their own pattern — four characters are enough,
      and `,` / `;` may be inside one; `pgpassword` and `secret_key_base` are keywords; a
      case-SENSITIVE pattern takes camelCase (`dbPassword`, `apiToken`, `webhookSecret`) and
      SCREAMING prefixes glued to PASSWORD (`MYSQLPASSWORD`). A bare camelCase `Key` is
      not a keyword (`primaryKey`, `sortKey`, `cacheKey`).
    - **Settings, not secrets** (R6), in code (`isSetting`) rather than a lookahead: a
      boolean or null word; a number — EXCEPT six digits or more under a password-shaped
      name, which is a PIN (a deliberate difference from "purely numeric is a setting":
      `input_token = 123456` stays, `DB_PASSWORD=12345678` is redacted); unquoted, a code
      reference whose first identifier has no digit (`self._refresh`,
      `settings.DB_PASSWORD`, `Optional[str]`, `os.environ["X"]`); unquoted after a `:`, a
      type name (`str`, `SecretStr`, a CamelCase word of letters only). The trade: a
      password that is itself a digit-free dotted word (`my.pass.word`) or, after `:`, a
      two-part CamelCase word (`HunterTwo`) is read as code and left alone.
    - **Letters-only secrets** (R10): the named form also takes exactly 40 mixed-case
      letters — the ~1 in 4,000 AWS secrets with no digit, `/` or `+`. A prose word after
      the name is never 40 letters.
    - **Left**: a 40-character RELATIVE path beside a key id (`src/…`, review N2) is still
      redacted — over-redaction, the safe direction.

21. **A password named in a sentence is its own family, `password`** (SX1, 2026-11-09; rebuilt in
    the fix round of #788). A reviewer said a password in a sentence and it was kept word for
    word, in the memory and in the raw buffer: every family above wants a shape, or a name with
    `:` / `=` straight after it. The sentence stays: "my wifi password is [REDACTED:password]".
    - **Anchor, then extent.** The first build put the value in the regex, and an adversarial
      review measured it: 26 of 53 phrasings leaked (a multi-word passphrase, "password for the
      router: <value>", "changed my password to <value>", "password? it's <value>") and 28 of 97
      ordinary sentences were cut ("is sent over TLS", "is case-sensitive", "is argon2id",
      "Password - Show"). A regex cannot say "a lowercase word with more of the clause after it
      is the sentence" clearly. Now `re` finds only an ANCHOR (a name, an optional short clause,
      a connector) and `SecretPattern.extent` reads what follows, in code (`proseValue`):
      a quoted run that closes on the line within 64 characters; a passphrase or a run of
      Capitalised words to the end of its clause; a short clause after a colon; otherwise one
      token. After the fix: 4 of 53 kept, 2 of 97 cut, every row in
      `test/secrets-prose-password.test.ts`.
    - **The costs are not symmetric.** A missed password is stored (on a server, for a hosted
      person); a false positive costs one word of a sentence about passwords. Where the choice
      is between them, this takes the word ("the password is important" is cut).
    - **Names**: password (and three typos), passwd, passcode, passphrase, pass code, PIN (code,
      number), pw, a door / gate / alarm / lock … code, a wifi key, a pass followed by a colon where a field starts
      (not "first pass: 74%"), and contraseña, mot de passe, mdp, Passwort, Kennwort, senha.
      Not `pwd` (the working directory), not `code` or `key` alone.
    - **Connectors**: is / was (es, est, ist, war, é, era, and "iz") with up to three adverbs,
      "set to", "the word"; `'s`; a colon after a clause; `->`; a spaced dash; `?` (and "? it's");
      `to` after change / set / reset; or none. A weak connector (none, a dash, an arrow, `?`,
      `pass:`, a value on the next line) takes only a value that looks like a secret on its own
      (a digit, or a symbol among letters). Three more anchors, same family: "it's <value>" and
      "set it to <value>" with a password named on the same line, and "<value> is my password".
    - **The guard** (`isProseWord`, `describes`): grammar words, a short list of what a password
      IS (required, wrong, weak, …), irregular participles (sent, written, kept, overwritten, …),
      endings (-ly -ed -ing -able -ible -less -ful -ous -ive -ic), a hyphenated word whose last
      part is one of those ("case-sensitive", "base64-encoded"), algorithms (bcrypt, sha256,
      argon2id, utf-8), paths, URLs, placeholders, and code (brackets, a call, a dotted
      reference). A PIN or door code is 4–12 digits, and a year with a noun after it is not one.
    - **Playwright false positive (9,700-memory dry run):** only bare, same-line `pw` exempts a version, and `PW_VERSION` bounds it (major `1`, as Playwright has only been 1.x; minor and patch up to two digits, no leading zero, only a named prerelease tag such as `-beta.1`); explicit connectors, dates, IPs, mixed digit/letter values and a version with a made-up word suffix still redact. Review of #794: an unbounded shape leaked 12 numeric passwords. A re-review leaked 7 of 10 short ones (a decimal of two or three digits after the word) until the major was pinned to 1; a 1.x number with two-digit minor and patch stays the known trade.
    - **Brackets, `=` and `;` in a value** (`bracketed`, 2026-12-22): they end a value because `password is
      flags["x"]` is code. After "password is / was / to", a token with a letter and a digit or symbol that
      is not a call, an index, a setting (`min=8`), a comparison or a tag is read whole to the next space.
      A capitalised word with four digits or more in brackets or after `=` is a value too, unless it is a
      type's or a limit's name; after a dash or alone on the next line, only with both cases and a digit.
      Measured on this repository and its packages (76 million characters, 10,069 lines that name a password): no line changed.
    - **Never across a line**, except one secret-looking token alone on the next line; a stray
      apostrophe does not open a quoted run.
    - **Linear.** Every newline search and lookbehind is bounded: a lookbehind before `pass` ran
      at every position of a long run of spaces (43 s at 200 KB) until it moved after the word,
      and the scaling shapes are in the test.
    - **`:` and `=` straight after a name stay the catch-all's**, which has the code guards.
      `pw` and `passcode` joined its password names, and `passcode` the PIN pattern.
    - **The raw buffer crosses the same scan** (`remember/spans.ts`, injected by `Counterpart`).
    - **Second review, fresh sentences** (20 of 70 kept, 11 of 88 cut; now 5 of 70 and 2 of 88,
      both of those the catch-all's on master too; `test/secrets-prose-password-review2.test.ts`).
      The causes: a Windows `\r` stayed on the last word and hid it from every list (the line is
      now cut at `\r\n`); a passphrase or colon took a whole describing clause (now only a run that
      reads as one: two to eight words, no function word, three not describing a password; a seed
      or recovery phrase runs whole); measurements and versions ("1200ms", "12/15", "v2.1") and
      password-manager names (1Password, LastPass, …) are words; "it's <value>" needs the name in
      its own clause, not 80 characters away; `pwd` counts in a possessive or "the pwd for" frame;
      an emoji or `**` before a value is stepped over; lock combinations and dashed codes are
      digits; an aside (", if you need it," / "(case sensitive)") may sit before the verb; a
      table cell or a comma may connect. A plain-word value is no longer carried to its other
      copies ("my password is" a weekday took every copy of the weekday): only a secret-shaped one.

22. **Card numbers and SSNs are two families of the same gate** (2026-12-22, `numbers.ts`).
    - **The whole run is read, not a match in it.** A run is digit groups joined by one or two spaces or
      one dash (in fours, a dot, for a usual card standing alone). A 22-digit tracking number printed in fours holds a sixteen-digit window, and one
      window in ten passes Luhn, so a card must start and end where the run lets it.
    - **Prefix, length and Luhn, always all three.** The length is what keeps an IMEI (fifteen
      digits with a Luhn digit of its own, from 35, 01, 86 or 99): only American Express is fifteen,
      from 34 and 37. The usual lengths in a printed grouping or unbroken need nothing more.
      Thirteen, seventeen and eighteen digits, an unbroken nineteen that is not UnionPay's, and any other
      grouping need a card word near: thirteen from 4 is also a barcode, eighteen a message id.
    - **The words beside it can only save a number.** "tracking", "IMEI", "order number", "#" … straight
      before it, or "is my tracking number" after, keep it. "The order: <card>" in printed groups is a
      payment and goes, and so does "my card for the hotel booking is <card>": the card is what is named. A letter, "_", "+" or a decimal point against it keeps it too.
    - **SSN**: a dashed 3-2-4 the SSA could issue, unless its own words call it something else. With
      spaces, or as nine digits unbroken, only beside "SSN", "SS#", "SS number", "social security" or "social": three plain
      numbers with a space between look the same, and 89% of random ones were cut before the word was
      required. ITINs (9xx) are out, by the brief.
    - **First in the table**, or a PIN or code family took one group of a card and left the other
      twelve digits. A clause word may now be one of these two marks, so a PIN said after a card still goes.
    - **Measured** (`test/number-corpus.ts`, made up; 31 other kinds of number, 2,000 sentences each way, the
      label rule and the sentences written by the same hand). Named by its own words: 114 of 62,000 cut, all
      in lists of four 4-digit numbers (3%) and random digits nothing names. With no word at all: 2,079 of
      62,000, of which 1,764 are bare dashed 3-2-4 part numbers, the very shape of an SSN; 16 random digits
      2 to 3%, an IMEISV 6%, a 15-digit FedEx number under 0.1%. Missed: 0 of 5,000 cards and 0 of 10,000
      SSNs in the usual shapes.
    - **A title loses the number, not the memory** (`redactTitle`): a number can be a false alarm, and
      refusing cost the whole write. A title left with no words is dropped. A password or key in a title
      still refuses, as for any secret in a name.
    - **Scan, then cut** (`redactedTo`), for a dream or reflection over its length. `settlesWhen`, chapter,
      dream and reflection titles, the self page's reason and a core decision's why are each scanned where
      they are written, for every family. So are a refused id in the credit row and on a reflection, a
      project's name and a scope's note.
    - **The content ledger hashes the redacted words** (`remember/proposals.ts`), entry 6's rule. So text the
      scan took something out of is never refused as a repeat: the value may be what changed. The same write
      sent twice then lands twice, both without the value.
    - **A card word names its own number.** An odd grouping, a rare length and a number in a link or a path
      need it straight before or after (`namedCard`); "business card", "loyalty card" and the like are not
      card words, and a link's own key ("?card=") is. An SSN's nearer label wins over "policy", "claim" and
      the rest (`NOT_SSN`), which save a dashed number they name; "loan", "license", "job", "file", "account", "permit"
      and "registration" only with "number", "no." or "#", since they often say what it is for.
    - **A tag that repeats what was taken out of the text is dropped** (`tag-screen.ts`), and a title loses it
      (`redactTitle` reads the text it names).

## Calibration status (scar §2.8, guarantee 13)

Every threshold in `tunables.ts` carries the v1 measurement it inherits and a
window naming what breaks on each side. Two carry a **standing warning**:

- `SEMANTIC_FLOOR = 0.60` was calibrated on **trace-length** text and is applied
  here to **chunk-length** text. This is contract open question 2 and v1's own
  live watch. It must be recalibrated on the text length v2 actually sees before
  anyone trusts the number.
- `FLOOR_MIN_CHARS / FLOOR_MIN_WORDS` inherit v1's fixture calibration, not a
  measurement against v2's corpus, which does not exist yet. Re-measure at replay.

## Open, for the coordinator

- The `encode` / `remember` boundary (contract open question 1, module map's third
  standing check-in question) is **untouched by this build**: encode is a separate
  module with one chokepoint, which is the argument *for* separateness. Nothing
  here forecloses folding it into `remember/`'s pipeline later.
- The cross-module half of the universality test (note 2) belongs to the suite,
  once there are callers to enumerate.

## 2026-10-03 — `wordTokens`

`words.ts#wordTokens(text)`: the text's runs of word characters, lower-cased, by the same
`WORD_CHAR` class the whole-word matcher uses. It is a prefilter's index and never a match:
`schemas/aliases.ts#AliasIndex.scanner` tries only the terms whose first word is among
them and confirms each with the one rule, so a second definition of a word cannot drift in.

## 2026-10-09 — `PredictionCheck` removed

`ChunkInput.predictionChecks`, `EncodeResult.predictionChecks`, the `prediction.check`
`DurableEffect` and the `droppedPredictionChecks` count on `encode.fullyGated` are gone. No
caller ever fed the field: `encodeChunk` is reached only from the fallback sweep
(`bridge.ts#gateSweepChunk`), whose intake has no `checks` (replay INTERFACE-GAPS §1a), and
nothing applied the effect. A channel nobody writes is not a guarantee, only code to keep in step. Scar §7b
stands by construction now: a fully gated chunk returns no effects, and there is no second
list to leak through. The surprise-in-time idea (a memory checking what a schema predicted)
can revive it from git history (`git log -S predictionChecks`) once something produces the
checks.

## 2027-01-01 — the floor in scripts without spaces

`remember` refused "母は京都に住んでいる。" ("my mother lives in Kyoto") as too few words: words were counted by spaces,
and the 20 characters are an English sentence's. Korean has spaces and was refused on the characters. **Both numbers
stay** (they keep out stubs and fragments); what changed is the measure, `words.ts#floorMeasure`. Words inside a run of
Japanese, Chinese, Thai, Lao, Khmer or Burmese come from `Intl.Segmenter`. A Han character counts 3, a Hangul syllable
2, a kana 1.5, and a space is counted between words where none is written. The weights are a working default, set so
that one sentence measures about the same in each language.

- A text with none of these scripts measures exactly as before: 200,000 made-up ones and 63 chosen by hand (accents
  typed apart, emoji, keycaps, Cyrillic, Arabic, Hindi), old against new, none differed.
- Word breaks are the runtime's own dictionary: Bun 1.3 (ICU 74) and Node 22 and 24 (ICU 78) agreed on all 46 samples. A test
  asserts kept or refused on sentences clear of the line, not the counts.
- At the line, as in English: "Sam住在北京" misses the 20 characters, as "Mom lives in Ohio" does.
- `reconsolidation.ts#detectSlot` passes over a text mostly in these scripts (`words.ts#meaningBlind`): the meaning
  table reads "mother" and "father" as the same there, and marked the older sentence as maybe out of date.
- **Not done:** word search indexes a-z and 0-9 only (`store/cache.ts#tokenize`), so such a memory is found by meaning
  or not at all. A Hindi word is still cut at its vowel signs here, which only makes the floor easier to pass.
