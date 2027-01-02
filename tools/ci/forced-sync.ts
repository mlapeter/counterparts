/**
 * THE EXISTING SUITE AS SOMEBODY WHO SYNCS LIVES IT: every store a test opens has
 * sync on (`test/force-sync.ts`), and every test must still pass, but for those
 * named here with why. Wrong both ways: a failure that isn't named, and a named
 * test that passes now or is gone. And every write a real tool, hook or command
 * makes outside a door must be one named in `UNTOLD`: the others hear of such a
 * one only as the rows are read again, late and without what was done.
 *
 *   bun tools/ci/forced-sync.ts <part> <of> <dir>    run one part, its output and junit file into <dir>
 *   bun tools/ci/forced-sync.ts short <dir>          only the files in `SHORT`
 *
 * `test/sync-*.test.ts` stay out: they turn sync on themselves, each as it needs it.
 */
import { spawnSync } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

import { split, testFiles } from "./suite-parts.js";

const SYNC_OFF = "it says a fresh store has nothing to mend, and a store that syncs with no account signed in has";
const ONE_THREAD = "its two processes are one thread, so the second can't wait for the first to finish its write; two real ones are in test/sync-a-days.test.ts";

// Tried 2027-01-01 and left: giving the night as the test's store closes, so that the child finds it. The child has its
// own environment and so its own time zone, and for hours of each day another date than the test.
const NO_ACCOUNT = "it starts the real nightly run, or the memory server, as its own process, which has no account to give it the night; with one, test/sync-e-nights.test.ts";
const FINISH = "the finish is one write with sync on, so one cut short takes its births back, and the retry may make them";

const NO_WORD = "with sync on and no account to ask, a delete waits up to 14 days for an undo made elsewhere, so a sweep at 24 hours erases nothing; the ends of that wait are in test/sync-e-deletes.test.ts";
const TWO_ALIKE = "the first one is still there (as above), and in a store of only two memories with the same words a search ranks those words at nothing; whether the test finds it depends on the files run before it";
const WAKE_GOES = "with sync on the saved wake is composed again as the erase is made, so there is no old one left to read past; what every reader then gets is in hosted/test/sync-e-quoted.test.ts";

const NAMES_ALL = "with sync on a night is asked to name every memory it draws on, as that decides what may leave this computer; with sync off the words are the golden's";

/** file, the test's own name, why. */
export const EXPECTED: readonly (readonly [file: string, test: string, why: string])[] = [
  ["test/doctor.test.ts", "exits 0 when nothing is red", SYNC_OFF],
  ["test/doctor.test.ts", "day 0: a store that has never held a boundary has no amber", SYNC_OFF],
  ["test/doctor.test.ts", "day 1: the first boundary is today's and the night run has not finished, so Sweep, Sleep, Backfill and Snapshots say so in green", SYNC_OFF],
  ["test/handoff-written-again.test.ts", "two processes on one session's handoff: the words the second replaces are the first's, and both are kept", ONE_THREAD],
  ["test/night-child-error-text.test.ts", "end to end through bin/nightly.ts, the stand-in first on PATH: the row says signed out", NO_ACCOUNT],
  ["test/reflect-beliefs.test.ts", "the births budget is on the row at each birth: a finish cut short after its births cannot birth past it on retry", FINISH],
  ["test/night-holes.test.ts", "`claude -p`, then the Agent SDK, pass and spend nothing; a person's prompt starts the one night", NO_ACCOUNT],
  ["test/night-holes.test.ts", "a person's background session (cli, ATTENDED=0): the night starts, and nothing is told or claimed for nobody", NO_ACCOUNT],
  ["test/night-holes.test.ts", "a host this code has never heard of (claude-brand-new, ATTENDED=0): the night starts, and nothing is told or claimed for nobody", NO_ACCOUNT],
  ["test/night-holes.test.ts", "an editor the host's list missed (claude-vscode, ATTENDED=0): the night starts, and nothing is told or claimed for nobody", NO_ACCOUNT],
  ["test/dreaming-headless.test.ts", "the real entry point composes, starts the stub with the pinned session, and records the run", NO_ACCOUNT],
  ["test/dreaming-headless.test.ts", "a process under umask 022 that set 077 and starts nightly.ts the hook's way: the stub claude reads 0022", NO_ACCOUNT],
  ["test/night-usage.test.ts", "the real entry point records each child's tokens and, switched on, keeps their output", NO_ACCOUNT],
  ["test/log.test.ts", "the nightly run: start, the run's recorded state, and an end naming it", NO_ACCOUNT],
  ["test/self-core-from-beliefs.test.ts", "the reflection's bundle, its ask, its finish and the page written match the pre-lane-F golden byte for byte", NAMES_ALL],
  ["test/night-asks-golden.test.ts", "the night's composed asks match the golden written before the seat existed", NAMES_ALL],
  ["test/resave-after-delete.test.ts", "after the hold's erase: the sweep erases it, then the same words are stored", NO_WORD],
  ["test/resave-after-delete.test.ts", "the re-save survives: held, re-saved, a night, then the hold's erase — the new one stands and recall finds it", TWO_ALIKE],
  ["test/erase-clears-hash.test.ts", "claude.ai: delete_memory, then the sweep, with the server still open; a second memory in the same words keeps its own row", NO_WORD],
  ["test/ws1-held-wake.test.ts", "after an owner removal: every reader gets a fresh assembly with the deny-list — the other memory, never this one", WAKE_GOES],
  ["test/which-app-wrote.test.ts", "a night and a page written from an app name it, over real stdio; nothing else a call does leaves a row", NO_ACCOUNT],
];

