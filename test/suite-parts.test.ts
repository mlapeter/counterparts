/** CI's split of this suite (`tools/ci/suite-parts.ts`): every file in exactly one part, with nobody assigning it. */
import { untoldIn } from "../tools/ci/forced-sync.js";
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

test("the run with sync on names a write a real tool made outside a door, unless it is known; a test's own call inside isn't one", () => {
  const line = (site: string, from: string, through: string | null, name = "store.sync.outside-a-door"): string => JSON.stringify({ name, data: name.endsWith("untold") ? { did: "born", error: "Error" } : { site }, from: [from], through });
  const tool = "call (src/adapters/mcp/server.ts:1005:29)";
  expect(untoldIn([line("put", "applyCards (src/core/dream/cards.ts:1448:27)", tool), line("put", "fill (test/a.test.ts:3:1)", null), line("appendRemovalRecord", "append (src/adapters/cli/removal.ts:973:37)", tool)].join("\n"))).toEqual([]);
  expect(untoldIn([line("put", "newThing (src/core/x.ts:1:2)", tool), line("put", "newThing (src/core/x.ts:1:2)", tool), line("", "y (src/core/y.ts:1:2)", tool, "store.sync.untold")].join("\n"))).toEqual([
    "not told as it was made: put, outside a door: newThing (src/core/x.ts < call (src/adapters/mcp/server.ts (2 times)",
    "not told as it was made: couldn't be described (born, Error): y (src/core/y.ts < call (src/adapters/mcp/server.ts (1 times)",
  ]);
});
