/**
 * CI runs the root suite in parts, side by side (.github/workflows/tests.yml). This says
 * which files a part runs, and afterwards that the parts together ran every file once.
 * bun 1.3.10, the pinned version, has no shard option of its own.
 *
 *   bun tools/ci/suite-parts.ts files <part> <of>        the part's files, one a line
 *   bun tools/ci/suite-parts.ts check <dir> <slug...>    the junit files under <dir>/test-times-<slug>-<part>/
 *   bun tools/ci/suite-parts.ts slow <dir>               rewrite slow-tests.json from the junit files under <dir>
 *
 * Nobody assigns a file. The list is what is on disk under test/, by bun's own naming
 * rule; every part works out the same split from the same commit: heaviest file first,
 * each to the part with the least so far. slow-tests.json holds the seconds of the files
 * that weigh most and only shifts the balance: a file it doesn't name counts as a light
 * one, and a name that is gone from disk is ignored.
 */

import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { fileTimes } from "./test-times.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SLOW = join(ROOT, "tools/ci/slow-tests.json");

/** Listed in slow-tests.json from here up; the rest average LIGHT seconds. */
const SLOW_FROM = 5;
const LIGHT = 1.2;

/** What `bun test` takes for a test file. */
const TEST_FILE = /[._](test|spec)\.[cm]?[jt]sx?$/;

/** By code unit, so macOS and Linux agree whatever the locale. */
const byName = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export function testFiles(root = ROOT): string[] {
  return readdirSync(join(root, "test"), { recursive: true, encoding: "utf8" })
    .map((path) => `test/${path.replaceAll("\\", "/")}`)
    .filter((path) => TEST_FILE.test(path) && !path.includes("/node_modules/"))
    .sort(byName);
}

export function split(files: readonly string[], of: number, slow: Readonly<Record<string, number>>): string[][] {
  const weight = (file: string): number => slow[file] ?? LIGHT;
  const parts = Array.from({ length: of }, () => ({ seconds: 0, files: [] as string[] }));
  for (const file of [...files].sort((a, b) => weight(b) - weight(a) || byName(a, b))) {
    const lightest = parts.reduce((a, b) => (b.seconds < a.seconds ? b : a));
    lightest.seconds += weight(file);
    lightest.files.push(file);
  }
  return parts.map((part) => part.files.sort(byName));
}

/** What is wrong with what ran, a line each; `ran` is each part's files, as its junit file has them. */
export function coverage(files: readonly string[], ran: readonly (readonly string[])[]): string[] {
  const times = new Map<string, number>(files.map((file) => [file, 0]));
  const wrong: string[] = [];
  for (const file of ran.flat()) {
    const before = times.get(file);
    if (before === undefined) wrong.push(`${file} ran, and isn't a test file on disk`);
    else times.set(file, before + 1);
  }
  for (const [file, n] of times) if (n !== 1) wrong.push(n === 0 ? `${file} ran in no part` : `${file} ran ${n} times`);
  return wrong;
}

function junitFiles(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((path) => path.endsWith("junit.xml"))
    .map((path) => join(dir, path));
}

function main([command, ...args]: string[]): void {
  if (command === "files") {
    const [part, of] = args.map(Number);
    if (!part || !of || !Number.isInteger(part) || !Number.isInteger(of) || part < 1 || part > of) {
      throw new Error(`files wants <part> <of>, got: ${args.join(" ")}`);
    }
    const files = split(testFiles(), of, JSON.parse(readFileSync(SLOW, "utf8")) as Record<string, number>)[part - 1]!;
    // `bun test` with no names runs everything, and the caller splits this on whitespace.
    if (files.length === 0) throw new Error(`part ${part} of ${of} has no files`);
    const spaced = files.find((file) => /\s/.test(file));
    if (spaced) throw new Error(`a test file's name can't hold a space here: ${spaced}`);
    // The leading ./ makes it that file; without it bun runs every file whose path contains the text.
    console.log(files.map((file) => `./${file}`).join("\n"));
  } else if (command === "check" && args.length > 1) {
    const [dir, ...slugs] = args as [string, ...string[]];
    const files = testFiles();
    const folders = existsSync(dir) ? readdirSync(dir).sort(byName) : [];
    for (const slug of slugs) {
      const parts = folders
        .filter((name) => name.startsWith(`test-times-${slug}-`))
        .flatMap((name) => junitFiles(join(dir, name)))
        .map((path) => fileTimes(readFileSync(path, "utf8")));
      const wrong = coverage(files, parts.map((rows) => rows.map((row) => row.file)));
      const tests = parts.flat().reduce((sum, row) => sum + row.tests, 0);
      const seconds = parts.map((rows) => rows.reduce((sum, row) => sum + row.seconds, 0).toFixed(0));
      console.log(`${slug}: ${parts.length} parts, ${parts.flat().length} of ${files.length} files, ${tests} tests; seconds in tests, by part: ${seconds.join(", ")}`);
      for (const line of wrong) console.log(`  ${line}`);
      if (wrong.length > 0) process.exitCode = 1;
    }
  } else if (command === "slow" && args.length === 1) {
    const seen = new Map<string, number[]>();
    for (const path of junitFiles(args[0]!)) {
      for (const row of fileTimes(readFileSync(path, "utf8"))) seen.set(row.file, [...(seen.get(row.file) ?? []), row.seconds]);
    }
    if (seen.size === 0) throw new Error(`no junit.xml under ${args[0]}`);
    const slow = [...seen]
      .map(([file, times]) => [file, Math.round(times.reduce((a, b) => a + b, 0) / times.length)] as const)
      .filter(([, seconds]) => seconds >= SLOW_FROM)
      .sort(([a, x], [b, y]) => y - x || byName(a, b));
    writeFileSync(SLOW, `${JSON.stringify(Object.fromEntries(slow), null, 2)}\n`);
    console.log(`${slow.length} files of ${SLOW_FROM} s or more, of ${seen.size}`);
  } else {
    throw new Error("usage: suite-parts.ts files <part> <of> | check <dir> <slug...> | slow <dir>");
  }
}

if (import.meta.main) main(process.argv.slice(2));