const STARTERS = "a starter note stays on its computer until somebody changes its words (core/sync/merge/rows.ts, `starter`): each has its own, and its own build brings it up to date";

/** Store write, the function it comes from (a start of it, or "" for any), and why it needs no door. */
export const UNTOLD: readonly (readonly [site: string, from: string, why: string])[] = [
  ["appendRemovalRecord", "", "an erase's own steps, for the one that finishes it here; the delete itself is told"],
  ["openDream", "begin (src/core/dream/index.ts", "a night is told of as it finishes"],
  ["updateDream", "begin (src/core/dream/index.ts", "a night is told of as it finishes"],
  ["updateDream", "resume (src/core/dream/index.ts", "a night is told of as it finishes"],
  ["openReflection", "begin (src/core/dream/reflect.ts", "a night is told of as it finishes"],
  ["updateReflection", "begin (src/core/dream/reflect.ts", "a night is told of as it finishes"],
  ["updateReflection", "recordJoined (src/core/dream/reflect.ts", "a note to itself that no entry carries; the join is told by its own door"],
  ["put", "ensureIdentityCore (src/core/self/index.ts", "made as a store is first opened; it goes as the rows are read"],
  ["putMany", "plantTold (src/core/told.ts", STARTERS],
  ["revise", "reviseTold (src/core/told.ts", STARTERS],
  // So the next night of another computer doesn't take them up either: the night it heard of says it was shown them.
  ["updateDream", "requeueSpilled (src/core/dream/index.ts", "what a cut result held is this computer's to dream on again, and the night has gone by then"],
  ["put", "applyCards (src/core/dream/cards.ts", "each computer writes its own people's cards (CONTRACT, section 9)"],
  ["restoreSuperseded", "putBack (src/core/dream/cards.ts", "each computer writes its own people's cards (CONTRACT, section 9)"],
];

/** The files that caught a real fault in the first whole runs (2027-01-01), and the erase's own: run at each push to sync/integration. */
export const SHORT: readonly string[] = [
  "card-births",
  "doctor",
  "dreaming-headless",
  "erase-index",
  "handoff",
  "handoff-written-again",
  "hold-local",
  "mint-after-claim",
  "named-people",
  "night-child-error-text",
  "night-holes",
  "person-cards-weight",
  "reconsolidation-review",
  "reflect-beliefs",
  "retell",
  "same-links",
  "schemas",
  "slot-detector",
  "store-cold-open",
  "unsettled-competes",
].map((name) => `test/${name}.test.ts`);

const plain = (s: string): string =>
  s.replaceAll("&amp;", "&").replaceAll("&apos;", "'").replaceAll("&quot;", '"').replaceAll("&lt;", "<").replaceAll("&gt;", ">");

interface Ran {
  readonly file: string;
  readonly name: string;
  readonly failed: boolean;
}

export function ranIn(junit: string): Ran[] {
  return [...junit.matchAll(/<testcase name="([^"]*)"[^>]*? file="([^"]*)"[^>]*?(\/>|>([\s\S]*?)<\/testcase>)/g)].map((m) => ({
    file: m[2]!,
    name: plain(m[1]!),
    failed: /<(failure|error)\b/.test(m[4] ?? ""),
  }));
}

