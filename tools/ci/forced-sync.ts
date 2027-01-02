/**
 * THE EXISTING SUITE AS SOMEBODY WHO SYNCS LIVES IT: every store a test opens has
 * sync on (`test/force-sync.ts`), and every test must still pass, but for those
 * named here with why. Wrong both ways: a failure that isn't named, and a named
 * test that passes now or is gone.
 *
 *   bun tools/ci/forced-sync.ts <part> <of> <dir>    run one part, its output and junit file into <dir>
 *   bun tools/ci/forced-sync.ts short <dir>          only the files in `SHORT`
 *
 * `test/sync-*.test.ts` stay out: they turn sync on themselves, each as it needs it.
 */
import { spawnSync } from "node:child_process";
import { openSync, closeSync, readFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

import { split, testFiles } from "./suite-parts.js";

const SYNC_OFF = "it says a fresh store has nothing to mend, and a store that syncs with no account signed in has";
const ONE_THREAD = "its two processes are one thread, so the second can't wait for the first to finish its write; two real ones are in test/sync-a-days.test.ts";

const ONE_WRITE = "with sync on, going dark and telling the other computers are one write, so a cut inside it takes both back; the promise itself (killed at each step, finished by the next turn) is test/sync-j-erase-killed.test.ts";

const NO_ACCOUNT = "it starts the real nightly run, or the memory server, as its own process, which has no account to give it the night; with one, test/sync-e-nights.test.ts";
const FINISH = "the finish is one write with sync on, so one cut short takes its births back, and the retry may make them";

/** file, the test's own name, why. */
export const EXPECTED: readonly (readonly [file: string, test: string, why: string])[] = [
  ["test/doctor.test.ts", "exits 0 when nothing is red", SYNC_OFF],
  ["test/doctor.test.ts", "day 0: a store that has never held a boundary has no amber", SYNC_OFF],
  ["test/doctor.test.ts", "day 1: the first boundary is today's and the night run has not finished, so Sweep, Sleep, Backfill and Snapshots say so in green", SYNC_OFF],
  ["test/handoff-written-again.test.ts", "two processes on one session's handoff: the words the second replaces are the first's, and both are kept", ONE_THREAD],
  ["test/erase-cut-short.test.ts", "the owner's: left alone while it might be running, then finished, words, record and all, for the reason it was asked", ONE_WRITE],
  ["test/erase-cut-short.test.ts", "a sweep's own: its hold is over, so no list of holds has it, and it is finished all the same", ONE_WRITE],
  ["test/erase-cut-short.test.ts", "one that keeps failing is tried again later each time, and by one sweep at a time", ONE_WRITE],
  ["test/hold-local.test.ts", "R1, the review's probe: two due holds, the second undone while the first is being erased — the second survives whole", ONE_THREAD],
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
  ["test/which-app-wrote.test.ts", "a night and a page written from an app name it, over real stdio; nothing else a call does leaves a row", NO_ACCOUNT],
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
    else if (why !== NO_ACCOUNT && !its.some((r) => r.failed)) out.push(`named as expected, and passes now: ${file} > ${name}`);
  }
  const seen = new Set(ran.map((r) => r.file));
  return [...out, ...files.filter((f) => !seen.has(f)).map((f) => `ran no test: ${f}`)];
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
  const run = spawnSync(
    process.execPath,
    ["test", "--preload", "./test/force-sync.ts", "--timeout", "30000", "--reporter=junit", `--reporter-outfile=${junit}`, ...files.map((f) => `./${f}`)],
    { stdio: ["ignore", said, said], env: { ...process.env, SYNC_FORCED_LOG: join(dir, "forced.jsonl") } },
  );
  closeSync(said);
  const ran = ranIn(readFileSync(junit, "utf8"));
  const wrong = wrongIn(ran, files);
  // A failure outside any test (a file that won't load) is in no junit case.
  if (run.status !== 0 && !ran.some((r) => r.failed)) wrong.push(`bun test ended with ${run.status ?? run.signal}, and no test failed: see forced.txt`);
  console.log(`${ran.length} tests in ${files.length} files with sync on; ${ran.filter((r) => r.failed).length} failed`);
  for (const line of wrong) console.log(line);
  process.exit(wrong.length === 0 ? 0 : 1);
}
