/** CI's split of this suite (`tools/ci/suite-parts.ts`): every file in exactly one part, with nobody assigning it. */
import { describe, expect, test } from "bun:test";
import { coverage, split, testFiles } from "../tools/ci/suite-parts.js";

describe("the suite's parts", () => {
  const files = testFiles();

  test("this file is on the list, and the parts hold the whole list once", () => {
    expect(files).toContain("test/suite-parts.test.ts");
    for (const of of [1, 3, 4, 7]) {
      const parts = split(files, of, { "test/import.test.ts": 40 });
      expect(parts).toHaveLength(of);
      expect(coverage(files, parts)).toEqual([]);
    }
  });

  test("a file with no time on record lands in one part, and a recorded file that's gone in none", () => {
    const parts = split(["test/new.test.ts", "test/a.test.ts", "test/b.test.ts"], 2, { "test/a.test.ts": 9, "test/gone.test.ts": 50 });
    expect(parts).toEqual([["test/a.test.ts"], ["test/b.test.ts", "test/new.test.ts"]]);
  });

  test("the split doesn't depend on the order the disk lists files in", () => {
    expect(split([...files].reverse(), 4, {})).toEqual(split(files, 4, {}));
  });

  test("a file that ran in no part, in two, or from nowhere is named", () => {
    expect(coverage(["test/a.test.ts", "test/b.test.ts"], [["test/a.test.ts"], ["test/a.test.ts", "test/c.test.ts"]])).toEqual([
      "test/c.test.ts ran, and isn't a test file on disk",
      "test/a.test.ts ran 2 times",
      "test/b.test.ts ran in no part",
    ]);
  });
});