/** What is wrong, a line each. */
export function wrongIn(ran: readonly Ran[], files: readonly string[], expected: typeof EXPECTED = EXPECTED): string[] {
  const named = (r: Ran): boolean => expected.some(([file, name]) => file === r.file && name === r.name);
  const out = ran.filter((r) => r.failed && !named(r)).map((r) => `fails with sync on: ${r.file} > ${r.name}`);
  for (const [file, name, why] of expected.filter(([f]) => files.includes(f))) {
    const its = ran.filter((r) => r.file === file && r.name === name);
    if (its.length === 0) out.push(`named as expected, and isn't there: ${file} > ${name}`);
    // A child process is given its night if this one happens to open the store in between (`test/force-sync.ts`): either way is right.
    else if (why !== NO_ACCOUNT && why !== TWO_ALIKE && !its.some((r) => r.failed)) out.push(`named as expected, and passes now: ${file} > ${name}`);
  }
  const seen = new Set(ran.map((r) => r.file));
  return [...out, ...files.filter((f) => !seen.has(f)).map((f) => `ran no test: ${f}`)];
}

/** The writes in `forced.jsonl` made outside a door, or that couldn't be described, and that `UNTOLD` doesn't name, a line each kind. A test's own calls inside aren't any. */
export function untoldIn(jsonl: string, known: typeof UNTOLD = UNTOLD): string[] {
  const out = new Map<string, number>();
  for (const line of jsonl.split("\n").filter((l) => l !== "")) {
    const w = JSON.parse(line) as { name: string; data?: { site?: string; did?: string; error?: string }; from?: string[]; through?: string | null };
    if (w.through === null || w.through === undefined) continue;
    const site = w.name === "store.sync.outside-a-door" ? (w.data?.site ?? "?") : null;
    const from = w.from?.[0] ?? "";
    if (site !== null && known.some(([s, f]) => s === site && from.startsWith(f))) continue;
    const said = `${site === null ? `couldn't be described (${w.data?.did ?? "?"}, ${w.data?.error ?? "?"})` : `${site}, outside a door`}: ${[...(w.from ?? []).slice(0, 2), w.through].map((f) => f.replace(/:\d+:\d+\)?$/, "")).join(" < ")}`;
    out.set(said, (out.get(said) ?? 0) + 1);
  }
  return [...out].map(([said, n]) => `not told as it was made: ${said} (${String(n)} times)`);
}

if (import.meta.main) {
  const short = process.argv[2] === "short";
  const [part, of] = short ? [1, 1] : process.argv.slice(2, 4).map(Number);
  const dir = process.argv[short ? 3 : 4];
  if (!part || !of || part > of || dir === undefined) throw new Error("wants <part> <of> <dir>, or short <dir>");
  mkdirSync(dir, { recursive: true });
  const slow = JSON.parse(readFileSync(new URL("./slow-tests.json", import.meta.url), "utf8")) as Record<string, number>;
  const files = short ? SHORT : split(testFiles().filter((f) => !/^test\/sync-[^/]*$/.test(f)), of, slow)[part - 1]!;
  const junit = join(dir, "junit.xml");
  const said = openSync(join(dir, "forced.txt"), "w");
  // It is added to line by line, so an earlier run's would count again.
  const log = join(dir, "forced.jsonl");
  rmSync(log, { force: true });
  const run = spawnSync(
    process.execPath,
    ["test", "--preload", "./test/force-sync.ts", "--timeout", "30000", "--reporter=junit", `--reporter-outfile=${junit}`, ...files.map((f) => `./${f}`)],
    { stdio: ["ignore", said, said], env: { ...process.env, SYNC_FORCED_LOG: log } },
  );
  closeSync(said);
  const ran = ranIn(readFileSync(junit, "utf8"));
  const wrong = [...wrongIn(ran, files), ...(existsSync(log) ? untoldIn(readFileSync(log, "utf8")) : ["wrote no forced.jsonl: nothing was looked at"])];
  // A failure outside any test (a file that won't load) is in no junit case.
  if (run.status !== 0 && !ran.some((r) => r.failed)) wrong.push(`bun test ended with ${run.status ?? run.signal}, and no test failed: see forced.txt`);
  console.log(`${ran.length} tests in ${files.length} files with sync on; ${ran.filter((r) => r.failed).length} failed`);
  for (const line of wrong) console.log(line);
  process.exit(wrong.length === 0 ? 0 : 1);
}
